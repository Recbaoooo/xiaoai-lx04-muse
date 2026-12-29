"""Dual Chinese + English local keyword spotter powered by sherpa-onnx.

Runs entirely inside the unprivileged lx04-panel service,
using official real-speech 3.3M Zipformer int8 models:
  - Chinese: sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01
  - English: sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01
"""

from __future__ import annotations

import gc
import logging
import math
import queue
import threading
import time
from array import array
from collections import deque
from pathlib import Path
from typing import Callable

log = logging.getLogger("lx04-kws")
if not log.handlers:
    _handler = logging.StreamHandler()
    _handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    log.addHandler(_handler)
    log.setLevel(logging.INFO)
    log.propagate = False

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
ZH_MODEL_DIR = MODELS_DIR / "sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01"
EN_MODEL_DIR = MODELS_DIR / "sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01"

ZH_KEYWORDS_DEFAULT: list[tuple[str, str]] = [
    ("n ǐ h ǎo m iù s ī", "你好缪斯"),
    ("n ǐ h ǎo m ù s ī", "你好缪斯"),
    ("h ēi m iù s ī", "嘿缪斯"),
]

EN_KEYWORDS_DEFAULT: list[tuple[str, str]] = [
    ("▁HE Y ▁MU SE", "Hey_Muse"),
    ("▁HI ▁MU SE", "Hi_Muse"),
    ("▁OKAY ▁MU SE", "OK_Muse"),
]

# Backward-compatible aliases
ZH_KEYWORDS = ZH_KEYWORDS_DEFAULT
EN_KEYWORDS = EN_KEYWORDS_DEFAULT
ALL_KEYWORD_LABELS = [label.replace("_", " ") for _, label in ZH_KEYWORDS_DEFAULT + EN_KEYWORDS_DEFAULT]


def _normalize_extra_keywords(raw: list[dict] | None) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    if not isinstance(raw, list):
        return out
    for item in raw:
        if not isinstance(item, dict):
            continue
        toks = str(item.get("pinyin") or item.get("tokens") or "").strip()
        label = str(item.get("label") or "").strip().replace(" ", "_").replace("@", "")
        if toks and label:
            out.append((toks, label))
    return out

# Per-model sensitivity presets tuned on positive (EN/ZH TTS at 0dB & -26dB*8) and negative (XiaoAi/music/news/chat) clips.
SENSITIVITY_PRESETS = {
    "low": {"zh_score": 1.4, "zh_threshold": 0.30, "en_score": 1.4, "en_threshold": 0.22},
    "default": {"zh_score": 1.7, "zh_threshold": 0.22, "en_score": 1.6, "en_threshold": 0.12},
    "high": {"zh_score": 2.0, "zh_threshold": 0.16, "en_score": 1.9, "en_threshold": 0.08},
}


class OnePoleHpf:
    """1-pole DC/rumble high-pass filter (~78 Hz cutoff) with adaptive far-field AGC & energy gate."""

    def __init__(self, alpha: float = 0.97) -> None:
        self._alpha = alpha
        self._x1 = 0.0
        self._y1 = 0.0
        self._noise_floor = 3.0
        self._agc_gain = 8.0
        self._recent_rms: deque[float] = deque(maxlen=25)

    @property
    def noise_floor(self) -> float:
        return self._noise_floor

    def has_speech_energy(self) -> bool:
        peak = max(self._recent_rms) if self._recent_rms else 0.0
        return peak >= max(2.2, self._noise_floor * 1.45)

    def reset(self) -> None:
        self._x1 = 0.0
        self._y1 = 0.0
        self._noise_floor = 3.0
        self._agc_gain = 8.0
        self._recent_rms.clear()

    def process_to_float(self, pcm_s16le: bytes, gain: float) -> list[float]:
        n = len(pcm_s16le) // 2
        if n <= 0:
            return []
        src = array("h")
        src.frombytes(pcm_s16le[: n * 2])
        a = self._alpha
        x1 = self._x1
        y1 = self._y1
        hp = [0.0] * n
        sq_sum = 0.0
        for i in range(n):
            x = float(src[i])
            y = a * (y1 + x - x1)
            x1 = x
            y1 = y
            hp[i] = y
            sq_sum += y * y
        self._x1 = x1
        self._y1 = y1

        rms = math.sqrt(sq_sum / n)
        self._recent_rms.append(rms)
        base_gain = max(1.0, float(gain))
        max_gain = max(base_gain * 10.0, 120.0)
        if rms > max(2.2, self._noise_floor * 1.55):
            target_gain = max(base_gain, min(max_gain, (0.18 * 32768.0) / max(rms, 1.0)))
            if target_gain > self._agc_gain:
                # Instant attack on speech onset so first syllable is never attenuated
                self._agc_gain = target_gain
            else:
                self._agc_gain = 0.15 * target_gain + 0.85 * self._agc_gain
        else:
            nf = 0.05 * rms + 0.95 * self._noise_floor
            self._noise_floor = max(1.0, min(40.0, nf))
            self._agc_gain = 0.06 * base_gain + 0.94 * self._agc_gain

        scale = self._agc_gain / 32768.0
        knee = 0.78
        head = 1.0 - knee
        out = [0.0] * n
        for i in range(n):
            v = hp[i] * scale
            av = abs(v)
            if av > knee:
                y = knee + head * math.tanh((av - knee) / head)
                v = y if v >= 0.0 else -y
            if v > 1.0:
                v = 1.0
            elif v < -1.0:
                v = -1.0
            out[i] = v
        return out


def _write_keywords_file(path: Path, entries: list[tuple[str, str]]) -> None:
    lines = [f"{toks} @{label}" for toks, label in entries]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def _build_spotter(
    model_dir: Path,
    keywords_file: Path,
    keywords_score: float,
    keywords_threshold: float,
    num_threads: int = 2,
):
    import sherpa_onnx

    encoder = model_dir / "encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx"
    decoder = model_dir / "decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx"
    joiner = model_dir / "joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx"
    tokens = model_dir / "tokens.txt"
    for p in (encoder, decoder, joiner, tokens, keywords_file):
        if not p.exists():
            raise FileNotFoundError(f"Missing KWS file: {p}")
    return sherpa_onnx.KeywordSpotter(
        tokens=str(tokens),
        encoder=str(encoder),
        decoder=str(decoder),
        joiner=str(joiner),
        num_threads=num_threads,
        keywords_file=str(keywords_file),
        keywords_score=keywords_score,
        keywords_threshold=keywords_threshold,
        provider="cpu",
    )


class DualKwsEngine:
    """Non-blocking dual ZH+EN keyword spotter running on a single worker thread."""

    def __init__(
        self,
        on_wake: Callable[[str], None],
        sensitivity: str = "default",
        refractory_sec: float = 1.6,
        data_dir: Path | None = None,
        extra_zh: list[dict] | None = None,
        extra_en: list[dict] | None = None,
        use_default_zh: bool = True,
    ) -> None:
        self._on_wake = on_wake
        self._refractory_sec = refractory_sec
        self._sensitivity = sensitivity if sensitivity in SENSITIVITY_PRESETS else "default"
        self._data_dir = (data_dir or MODELS_DIR).resolve()
        self._extra_zh = _normalize_extra_keywords(extra_zh)
        self._extra_en = _normalize_extra_keywords(extra_en)
        self._use_default_zh = bool(use_default_zh)
        self._queue: queue.Queue[tuple[bytes, float] | None] = queue.Queue(maxsize=40)
        self._hpf = OnePoleHpf(alpha=0.97)
        self._lock = threading.Lock()
        self._paused = False
        self._reset_pending = False
        self._reload_pending = False
        self._stopping = False
        self._stop_ev = threading.Event()
        self._ready = False
        self._reason = "initializing"
        self._permanent_failure = False
        self._last_wake_ts = 0.0
        self._zh = None
        self._en = None
        self._zh_stream = None
        self._en_stream = None
        self._zh_kw_file = self._data_dir / "kws_keywords_zh.txt"
        self._en_kw_file = self._data_dir / "kws_keywords_en.txt"
        self._worker: threading.Thread | None = None

    def _active_zh_list_locked(self) -> list[tuple[str, str]]:
        if self._extra_zh and not self._use_default_zh:
            return list(self._extra_zh)
        return list(self._extra_zh) + list(ZH_KEYWORDS_DEFAULT)

    @property
    def keyword_labels(self) -> list[str]:
        with self._lock:
            combined = self._active_zh_list_locked() + list(self._extra_en) + list(EN_KEYWORDS_DEFAULT)
        seen: set[str] = set()
        labels: list[str] = []
        for _, lbl in combined:
            disp = lbl.replace("_", " ")
            if disp not in seen:
                seen.add(disp)
                labels.append(disp)
        return labels

    @property
    def ready(self) -> bool:
        return self._ready

    @property
    def reason(self) -> str:
        return self._reason

    @property
    def sensitivity(self) -> str:
        return self._sensitivity

    def start(self) -> None:
        if self._worker is not None:
            return
        self._worker = threading.Thread(target=self._run, daemon=True, name="dual-kws")
        self._worker.start()

    def stop(self) -> None:
        self._stopping = True
        self._stop_ev.set()
        try:
            self._queue.put_nowait(None)
        except queue.Full:
            pass
        if self._worker is not None:
            self._worker.join(timeout=3.0)
            if not self._worker.is_alive():
                self._worker = None
            else:
                log.warning("DualKwsEngine worker did not exit within 3s")

    def set_paused(self, paused: bool) -> None:
        with self._lock:
            if paused != self._paused:
                self._paused = paused
                if not paused:
                    self._reset_pending = True

    def set_sensitivity(self, sensitivity: str) -> None:
        sens = sensitivity if sensitivity in SENSITIVITY_PRESETS else "default"
        with self._lock:
            if sens != self._sensitivity:
                self._sensitivity = sens
                self._reload_pending = True

    def reload_keywords(
        self,
        extra_zh: list[dict] | None = None,
        extra_en: list[dict] | None = None,
        use_default_zh: bool | None = None,
    ) -> None:
        nzh = _normalize_extra_keywords(extra_zh)
        nen = _normalize_extra_keywords(extra_en)
        with self._lock:
            next_def = self._use_default_zh if use_default_zh is None else bool(use_default_zh)
            if nzh != self._extra_zh or nen != self._extra_en or next_def != self._use_default_zh:
                self._extra_zh = nzh
                self._extra_en = nen
                self._use_default_zh = next_def
                self._reload_pending = True

    def feed_pcm(self, pcm_s16le: bytes, gain: float) -> None:
        if not self._ready or self._stopping:
            return
        with self._lock:
            if self._paused:
                return
        item = (pcm_s16le, gain)
        try:
            self._queue.put_nowait(item)
        except queue.Full:
            try:
                self._queue.get_nowait()
            except queue.Empty:
                pass
            try:
                self._queue.put_nowait(item)
            except queue.Full:
                pass

    def _load_models(self) -> bool:
        try:
            if not ZH_MODEL_DIR.exists() or not EN_MODEL_DIR.exists():
                self._ready = False
                self._reason = "models_missing"
                self._permanent_failure = True
                log.warning(
                    "KWS models not found under %s. Run scripts/download-models.sh to enable local wake words.",
                    MODELS_DIR,
                )
                return False
            # Release previous ONNX models first so peak RAM does not double on reload.
            self._zh = None
            self._en = None
            self._zh_stream = None
            self._en_stream = None
            gc.collect()
            with self._lock:
                sens = self._sensitivity
                zh_list = self._active_zh_list_locked()
                en_list = list(self._extra_en) + list(EN_KEYWORDS_DEFAULT)
            preset = SENSITIVITY_PRESETS[sens]
            self._data_dir.mkdir(parents=True, exist_ok=True)
            _write_keywords_file(self._zh_kw_file, zh_list)
            _write_keywords_file(self._en_kw_file, en_list)
            zh = _build_spotter(
                ZH_MODEL_DIR,
                self._zh_kw_file,
                keywords_score=preset["zh_score"],
                keywords_threshold=preset["zh_threshold"],
                num_threads=1,
            )
            en = _build_spotter(
                EN_MODEL_DIR,
                self._en_kw_file,
                keywords_score=preset["en_score"],
                keywords_threshold=preset["en_threshold"],
                num_threads=1,
            )
            self._zh = zh
            self._en = en
            self._zh_stream = zh.create_stream()
            self._en_stream = en.create_stream()
            self._hpf.reset()
            self._ready = True
            self._reason = "ready"
            self._permanent_failure = False
            log.info(
                "DualKwsEngine ready (sensitivity=%s, zh=%.2f/%.2f, en=%.2f/%.2f, keywords=%d)",
                sens,
                preset["zh_score"],
                preset["zh_threshold"],
                preset["en_score"],
                preset["en_threshold"],
                len(zh_list) + len(en_list),
            )
            return True
        except ImportError:
            self._ready = False
            self._reason = "sherpa_onnx_not_installed"
            self._permanent_failure = True
            log.info("sherpa-onnx not installed; local KWS disabled.")
            return False
        except FileNotFoundError as exc:
            self._ready = False
            self._reason = "models_incomplete"
            self._permanent_failure = True
            log.warning("KWS model files incomplete: %s", exc)
            return False
        except Exception as exc:
            self._ready = False
            self._reason = f"init_error: {type(exc).__name__}"
            self._permanent_failure = False
            log.exception("Failed to initialize DualKwsEngine: %s", exc)
            return False

    def _reset_streams(self) -> None:
        self._hpf.reset()
        if self._zh is not None and self._zh_stream is not None:
            self._zh.reset_stream(self._zh_stream)
        if self._en is not None and self._en_stream is not None:
            self._en.reset_stream(self._en_stream)
        while True:
            try:
                self._queue.get_nowait()
            except queue.Empty:
                break

    def _run(self) -> None:
        while not self._stopping:
            if not self._ready:
                if self._permanent_failure:
                    break
                if not self._load_models():
                    if self._permanent_failure:
                        break
                    self._stop_ev.wait(10.0)
                    continue
            with self._lock:
                do_reload = self._reload_pending
                do_reset = self._reset_pending
                paused = self._paused
                self._reload_pending = False
                self._reset_pending = False
            if do_reload:
                self._load_models()
                continue
            if do_reset:
                self._reset_streams()
                continue
            try:
                item = self._queue.get(timeout=0.2)
            except queue.Empty:
                continue
            if item is None or self._stopping:
                break
            if paused:
                continue
            pcm, gain = item
            samples = self._hpf.process_to_float(pcm, gain)
            if not samples:
                continue
            detected = ""
            try:
                self._zh_stream.accept_waveform(16000, samples)
                while self._zh.is_ready(self._zh_stream):
                    self._zh.decode_stream(self._zh_stream)
                    res = self._zh.get_result(self._zh_stream)
                    if res:
                        detected = res.strip()
                        self._zh.reset_stream(self._zh_stream)
                        break

                if not detected:
                    self._en_stream.accept_waveform(16000, samples)
                    while self._en.is_ready(self._en_stream):
                        self._en.decode_stream(self._en_stream)
                        res = self._en.get_result(self._en_stream)
                        if res:
                            detected = res.strip()
                            self._en.reset_stream(self._en_stream)
                            break
            except Exception as exc:
                log.warning("KWS decode error: %s", exc)
                continue

            if detected:
                display = detected.replace("_", " ")
                if not self._hpf.has_speech_energy():
                    log.info("Suppressed quiet-room false wake (%s, nf=%.2f)", display, self._hpf.noise_floor)
                    self._reset_streams()
                    continue
                now = time.monotonic()
                if (now - self._last_wake_ts) >= self._refractory_sec:
                    self._last_wake_ts = now
                    log.info("KWS wake detected: %s", display)
                    self._reset_streams()
                    try:
                        self._on_wake(display)
                    except Exception as exc:
                        log.warning("on_wake callback error: %s", exc)
