#!/usr/bin/env python3
"""Loopback-only realtime Meta Muse voice & wake-word bridge for XiaoAI LX04.

Listens strictly on 127.0.0.1:18089 using framed binary messages:
  [1-byte msg_type][4-byte big-endian uint32 len][payload]

Message types:
  0x01  LX04 -> Server: 16 kHz mono PCM16LE mic frame (1280 bytes = 40 ms)
  0x02  Server -> LX04: 24 kHz mono PCM16LE playback frame
  0x03  Server -> LX04: FLUSH playback buffer
  0x04  Server -> LX04: END_PLAYBACK (drain/stop & abandon AudioFocus)
  0x05  Server -> LX04: CHIME (play local wake chime)
  0x10  Both directions: UTF-8 JSON control/status message

Never logs or prints credentials (access_token, refresh_token, vm_auth_token).
Uses register_device=False and refuses all device commands.
"""

from __future__ import annotations

import asyncio
import base64
import ctypes
import hmac
import json
import logging
import math
import os
import queue
import signal
import struct
import threading
import time
import urllib.request
import uuid
from array import array
from collections import deque
from pathlib import Path
from typing import Any

from musegadget import __version__, config, identity, muse_api, server_hosts, tls
from musegadget.link_client import DeviceDescription, HttpStreamError, LinkSession
from musegadget.muse_turn import MuseTurn, Reply
from musegadget.service import acknowledgement
from musegadget.voice_call import (
    FRAME_BYTES,
    ResponseDone,
    ResponseStarted,
    TRANSPORT_READY_TIMEOUT_S,
    TranscriptDelta,
    TranscriptDone,
    VoiceCall,
    Working,
    PlaybackFlushed,
    InputSuppressed,
)
from musegadget.wakeword import WakeWordDetector

LISTEN_HOST = "127.0.0.1"
LISTEN_PORT = 18089
INTERNAL_HTTP_HOST = "127.0.0.1"
INTERNAL_HTTP_PORT = 18091
MAX_INTERNAL_BODY_BYTES = 256 * 1024
MAX_TTS_MP3_BYTES = 10 * 1024 * 1024
_INTERNAL_TOKEN_FILE = Path(
    os.environ.get("LX04_GADGET_TOKEN_FILE", "/etc/musegadget/lx04-gadget.token")
)


def _load_internal_token() -> str:
    env_tok = os.environ.get("LX04_GADGET_TOKEN", "").strip()
    if env_tok:
        return env_tok
    try:
        if _INTERNAL_TOKEN_FILE.is_file():
            return _INTERNAL_TOKEN_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        return ""
    return ""


PANEL_API = "http://127.0.0.1:8088"
APP_ID = "hatch-web"
DEFAULT_THREAD_ID = os.environ.get("MUSE_DEFAULT_THREAD_ID", "").strip()

MSG_MIC_PCM_16K = 0x01
MSG_PLAY_PCM_24K = 0x02
MSG_FLUSH = 0x03
MSG_END_PLAYBACK = 0x04
MSG_CHIME = 0x05
MSG_JSON = 0x10

PREROLL_16K_BYTES = 16000 * 2 * 1  # 1.0 s at 16 kHz mono PCM16LE
MAX_FRAME_PAYLOAD = 256 * 1024
MAX_CALL_QUEUE_FRAMES = 400  # ~16 s safety bound
VM_CACHE_TTL_S = 600.0
VM_WARM_INTERVAL_S = 480.0

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)
# Never enable debug logging on websockets (can include auth headers).
logging.getLogger("websockets").setLevel(logging.WARNING)
log = logging.getLogger("lx04-voice-bridge")


def _clamp16(v: int) -> int:
    if v > 32767:
        return 32767
    if v < -32768:
        return -32768
    return v


def _soft_limit_norm(x: float, knee: float = 0.72) -> float:
    """Smooth soft-knee limiter mapping normalized audio smoothly into [-1.0, 1.0]."""
    ax = abs(x)
    if ax <= knee:
        return x
    head = 1.0 - knee
    y = knee + head * math.tanh((ax - knee) / head)
    return y if x >= 0.0 else -y


def _apply_playback_gain(pcm: bytes, gain: float) -> bytes:
    """Apply loudness gain with soft-knee limiting to match native speaker TTS level."""
    if abs(gain - 1.0) < 0.02:
        return pcm
    n = len(pcm) // 2
    if n <= 0:
        return pcm
    src = array("h")
    src.frombytes(pcm[: n * 2])
    dst = array("h")
    scale = gain / 32768.0
    for s in src:
        y = _soft_limit_norm(s * scale, knee=0.72)
        dst.append(_clamp16(int(round(y * 32000.0))))
    return dst.tobytes()


class OnePoleHpf:
    """1-pole DC/rumble HPF (~78 Hz at 16 kHz) with adaptive noise-floor AGC & soft-knee limiter."""

    def __init__(self, alpha: float = 0.97) -> None:
        self._alpha = alpha
        self._x1 = 0.0
        self._y1 = 0.0
        self._noise_floor = 3.0
        self._agc_gain = 8.0

    @property
    def noise_floor(self) -> float:
        return self._noise_floor

    @property
    def last_gain(self) -> float:
        return self._agc_gain

    def reset(self) -> None:
        self._x1 = 0.0
        self._y1 = 0.0
        self._noise_floor = 3.0
        self._agc_gain = 8.0

    def process(self, pcm: bytes, gain: float) -> tuple[bytes, float, float]:
        n = len(pcm) // 2
        if n <= 0:
            return pcm, 0.0, 0.0
        src = array("h")
        src.frombytes(pcm[: n * 2])
        a = self._alpha
        x1 = self._x1
        y1 = self._y1
        hp = [0.0] * n
        raw_sq = 0.0
        for i in range(n):
            x = float(src[i])
            y = a * (y1 + x - x1)
            x1 = x
            y1 = y
            hp[i] = y
            raw_sq += y * y
        self._x1 = x1
        self._y1 = y1

        raw_rms = math.sqrt(raw_sq / n)
        base_gain = max(1.0, float(gain))
        max_gain = max(base_gain * 8.0, 100.0)
        if raw_rms > max(2.4, self._noise_floor * 1.6):
            desired_gain = (0.16 * 32768.0) / max(raw_rms, 1.0)
            desired_gain = max(base_gain, min(max_gain, desired_gain))
            if desired_gain > self._agc_gain:
                # Instant attack so opening far-field syllables stay above Meta's rms>=300 gate
                self._agc_gain = desired_gain
            else:
                self._agc_gain = 0.35 * desired_gain + 0.65 * self._agc_gain
        else:
            nf = 0.05 * raw_rms + 0.95 * self._noise_floor
            self._noise_floor = max(1.0, min(40.0, nf))
            self._agc_gain = 0.08 * base_gain + 0.92 * self._agc_gain

        eff_gain = self._agc_gain
        dst = array("h")
        boost_sq = 0.0
        for i in range(n):
            norm = _soft_limit_norm((hp[i] * eff_gain) / 32768.0, knee=0.75)
            b = _clamp16(int(round(norm * 32767.0)))
            dst.append(b)
            boost_sq += b * b
        return dst.tobytes(), raw_rms, math.sqrt(boost_sq / n)


class Pcm16To24:
    """Streaming 2:3 linear upsampler (16 kHz -> 24 kHz), continuous across frames."""

    def __init__(self) -> None:
        self._buf: list[int] = [0]

    def reset(self) -> None:
        self._buf = [0]

    def feed(self, pcm: bytes) -> bytes:
        usable = len(pcm) & ~1
        if usable <= 0:
            return b""
        src = array("h")
        src.frombytes(pcm[:usable])
        buf = self._buf
        buf.extend(src)
        out = array("h")
        i = 0
        limit = len(buf) - 2
        while i < limit:
            a = buf[i]
            b = buf[i + 1]
            c = buf[i + 2]
            out.append(a)
            out.append(_clamp16((a + 2 * b + 1) // 3))
            out.append(_clamp16((2 * b + c + 1) // 3))
            i += 2
        self._buf = buf[i:]
        return out.tobytes()


class Lx04VoiceOutput:
    """Non-blocking output adapter for VoiceCall pacing audio to LX04 AudioTrack."""

    def __init__(self, send_fn, get_gain_fn=None) -> None:
        self._send_fn = send_fn
        self._get_gain_fn = get_gain_fn or (lambda: 2.6)
        self.queue_bytes = 24 * FRAME_BYTES  # ~960 ms buffer
        self.output_latency = 0.35
        self.input_latency = 0.25
        self._queued = 0
        self._last_ts = time.monotonic()

    def _drain(self) -> None:
        now = time.monotonic()
        elapsed = now - self._last_ts
        self._last_ts = now
        if elapsed > 0 and self._queued > 0:
            # 24000 samples/s * 2 bytes/sample = 48000 B/s
            drained = int(elapsed * 48000)
            if drained > 0:
                self._queued = max(0, self._queued - drained)

    @property
    def queued_bytes(self) -> int:
        self._drain()
        return self._queued

    def write(self, pcm: bytes) -> int:
        self._drain()
        if pcm:
            try:
                gain = max(0.5, min(5.0, float(self._get_gain_fn())))
            except Exception:
                gain = 2.6
            boosted = _apply_playback_gain(pcm, gain)
            self._send_fn(MSG_PLAY_PCM_24K, boosted)
            self._queued += len(boosted)
        return self._queued

    def flush(self) -> int:
        self._drain()
        discarded = self._queued
        self._queued = 0
        self._send_fn(MSG_FLUSH, b"")
        return discarded


class CallMicSource:
    """Async 24 kHz frame source fed from live 16 kHz mic frames."""

    def __init__(self, initial_frames: list[bytes]) -> None:
        self._queue: deque[bytes] = deque(initial_frames)
        self._bytes = sum(len(f) for f in initial_frames)
        self._changed = asyncio.Event()
        if self._queue:
            self._changed.set()
        self._closed = False

    def push_24k(self, pcm: bytes) -> None:
        if self._closed or not pcm:
            return
        # Split into VoiceCall's max FRAME_BYTES (1920 bytes = 40 ms at 24 kHz)
        offset = 0
        while offset < len(pcm):
            chunk = pcm[offset : offset + FRAME_BYTES]
            offset += len(chunk)
            if len(self._queue) >= MAX_CALL_QUEUE_FRAMES:
                dropped = self._queue.popleft()
                self._bytes -= len(dropped)
            self._queue.append(chunk)
            self._bytes += len(chunk)
        self._changed.set()

    def close(self) -> None:
        self._closed = True
        self._changed.set()

    def trim_stale(self, max_bytes: int = 86400, keep_bytes: int = 76800) -> int:
        """Drop oldest queued audio when handshake latency builds up dead air."""
        if self._bytes <= max_bytes:
            return 0
        dropped = 0
        while self._bytes > keep_bytes and self._queue:
            chunk = self._queue.popleft()
            self._bytes -= len(chunk)
            dropped += len(chunk)
        return dropped

    @property
    def backlog_bytes(self) -> int:
        return self._bytes

    def __aiter__(self):
        return self.frames()

    async def frames(self):
        while True:
            if self._queue:
                pcm = self._queue.popleft()
                self._bytes -= len(pcm)
                yield pcm
            elif self._closed:
                return
            else:
                self._changed.clear()
                await self._changed.wait()


class BridgeServer:
    def __init__(self) -> None:
        self._cfg: dict[str, Any] = {
            "thread_id": DEFAULT_THREAD_ID,
            "wake_enabled": True,
            "meta_wake_enabled": False,
            "wake_sensitivity": "default",
            "mic_gain": 6.0,
            "playback_gain": 2.6,
            "voice_idle_timeout": 18.0,
        }
        self._writer: asyncio.StreamWriter | None = None
        self._conn_id = 0
        self._detector: WakeWordDetector | None = None
        self._detector_sens = ""
        self._preroll: deque[bytes] = deque()
        self._preroll_bytes = 0
        self._call_task: asyncio.Task | None = None
        self._active_call: VoiceCall | None = None
        self._call_source: CallMicSource | None = None
        self._call_upsampler = Pcm16To24()
        self._call_state = "listening_wake"  # listening_wake | calling | cooldown
        self._cooldown_until = 0.0
        self._wakes = 0
        self._hpf = OnePoleHpf(alpha=0.97)
        self._score_cb = None
        self._meta_scores: deque[tuple[float, float]] = deque(maxlen=250)
        self._last_score_log_ts = 0.0
        self._last_raw_rms = 0.0
        self._last_boost_rms = 0.0
        self._last_status_ts = 0.0
        self._last_cfg_ts = 0.0
        self._vm_cache: tuple[dict[str, Any], float] | None = None
        self._last_vm_warm_ts = 0.0
        self._stopping = False
        self._event_q: queue.Queue[dict[str, Any] | None] = queue.Queue(maxsize=256)
        self._event_thread = threading.Thread(target=self._event_sender_loop, daemon=True, name="event-sender")
        self._event_thread.start()
        self._ensure_detector()

    def _event_sender_loop(self) -> None:
        while True:
            item = self._event_q.get()
            if item is None:
                break
            self._post_event_sync(item)

    def _attach_score_hook(self, detector: WakeWordDetector) -> None:
        try:
            lib = getattr(detector, "_library", None)
            handle = getattr(detector, "_handle", None)
            if lib is None or not handle:
                return
            cb_type = ctypes.CFUNCTYPE(None, ctypes.c_void_p, ctypes.c_float)
            lib.ww_runner_set_score_hook.argtypes = [ctypes.c_void_p, cb_type, ctypes.c_void_p]
            lib.ww_runner_set_score_hook.restype = None

            def _on_score(_ctx, prob: float) -> None:
                now = time.monotonic()
                p = float(prob)
                self._meta_scores.append((now, p))
                if p >= 0.08 and (now - self._last_score_log_ts) >= 0.4:
                    self._last_score_log_ts = now
                    log.info("Meta Hey Muse score=%.3f (raw_rms=%.1f, boosted_rms=%.1f)",
                             p, self._last_raw_rms, self._last_boost_rms)

            self._score_cb = cb_type(_on_score)
            lib.ww_runner_set_score_hook(handle, self._score_cb, None)
            log.info("Meta score hook attached")
        except Exception as exc:
            log.warning("Could not attach Meta score hook: %s", type(exc).__name__)

    def _meta_peak_5s(self) -> float:
        cutoff = time.monotonic() - 5.0
        while self._meta_scores and self._meta_scores[0][0] < cutoff:
            self._meta_scores.popleft()
        if not self._meta_scores:
            return 0.0
        return max(p for _, p in self._meta_scores)

    def _ensure_detector(self) -> None:
        if not self._cfg.get("meta_wake_enabled", False):
            old = self._detector
            self._detector = None
            self._detector_sens = ""
            if old is not None:
                try:
                    old.close()
                except Exception:
                    pass
                log.info("Meta experimental WakeWordDetector disabled")
            return
        sens = str(self._cfg.get("wake_sensitivity") or "default").lower()
        if sens not in ("low", "default", "high"):
            sens = "default"
        if self._detector is not None and self._detector_sens == sens:
            return
        old = self._detector
        self._detector = None
        if old is not None:
            try:
                old.close()
            except Exception:
                pass
        self._detector = WakeWordDetector(sensitivity=sens)
        self._detector_sens = sens
        self._attach_score_hook(self._detector)
        log.info("WakeWordDetector ready (sensitivity=%s)", sens)

    def _fetch_config_sync(self) -> dict[str, Any] | None:
        try:
            req = urllib.request.Request(f"{PANEL_API}/api/config", method="GET")
            with urllib.request.urlopen(req, timeout=2.5) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            v = data.get("voice") or {}
            sens = str(v.get("wake_sensitivity") or "default").lower()
            if sens not in ("low", "default", "high"):
                sens = "default"
            gain = float(v.get("mic_gain", 6.0))
            gain = max(1.0, min(20.0, gain))
            play_gain = float(v.get("playback_gain", 2.6))
            play_gain = max(0.5, min(5.0, play_gain))
            idle_t = float(v.get("voice_idle_timeout", 18.0))
            idle_t = max(8.0, min(60.0, idle_t))
            raw_tid = str(v.get("thread_id") or "").strip()
            try:
                thread_id = str(uuid.UUID(raw_tid)) if raw_tid else (DEFAULT_THREAD_ID or str(self._cfg.get("thread_id") or uuid.uuid4()))
            except Exception:
                thread_id = DEFAULT_THREAD_ID or str(self._cfg.get("thread_id") or uuid.uuid4())
            return {
                "thread_id": thread_id,
                "wake_enabled": bool(v.get("wake_enabled", True)),
                "meta_wake_enabled": bool(v.get("meta_wake_enabled", False)),
                "wake_sensitivity": sens,
                "mic_gain": gain,
                "playback_gain": play_gain,
                "voice_idle_timeout": idle_t,
            }
        except Exception:
            return None

    async def refresh_config(self) -> None:
        self._last_cfg_ts = time.monotonic()
        new_cfg = await asyncio.to_thread(self._fetch_config_sync)
        if new_cfg is not None:
            self._cfg = new_cfg
            self._ensure_detector()

    def _post_event_sync(self, payload: dict[str, Any]) -> None:
        try:
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            req = urllib.request.Request(
                f"{PANEL_API}/api/voice/event",
                data=body,
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=3.0) as resp:
                resp.read()
        except Exception as exc:
            log.warning("Failed to post voice event (%s): %s", payload.get("event"), type(exc).__name__)

    def post_event(self, payload: dict[str, Any]) -> None:
        try:
            self._event_q.put_nowait(payload)
        except queue.Full:
            try:
                self._event_q.get_nowait()
            except queue.Empty:
                pass
            try:
                self._event_q.put_nowait(payload)
            except queue.Full:
                pass

    def send_frame(self, msg_type: int, payload: bytes = b"") -> None:
        w = self._writer
        if w is None or w.is_closing():
            return
        transport = w.transport
        if msg_type == MSG_PLAY_PCM_24K and transport is not None:
            try:
                if transport.get_write_buffer_size() >= 256 * 1024:
                    return
            except Exception:
                pass
        header = struct.pack(">BI", msg_type, len(payload))
        try:
            w.write(header + payload)
        except Exception:
            pass

    def send_status(self, force: bool = False) -> None:
        now = time.monotonic()
        if not force and (now - self._last_status_ts) < 1.0:
            return
        self._last_status_ts = now
        status = {
            "type": "voice_status",
            "mic_connected": self._writer is not None and not self._writer.is_closing(),
            "state": self._call_state,
            "raw_rms": round(self._last_raw_rms, 1),
            "boosted_rms": round(self._last_boost_rms, 1),
            "meta_peak_score": round(self._meta_peak_5s(), 3),
            "wake_enabled": bool(self._cfg.get("wake_enabled", True)),
            "sensitivity": self._detector_sens,
            "wakes": self._wakes,
        }
        self.send_frame(MSG_JSON, json.dumps(status).encode("utf-8"))

    def _append_preroll(self, pcm_16k: bytes) -> None:
        self._preroll.append(pcm_16k)
        self._preroll_bytes += len(pcm_16k)
        while self._preroll_bytes > PREROLL_16K_BYTES:
            excess = self._preroll_bytes - PREROLL_16K_BYTES
            first = self._preroll.popleft()
            if len(first) > excess:
                self._preroll.appendleft(first[excess:])
                self._preroll_bytes -= excess
            else:
                self._preroll_bytes -= len(first)

    def _start_call(self, source: str, keyword: str = "") -> None:
        if self._call_task is not None and not self._call_task.done():
            return
        self._wakes += 1
        self._call_state = "calling"
        log.info("Starting VoiceCall (source=%s, keyword=%r, wakes=%d, raw_rms=%.1f, boosted_rms=%.1f)",
                 source, keyword, self._wakes, self._last_raw_rms, self._last_boost_rms)

        # Play local wake chime on LX04 and notify panel immediately.
        self.send_frame(MSG_CHIME, b"")
        self.post_event({"event": "wake", "source": source, "keyword": keyword})
        self.send_status(force=True)

        # Upsample pre-roll if triggered by wake word; manual trigger starts fresh.
        self._call_upsampler.reset()
        init_frames: list[bytes] = []
        preroll_24k_bytes = 0
        if source == "wakeword" and self._preroll:
            for chunk in self._preroll:
                up = self._call_upsampler.feed(chunk)
                for off in range(0, len(up), FRAME_BYTES):
                    part = up[off : off + FRAME_BYTES]
                    if part:
                        init_frames.append(part)
                        preroll_24k_bytes += len(part)
        self._preroll.clear()
        self._preroll_bytes = 0

        mic_source = CallMicSource(init_frames)
        self._call_source = mic_source
        self._call_task = asyncio.create_task(
            self._run_voice_call(source, mic_source, preroll_24k_bytes)
        )

    async def _stop_call(self) -> None:
        task = self._call_task
        if task is not None and not task.done():
            log.info("Stopping active VoiceCall on request")
            if self._call_source is not None:
                self._call_source.close()
            task.cancel()
            try:
                await asyncio.wait_for(asyncio.gather(task, return_exceptions=True), timeout=4.0)
            except Exception:
                pass
        self.send_frame(MSG_FLUSH, b"")
        self.send_frame(MSG_END_PLAYBACK, b"")
        self.send_status(force=True)

    async def _get_vm_info(self, pairing: dict[str, Any], force_refresh: bool = False) -> dict[str, Any]:
        now = time.monotonic()
        if not force_refresh and self._vm_cache is not None:
            cached_vm, cached_ts = self._vm_cache
            if (now - cached_ts) < VM_CACHE_TTL_S:
                return cached_vm

        last_exc: Exception | None = None
        vms = None
        status = 0
        for attempt in range(2):
            try:
                vms, status = await asyncio.wait_for(
                    asyncio.to_thread(
                        muse_api.fetch_vms_with_status,
                        pairing["access_token"],
                        muse_api.api_root(pairing.get("api_url_v2", "")),
                    ),
                    muse_api.FETCH_TIMEOUT_S,
                )
                if status == 200 and vms:
                    break
                last_exc = ConnectionError(f"VM lookup failed (status={status})")
            except Exception as exc:
                last_exc = exc
            if attempt == 0:
                await asyncio.sleep(0.35)

        if not vms or status != 200:
            if last_exc is not None:
                raise ConnectionError(f"VM lookup failed: {type(last_exc).__name__}")
            raise ConnectionError(f"VM lookup failed (status={status})")

        preferred = pairing.get("preferred_vm_id") or ""
        vm = None
        if preferred:
            for cand in vms:
                if muse_api.vm_session_id(cand) == preferred:
                    vm = cand
                    break
        if vm is None:
            vm = vms[0]
        self._vm_cache = (vm, time.monotonic())
        log.info("VM cache refreshed (vm_id=%s)", muse_api.vm_session_id(vm))
        return vm

    async def _warm_vm_cache(self) -> None:
        self._last_vm_warm_ts = time.monotonic()
        try:
            tls.client_context()
            state, pairing = config.pairing_state()
            if state not in (config.VALID, config.INVALID) or not pairing or not pairing.get("access_token"):
                return
            await self._get_vm_info(pairing, force_refresh=True)
        except Exception as exc:
            log.warning("VM cache warm failed (%s)", type(exc).__name__)

    async def _run_voice_call(self, source: str, mic_source: CallMicSource, preroll_24k_bytes: int) -> None:
        reason = "error"
        had_reply = False
        session_stop = asyncio.Event()
        connection = None
        output = Lx04VoiceOutput(self.send_frame, lambda: float(self._cfg.get("playback_gain", 2.6)))
        try:
            tls.client_context()
            state, pairing = config.pairing_state()
            if state not in (config.VALID, config.INVALID) or not pairing or not pairing.get("access_token"):
                raise ConnectionError("not paired")
            ident = identity.load_or_create()
            node_id = ident.paired_node_id(pairing)
            if node_id is None:
                raise ConnectionError("no node id")

            owner = config.pairing_owner(pairing)
            session = None
            used_cache = self._vm_cache is not None
            for attempt in range(2):
                vm = await self._get_vm_info(pairing, force_refresh=(attempt > 0))
                session = LinkSession(
                    noise_host=server_hosts.noise_host(pairing.get("noise_host")),
                    vm_id=muse_api.vm_session_id(vm),
                    vm_auth_token=vm["vm_auth_token"],
                    app_id=APP_ID,
                    register_device=False,
                    device=DeviceDescription(node_id, "Muse voice", __version__, {}),
                    run_command=lambda *unused: {"ok": False, "error": "unsupported command"},
                    owner_guard=lambda: config.pairing_is(owner),
                )
                connection = asyncio.create_task(session.run(session_stop))
                try:
                    await session.wait_transport_ready(TRANSPORT_READY_TIMEOUT_S)
                    break
                except Exception:
                    if attempt == 0 and used_cache:
                        log.warning("Cached VM transport failed; refreshing VM cache and retrying once")
                        self._vm_cache = None
                        session_stop.set()
                        try:
                            await asyncio.wait_for(connection, 2.0)
                        except Exception:
                            connection.cancel()
                            await asyncio.gather(connection, return_exceptions=True)
                        connection = None
                        session_stop = asyncio.Event()
                        continue
                    raise
            if session is None:
                raise ConnectionError("session init failed")
            trimmed = mic_source.trim_stale(max_bytes=86400, keep_bytes=76800)
            if trimmed:
                log.info("Trimmed %d stale mic bytes after handshake", trimmed)
            log.info("VoiceCall Noise transport ready")

            def on_voice_event(ev: Any) -> None:
                nonlocal had_reply
                if isinstance(ev, Working):
                    if ev.working:
                        self.post_event({"event": "thinking"})
                elif isinstance(ev, ResponseStarted):
                    self.post_event({"event": "response_started", "response_id": ev.response_id})
                elif isinstance(ev, TranscriptDelta):
                    if ev.text:
                        had_reply = True
                        self.post_event({
                            "event": "transcript_delta",
                            "response_id": ev.response_id,
                            "text": ev.text,
                        })
                elif isinstance(ev, TranscriptDone):
                    if ev.text:
                        had_reply = True
                        self.post_event({
                            "event": "transcript_done",
                            "response_id": ev.response_id,
                            "text": ev.text,
                        })
                elif isinstance(ev, ResponseDone):
                    self.post_event({
                        "event": "response_done",
                        "response_id": ev.response_id,
                        "status": ev.status,
                    })
                elif isinstance(ev, PlaybackFlushed):
                    self.post_event({"event": "flushed"})
                elif isinstance(ev, InputSuppressed):
                    log.info("VoiceCall input suppressed by server")

            idle_timeout = float(self._cfg.get("voice_idle_timeout", 18.0))
            if source == "wakeword":
                speech_timeout = 8.5
            elif source == "kws":
                speech_timeout = 10.0
            else:
                speech_timeout = 12.0
            target_tid = str(self._cfg.get("thread_id") or DEFAULT_THREAD_ID or uuid.uuid4())
            mic_thresh = int(max(120, min(500, self._hpf.noise_floor * self._hpf.last_gain * 1.35)))
            log.info("Starting VoiceCall on side chat thread_id=%s mic_threshold=%d", target_tid, mic_thresh)
            call = VoiceCall(
                session,
                device_id=node_id,
                thread_id=target_tid,
                half_duplex=True,
                mic_threshold=mic_thresh,
                idle_timeout=idle_timeout,
                overall_timeout=180.0,
                speech_timeout=speech_timeout,
                speech_after_bytes=preroll_24k_bytes,
                on_event=on_voice_event,
            )
            self._active_call = call
            reason = await call.run(mic_source, output, realtime_input=True)
            log.info("VoiceCall ended cleanly: reason=%s had_reply=%s", reason, had_reply)
        except asyncio.CancelledError:
            reason = "cancelled"
            log.info("VoiceCall cancelled")
        except Exception as exc:
            reason = f"error:{type(exc).__name__}"
            log.warning("VoiceCall failed (%s)", type(exc).__name__)
        finally:
            self._active_call = None
            mic_source.close()
            if self._call_source is mic_source:
                self._call_source = None
            session_stop.set()
            if connection is not None:
                try:
                    await asyncio.wait_for(connection, 3.0)
                except Exception:
                    connection.cancel()
                    await asyncio.gather(connection, return_exceptions=True)

            self.send_frame(MSG_END_PLAYBACK, b"")
            self.post_event({
                "event": "call_ended",
                "reason": reason,
                "had_reply": had_reply,
            })
            self._call_state = "cooldown"
            self._cooldown_until = time.monotonic() + 0.6
            self._preroll.clear()
            self._preroll_bytes = 0
            if self._detector is not None:
                try:
                    self._detector.reset()
                except Exception:
                    pass
            self.send_status(force=True)

    async def _handle_control(self, data: bytes) -> None:
        try:
            msg = json.loads(data.decode("utf-8"))
        except Exception:
            return
        cmd = msg.get("cmd")
        if cmd == "trigger_call":
            if self._call_state == "calling":
                return
            src = str(msg.get("source") or "manual")
            if src not in ("manual", "kws"):
                src = "manual"
            kw = str(msg.get("keyword") or "")[:64]
            self._start_call(src, kw)
        elif cmd == "barge_in":
            call = self._active_call
            if call is not None and self._call_state == "calling":
                log.info("Triggering VoiceCall barge_in on request")
                try:
                    await call.barge_in()
                except Exception as exc:
                    log.warning("barge_in failed (%s)", type(exc).__name__)
                self.send_frame(MSG_FLUSH, b"")
                self.post_event({"event": "flushed"})
            elif self._call_state != "calling":
                self._start_call("manual")
        elif cmd == "stop_call":
            await self._stop_call()
        elif cmd == "reload_config":
            await self.refresh_config()
            self.send_status(force=True)

    def _handle_mic_pcm(self, raw_pcm: bytes) -> None:
        gain = float(self._cfg.get("mic_gain", 6.0))
        boosted, raw_rms, boost_rms = self._hpf.process(raw_pcm, gain)
        self._last_raw_rms = raw_rms
        self._last_boost_rms = boost_rms

        if self._call_state == "calling" and self._call_source is not None:
            up = self._call_upsampler.feed(boosted)
            self._call_source.push_24k(up)
        elif self._call_state == "cooldown":
            if time.monotonic() >= self._cooldown_until:
                self._call_state = "listening_wake"
                if self._detector is not None:
                    try:
                        self._detector.reset()
                    except Exception:
                        pass
                self.send_status(force=True)
        else:
            self._append_preroll(boosted)
            if self._cfg.get("wake_enabled", True) and self._detector is not None:
                try:
                    woke = self._detector.feed(boosted)
                except Exception as exc:
                    log.warning("WakeWordDetector feed failed (%s); resetting", type(exc).__name__)
                    try:
                        self._detector.reset()
                    except Exception:
                        pass
                    woke = False
                if woke:
                    self._start_call("wakeword")

        self.send_status(force=False)

    async def handle_client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self._conn_id += 1
        my_id = self._conn_id
        old_w = self._writer
        self._writer = writer
        if old_w is not None and not old_w.is_closing():
            try:
                old_w.close()
            except Exception:
                pass
        log.info("LX04 bridge client connected (conn=%d)", my_id)
        self._hpf.reset()
        await self.refresh_config()
        self.send_status(force=True)
        asyncio.create_task(self._warm_vm_cache())

        try:
            while not self._stopping:
                if (time.monotonic() - self._last_cfg_ts) >= 30.0:
                    await self.refresh_config()
                if (time.monotonic() - self._last_vm_warm_ts) >= VM_WARM_INTERVAL_S and self._call_state == "listening_wake":
                    asyncio.create_task(self._warm_vm_cache())
                header = await reader.readexactly(5)
                msg_type, length = struct.unpack(">BI", header)
                if length > MAX_FRAME_PAYLOAD:
                    raise ValueError(f"frame too large: {length}")
                payload = await reader.readexactly(length) if length > 0 else b""
                if msg_type == MSG_MIC_PCM_16K:
                    self._handle_mic_pcm(payload)
                elif msg_type == MSG_JSON:
                    await self._handle_control(payload)
        except (asyncio.IncompleteReadError, ConnectionResetError, BrokenPipeError):
            log.info("LX04 bridge client disconnected (conn=%d)", my_id)
        except Exception as exc:
            log.warning("Bridge client error (conn=%d): %s", my_id, type(exc).__name__)
        finally:
            if self._conn_id == my_id:
                self._writer = None
                if self._call_task is not None and not self._call_task.done():
                    await self._stop_call()
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:
                pass

    async def _open_link_session(
        self,
        pairing: dict[str, Any],
        wake_if_suspended: bool = True,
    ) -> tuple[LinkSession, asyncio.Event, asyncio.Task, str]:
        ident = identity.load_or_create()
        node_id = ident.paired_node_id(pairing)
        if node_id is None:
            raise ConnectionError("no node id")
        owner = config.pairing_owner(pairing)
        used_cache = self._vm_cache is not None
        session: LinkSession | None = None
        session_stop = asyncio.Event()
        connection: asyncio.Task | None = None
        for attempt in range(2):
            vm = await self._get_vm_info(pairing, force_refresh=(attempt > 0))
            vm_state = str(vm.get("vm_state") or vm.get("state") or "").upper()
            if wake_if_suspended and vm_state == "SUSPENDED":
                log.info("VM suspended; waking vm_id=%s", muse_api.vm_session_id(vm))
                await asyncio.to_thread(
                    muse_api.wake_vm,
                    pairing["access_token"],
                    muse_api.vm_session_id(vm),
                    muse_api.api_root(pairing.get("api_url_v2", "")),
                )
                await asyncio.sleep(1.5)
                vm = await self._get_vm_info(pairing, force_refresh=True)
            session = LinkSession(
                noise_host=server_hosts.noise_host(pairing.get("noise_host")),
                vm_id=muse_api.vm_session_id(vm),
                vm_auth_token=vm["vm_auth_token"],
                app_id=APP_ID,
                register_device=False,
                device=DeviceDescription(node_id, "Muse voice", __version__, {}),
                run_command=lambda *unused: {"ok": False, "error": "unsupported command"},
                owner_guard=lambda: config.pairing_is(owner),
            )
            connection = asyncio.create_task(session.run(session_stop))
            try:
                await session.wait_transport_ready(TRANSPORT_READY_TIMEOUT_S)
                return session, session_stop, connection, node_id
            except Exception:
                session_stop.set()
                try:
                    await asyncio.wait_for(connection, 2.0)
                except Exception:
                    connection.cancel()
                    await asyncio.gather(connection, return_exceptions=True)
                connection = None
                session_stop = asyncio.Event()
                if attempt == 0 and used_cache:
                    self._vm_cache = None
                    continue
                raise
        raise ConnectionError("session init failed")

    async def _stream_tts_bytes(self, session: LinkSession, message_id: str, timeout_s: float = 150.0) -> bytes:
        buf = bytearray()

        async def _pull() -> bytes:
            async for chunk in session.stream_tts(message_id):
                if len(buf) + len(chunk) > MAX_TTS_MP3_BYTES:
                    raise ValueError("TTS MP3 exceeds limit")
                buf.extend(chunk)
            return bytes(buf)

        return await asyncio.wait_for(_pull(), timeout=timeout_s)

    async def _ask_and_stream_tts(
        self,
        text: str,
        session_id: str | None = None,
        output_modality: str = "voice",
        device: str | None = None,
        want_audio: bool = True,
        wait_s: float = 55.0,
        tts_timeout_s: float = 150.0,
    ) -> dict[str, Any]:
        tls.client_context()
        state, pairing = config.pairing_state()
        if state not in (config.VALID, config.INVALID) or not pairing or not pairing.get("access_token"):
            return {"ok": False, "error": "not_paired"}
        if output_modality not in ("voice", "text"):
            output_modality = "voice"
        tid = None
        if session_id:
            try:
                tid = str(uuid.UUID(str(session_id)))
            except Exception:
                tid = None
        if not tid:
            tid = str(self._cfg.get("thread_id") or DEFAULT_THREAD_ID or uuid.uuid4())

        session, session_stop, connection, _ = await self._open_link_session(pairing, wake_if_suspended=True)
        follower: asyncio.Task | None = None
        try:
            turn = MuseTurn(tid)
            opened = asyncio.Event()
            changed = asyncio.Event()

            async def _follow() -> None:
                async for ev in session.subscribe_chat(tid, opened=opened):
                    events = turn.feed(ev)
                    if events:
                        changed.set()

            follower = asyncio.create_task(_follow())
            loop = asyncio.get_running_loop()
            deadline = loop.time() + wait_s
            fresh = False

            wait_open = asyncio.create_task(opened.wait())
            done, pending = await asyncio.wait({wait_open, follower}, timeout=min(12.0, wait_s), return_when=asyncio.FIRST_COMPLETED)
            for p in pending:
                if p is wait_open:
                    p.cancel()
            if not opened.is_set():
                if follower.done() and not follower.cancelled():
                    exc = follower.exception()
                    if isinstance(exc, HttpStreamError) and exc.status == 404:
                        fresh = True
                        follower = None
                    else:
                        return {"ok": False, "error": f"subscribe_failed:{type(exc).__name__ if exc else 'closed'}"}
                else:
                    return {"ok": False, "error": "subscribe_timeout"}

            resp = await asyncio.wait_for(
                session.send_chat(text, session_id=tid, output_modality=output_modality, device=device),
                timeout=max(5.0, deadline - loop.time()),
            )
            if not resp.get("ok"):
                return {"ok": False, "error": str(resp.get("error") or "send_chat_failed")}
            try:
                turn.acknowledge(acknowledgement(resp), follow_up=fresh)
            except ValueError as exc:
                return {"ok": False, "error": str(exc)}

            if fresh:
                opened = asyncio.Event()
                follower = asyncio.create_task(_follow())

            while True:
                now = time.monotonic()
                replies = [r for r in turn.replies.values() if isinstance(r, Reply) and r.text.strip()]
                if turn.settled(now) or (replies and turn.complete(now)):
                    break
                rem = deadline - loop.time()
                if rem <= 0 or (follower is not None and follower.done()):
                    break
                changed.clear()
                wait_ev = asyncio.create_task(changed.wait())
                wset = {wait_ev} if follower is None else {wait_ev, follower}
                await asyncio.wait(wset, timeout=min(rem, 0.5), return_when=asyncio.FIRST_COMPLETED)
                if not wait_ev.done():
                    wait_ev.cancel()

            replies = [r for r in turn.replies.values() if isinstance(r, Reply) and r.text.strip()]
            reply_text = "\n\n".join(r.text.strip() for r in replies)
            msg_id = replies[-1].message_id if replies else ""
            if not reply_text:
                return {"ok": False, "error": "empty_reply", "message_id": msg_id}

            audio_b64 = ""
            audio_source = ""
            tts_err = ""
            if want_audio and msg_id and output_modality == "voice":
                clamped_tts_timeout = max(10.0, min(240.0, float(tts_timeout_s)))
                try:
                    mp3 = await self._stream_tts_bytes(session, msg_id, timeout_s=clamped_tts_timeout)
                    if mp3:
                        audio_b64 = base64.b64encode(mp3).decode("ascii")
                        audio_source = "muse_tts"
                        log.info("stream_tts succeeded: message_id=%s bytes=%d", msg_id, len(mp3))
                except Exception as exc:
                    tts_err = f"{type(exc).__name__}"
                    log.warning("stream_tts fallback needed (message_id=%s err=%s)", msg_id, tts_err)

            out: dict[str, Any] = {
                "ok": True,
                "reply": reply_text,
                "message_id": msg_id,
                "audio_b64": audio_b64,
                "audio_source": audio_source,
            }
            if tts_err:
                out["tts_error"] = tts_err
            return out
        finally:
            if follower is not None and not follower.done():
                follower.cancel()
                await asyncio.gather(follower, return_exceptions=True)
            session_stop.set()
            try:
                await asyncio.wait_for(connection, 3.0)
            except Exception:
                connection.cancel()
                await asyncio.gather(connection, return_exceptions=True)

    async def _fetch_tts_by_message_id(self, message_id: str, tts_timeout_s: float = 150.0) -> dict[str, Any]:
        tls.client_context()
        state, pairing = config.pairing_state()
        if state not in (config.VALID, config.INVALID) or not pairing or not pairing.get("access_token"):
            return {"ok": False, "error": "not_paired"}
        mid = str(message_id or "").strip()
        if not mid or len(mid) > 128:
            return {"ok": False, "error": "invalid_message_id"}
        clamped_tts_timeout = max(10.0, min(240.0, float(tts_timeout_s)))
        session, session_stop, connection, _ = await self._open_link_session(pairing, wake_if_suspended=True)
        try:
            mp3 = await self._stream_tts_bytes(session, mid, timeout_s=clamped_tts_timeout)
            if not mp3:
                return {"ok": False, "error": "empty_audio"}
            log.info("tts_message succeeded: message_id=%s bytes=%d", mid, len(mp3))
            return {"ok": True, "audio_b64": base64.b64encode(mp3).decode("ascii"), "audio_source": "muse_tts"}
        except Exception as exc:
            log.warning("tts_message failed (message_id=%s err=%s)", mid, type(exc).__name__)
            return {"ok": False, "error": f"{type(exc).__name__}"}
        finally:
            session_stop.set()
            try:
                await asyncio.wait_for(connection, 3.0)
            except Exception:
                connection.cancel()
                await asyncio.gather(connection, return_exceptions=True)

    async def _handle_internal_http(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        async def _send_json(status: int, reason: str, obj: dict[str, Any]) -> None:
            raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
            hdr = (
                f"HTTP/1.1 {status} {reason}\r\n"
                f"Content-Type: application/json; charset=utf-8\r\n"
                f"Content-Length: {len(raw)}\r\n"
                f"Connection: close\r\n\r\n"
            ).encode("ascii")
            writer.write(hdr + raw)
            await writer.drain()

        try:
            req_line = await asyncio.wait_for(reader.readline(), timeout=5.0)
            if not req_line:
                return
            parts = req_line.decode("latin-1", errors="ignore").strip().split()
            if len(parts) < 2:
                await _send_json(400, "Bad Request", {"ok": False, "error": "bad_request"})
                return
            method, path = parts[0].upper(), parts[1].split("?", 1)[0]
            headers: dict[str, str] = {}
            content_len = 0
            while True:
                hline = await asyncio.wait_for(reader.readline(), timeout=5.0)
                if not hline or hline in (b"\r\n", b"\n"):
                    break
                s = hline.decode("latin-1", errors="ignore").strip()
                if ":" in s:
                    k, v = s.split(":", 1)
                    kl = k.strip().lower()
                    vl = v.strip()
                    headers[kl] = vl
                    if kl == "content-length":
                        try:
                            content_len = int(vl)
                        except ValueError:
                            content_len = 0
            if content_len < 0 or content_len > MAX_INTERNAL_BODY_BYTES:
                await _send_json(413, "Payload Too Large", {"ok": False, "error": "body_too_large"})
                return
            body = await asyncio.wait_for(reader.readexactly(content_len), timeout=10.0) if content_len > 0 else b""
            if method == "GET" and path == "/internal/health":
                await _send_json(200, "OK", {"ok": True, "port": INTERNAL_HTTP_PORT})
                return
            if method != "POST":
                await _send_json(404, "Not Found", {"ok": False, "error": "not_found"})
                return
            expected = _load_internal_token()
            if expected:
                provided = headers.get("x-lx04-gadget-token", "")
                if not hmac.compare_digest(provided, expected):
                    await _send_json(403, "Forbidden", {"ok": False, "error": "invalid_token"})
                    return
            try:
                payload = json.loads(body.decode("utf-8")) if body else {}
            except Exception:
                await _send_json(400, "Bad Request", {"ok": False, "error": "invalid_json"})
                return
            if path == "/internal/ask_voice":
                txt = str(payload.get("text") or "").strip()
                if not txt:
                    await _send_json(400, "Bad Request", {"ok": False, "error": "empty_text"})
                    return
                res = await self._ask_and_stream_tts(
                    text=txt,
                    session_id=payload.get("session_id"),
                    output_modality=str(payload.get("output_modality") or "voice"),
                    device=payload.get("device"),
                    want_audio=bool(payload.get("want_audio", True)),
                    wait_s=float(payload.get("wait_s", 55.0)),
                    tts_timeout_s=float(payload.get("tts_timeout_s", 150.0)),
                )
                await _send_json(200 if res.get("ok") else 502, "OK" if res.get("ok") else "Bad Gateway", res)
                return
            if path == "/internal/tts_message":
                res = await self._fetch_tts_by_message_id(
                    str(payload.get("message_id") or ""),
                    tts_timeout_s=float(payload.get("tts_timeout_s", 150.0)),
                )
                await _send_json(200 if res.get("ok") else 502, "OK" if res.get("ok") else "Bad Gateway", res)
                return
            await _send_json(404, "Not Found", {"ok": False, "error": "not_found"})
        except Exception as exc:
            log.warning("Internal HTTP error: %s", type(exc).__name__)
            try:
                await _send_json(500, "Internal Server Error", {"ok": False, "error": type(exc).__name__})
            except Exception:
                pass
        finally:
            try:
                writer.close()
                await writer.wait_closed()
            except Exception:
                pass

    async def run(self) -> None:
        await self.refresh_config()
        server = await asyncio.start_server(self.handle_client, LISTEN_HOST, LISTEN_PORT)
        internal_srv = await asyncio.start_server(self._handle_internal_http, INTERNAL_HTTP_HOST, INTERNAL_HTTP_PORT)
        log.info("Listening strictly on %s:%d (internal HTTP %s:%d)", LISTEN_HOST, LISTEN_PORT, INTERNAL_HTTP_HOST, INTERNAL_HTTP_PORT)
        stop_ev = asyncio.Event()
        loop = asyncio.get_running_loop()
        for sig in (signal.SIGINT, signal.SIGTERM):
            try:
                loop.add_signal_handler(sig, stop_ev.set)
            except NotImplementedError:
                pass
        await stop_ev.wait()
        self._stopping = True
        w = self._writer
        self._writer = None
        if w is not None and not w.is_closing():
            try:
                w.close()
            except Exception:
                pass
        server.close()
        internal_srv.close()
        await self._stop_call()
        try:
            self._event_q.put_nowait(None)
        except queue.Full:
            pass
        if self._detector is not None:
            try:
                self._detector.close()
            except Exception:
                pass


def main() -> None:
    asyncio.run(BridgeServer().run())


if __name__ == "__main__":
    main()
