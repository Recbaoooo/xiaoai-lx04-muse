#!/usr/bin/env python3
"""Targeted regression tests for v0.2.0 fixes and security hardening."""

from __future__ import annotations

import ast
import copy
import importlib.util
import pathlib
import sys
import tempfile
import threading
import time
from unittest import mock

from fastapi.testclient import TestClient

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "homelab-panel"))

import server  # noqa: E402


def _snapshot_globals():
    return (
        copy.deepcopy(server._state),
        copy.deepcopy(server._config),
        server.BRIEFINGS_DIR,
        server.BRIEFINGS_FILE,
        server.TTS_CACHE_DIR,
        server._record_history,
        server._send_vb_cmd,
        server._synthesize_mp3,
        server._load_gadget_token,
    )


def _restore_globals(snap):
    st, cfg, bdir, bfile, tdir, rec_h, send_vb, synth, load_tok = snap
    with server._state_lock:
        server._state.clear()
        server._state.update(st)
    with server._cfg_lock:
        server._config.clear()
        server._config.update(cfg)
    server.BRIEFINGS_DIR = bdir
    server.BRIEFINGS_FILE = bfile
    server.TTS_CACHE_DIR = tdir
    server._record_history = rec_h
    server._send_vb_cmd = send_vb
    server._synthesize_mp3 = synth
    server._load_gadget_token = load_tok


def test_briefing_race_stale_mp3_and_delete(client: TestClient, tmp: pathlib.Path) -> None:
    server.BRIEFINGS_DIR = tmp / "briefings"
    server.BRIEFINGS_FILE = server.BRIEFINGS_DIR / "briefings.json"
    server.TTS_CACHE_DIR = tmp / "tts"
    server.BRIEFINGS_DIR.mkdir(parents=True, exist_ok=True)
    server.TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)

    # Disable network TTS inside background thread
    def _fake_synth(text: str, voice: str, rate: str, out_path: pathlib.Path) -> bool:
        out_path.write_bytes(b"ID3" + b"\x00" * 300)
        return True

    recorded: list[tuple] = []
    server._synthesize_mp3 = _fake_synth
    server._send_vb_cmd = lambda *a, **kw: True
    server._record_history = lambda *a, **kw: recorded.append(a)

    # Seed stale MP3 before saving new briefing
    stale_mp3 = server.BRIEFINGS_DIR / "morning.mp3"
    stale_mp3.write_bytes(b"OLD_AUDIO")
    with mock.patch.object(threading.Thread, "start", lambda self: None):
        res = server._save_briefing_entry("morning", "New Morning", "Today is sunny.", speak=False)
    assert res["ok"] is True
    assert not stale_mp3.exists(), "Stale morning.mp3 must be unlinked on save"

    # Now play briefing -> enters speaking/edge_tts, records history
    play = server._play_briefing_slot("morning")
    assert play["ok"] is True
    assert server._state["muse_state"] == "speaking"
    assert server._state["audio_source"] == "edge_tts"
    assert any(r[0] == "briefing" for r in recorded), "Briefing playback must record history"

    # Late call_ended from the stopped VoiceCall must NOT kick speaker back to idle
    r_ev = client.post("/api/voice/event", json={"event": "call_ended", "had_reply": False})
    assert r_ev.status_code == 200
    assert server._state["muse_state"] == "speaking", "Late call_ended clobbered briefing playback!"

    # Late flushed must NOT switch edge_tts back to listening
    r_fl = client.post("/api/voice/event", json={"event": "flushed"})
    assert r_fl.status_code == 200
    assert server._state["muse_state"] == "speaking", "Late flushed clobbered briefing playback!"

    # DELETE /api/briefing/{slot} removes entry and MP3
    r_del = client.delete("/api/briefing/morning")
    assert r_del.status_code == 200 and r_del.json()["ok"] is True
    assert not stale_mp3.exists()
    r_list = client.get("/api/briefings")
    assert "morning" not in r_list.json()["items"]
    print("[OK] briefing race, stale MP3 unlink, history, and DELETE")


def test_gadget_token_auth(client: TestClient) -> None:
    server._load_gadget_token = lambda: "unit-test-secret-token"
    assert client.post("/api/gadget/panel", json={"action": "status"}).status_code == 403
    assert (
        client.post(
            "/api/gadget/panel",
            json={"action": "status"},
            headers={"X-LX04-Gadget-Token": "wrong-token"},
        ).status_code
        == 403
    )
    ok = client.post(
        "/api/gadget/panel",
        json={"action": "status"},
        headers={"X-LX04-Gadget-Token": "unit-test-secret-token"},
    )
    assert ok.status_code == 200 and ok.json()["ok"] is True
    print("[OK] /api/gadget/* token auth (403/403/200)")


def test_replay_fallback_and_empty(client: TestClient, tmp: pathlib.Path) -> None:
    server.TTS_CACHE_DIR = tmp / "tts_replay"
    server.TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)
    with server._state_lock:
        server._state["audio_url"] = ""
        server._state["reply"] = ""
    assert client.post("/api/voice/replay").status_code == 404

    def _fake_synth(text: str, voice: str, rate: str, out_path: pathlib.Path) -> bool:
        out_path.write_bytes(b"ID3" + b"\x00" * 300)
        return True

    server._synthesize_mp3 = _fake_synth
    with server._state_lock:
        server._state["audio_url"] = ""
        server._state["reply"] = "这是实时通话后的回答文本。"
    r = client.post("/api/voice/replay")
    assert r.status_code == 200
    body = r.json()
    assert body["ok"] is True and body["synthesized"] is True
    assert server._state["audio_source"] == "edge_tts"
    assert server._state["audio_url"].startswith("/api/audio/reply_")
    print("[OK] /api/voice/replay 404 empty & TTS fallback for realtime replies")


def test_dashboard_security_status(client: TestClient) -> None:
    r = client.get("/api/dashboard")
    assert r.status_code == 200
    sec = r.json().get("security")
    assert isinstance(sec, dict)
    for k in ("gadget_token_enabled", "musegadget_restricted", "voice_ws_token_enabled"):
        assert k in sec and isinstance(sec[k], bool)
    print("[OK] /api/dashboard security status object")


def test_bridge_and_restricted_runner_ast() -> None:
    # Ensure Pcm16To24 no longer contains dead noise_floor / last_gain properties
    bridge_path = ROOT / "homelab-panel" / "muse_voice_bridge.py"
    tree = ast.parse(bridge_path.read_text(encoding="utf-8"))
    for node in tree.body:
        if isinstance(node, ast.ClassDef) and node.name == "Pcm16To24":
            methods = {n.name for n in node.body if isinstance(n, ast.FunctionDef)}
            assert "noise_floor" not in methods, "Dead noise_floor property still in Pcm16To24"
            assert "last_gain" not in methods, "Dead last_gain property still in Pcm16To24"

    # Syntax-check musegadget-restricted.py and verify it references COMMAND_SPECS allowlist
    mr_path = ROOT / "homelab-panel" / "muse-commands" / "musegadget-restricted.py"
    mr_src = mr_path.read_text(encoding="utf-8")
    ast.parse(mr_src)
    assert "command disabled by device policy" in mr_src
    assert "RestrictedExecutor" in mr_src
    print("[OK] Pcm16To24 cleanup & musegadget-restricted.py AST checks")


def test_background_image_sanitization() -> None:
    ok_static = server._sanitize_background({"type": "image", "image": "/static/assets/backgrounds/bg_01.jpg"})
    ok_media = server._sanitize_background({"type": "image", "image": "/media/backgrounds/bg_01.jpg"})
    bad_quote = server._sanitize_background({"type": "image", "image": "/media/backgrounds/x');alert(1)//"})
    bad_trav = server._sanitize_background({"type": "image", "image": "/media/backgrounds/../secret.jpg"})
    bad_ext = server._sanitize_background({"type": "image", "image": "https://evil.tld/x.jpg"})
    assert ok_static["image"] == "/static/assets/backgrounds/bg_01.jpg"
    assert ok_media["image"] == "/media/backgrounds/bg_01.jpg"
    assert bad_quote["image"] == ""
    assert bad_trav["image"] == ""
    assert bad_ext["image"] == ""
    print("[OK] _sanitize_background strict allowlist & quote injection block")


def test_mascot_video_visibility_guard() -> None:
    css = (ROOT / "homelab-panel" / "static" / "style.css").read_text(encoding="utf-8")
    js = (ROOT / "homelab-panel" / "static" / "app.js").read_text(encoding="utf-8")
    vid_idx = css.index(".mascot-vid {")
    vid_block = css[vid_idx : css.index("}", vid_idx)]
    assert "opacity: 0;" not in vid_block, ".mascot-vid must not stay hidden at opacity: 0"
    play_idx = js.index("function playVideo(")
    play_block = js[play_idx : js.index("function activeIdleUrl(", play_idx)]
    assert 'img.style.display = "none"' not in play_block, "playVideo must keep static mascot img visible underneath"
    assert "img.style.display = \"block\"" in play_block, "playVideo must keep static mascot img displayed"
    print("[OK] mascot video visibility & fallback img guard")


def test_gadget_briefing_anti_interrupt(client: TestClient, tmp: pathlib.Path) -> None:
    server.BRIEFINGS_DIR = tmp / "briefings_guard"
    server.BRIEFINGS_FILE = server.BRIEFINGS_DIR / "briefings.json"
    server.BRIEFINGS_DIR.mkdir(parents=True, exist_ok=True)
    (server.BRIEFINGS_DIR / "morning.mp3").write_bytes(b"ID3" + b"\x00" * 300)
    server._save_briefings({
        "morning": {
            "slot": "morning",
            "title": "Morning",
            "text": "Good morning briefing body.",
            "saved_at": int(time.time()),
            "saved_at_str": "12-29 18:35",
            "audio_ready": True,
            "audio_source": "muse_tts",
        }
    })
    cmds: list[str] = []
    server._send_vb_cmd = lambda cmd, *a, **kw: (cmds.append(cmd) or True)
    server._load_gadget_token = lambda: "guard-token"

    # Case 1: Live realtime VoiceCall has already spoken >= 80 chars -> gadget play MUST skip
    with server._state_lock:
        server._state["muse_state"] = "speaking"
        server._state["audio_source"] = "realtime"
        server._voice_call_ctx["reply_buf"] = "早" * 90
        server._voice_call_ctx["speaking_started_at"] = time.monotonic() - 10.0

    r_skip = client.post(
        "/api/gadget/briefing",
        json={"action": "play", "slot": "morning"},
        headers={"X-LX04-Gadget-Token": "guard-token"},
    )
    assert r_skip.status_code == 200
    assert r_skip.json().get("skipped_duplicate") is True
    assert cmds == [], "stop_call must NOT fire when live voice call is already reading aloud"
    assert server._state["audio_source"] == "realtime"

    # Case 2: Manual /api/briefing/play ALWAYS interrupts and plays immediately
    r_manual = client.post("/api/briefing/play", json={"slot": "morning"})
    assert r_manual.status_code == 200
    assert r_manual.json().get("played_on_speaker") is True
    assert cmds == ["stop_call"]
    assert server._state["audio_source"] == "muse_tts"

    # Case 3: Fresh VoiceCall before speaking -> gadget play succeeds immediately
    cmds.clear()
    with server._state_lock:
        server._state["muse_state"] = "listening"
        server._state["audio_source"] = "realtime"
        server._voice_call_ctx["reply_buf"] = ""
        server._voice_call_ctx["speaking_started_at"] = 0.0

    r_ok = client.post(
        "/api/gadget/briefing",
        json={"action": "play", "slot": "morning"},
        headers={"X-LX04-Gadget-Token": "guard-token"},
    )
    assert r_ok.status_code == 200
    assert r_ok.json().get("played_on_speaker") is True
    assert cmds == ["stop_call"]
    print("[OK] gadget briefing anti-interrupt guard (skip / manual / fresh)")


def test_quick_actions_and_panel_volume(client: TestClient) -> None:
    # Sanitization drops invalid action IDs and empty phrases
    cleaned = server._sanitize_quick_actions([
        {"phrase": "安静一点", "action": "volume_down", "value": "3"},
        {"phrase": "", "action": "volume_up"},
        {"phrase": "恶意指令", "action": "system.run"},
        {"phrase": "安静一点", "action": "volume_up"},
    ])
    assert cleaned == [{"phrase": "安静一点", "action": "volume_down", "value": "3"}]

    fake_calls: list[tuple[str, str]] = []

    def _fake_vol(op: str, value: str = "") -> dict:
        fake_calls.append((op, value))
        return {"ok": True, "volume": 10, "min": 1, "max": 20, "pct": 50}

    with mock.patch.object(server, "_lx04_volume", _fake_vol), mock.patch.object(server, "_save_config", lambda c: None):
        server._load_gadget_token = lambda: "qa-token"
        # Disabled -> _try_quick_action returns None
        with server._cfg_lock:
            server._config["voice"]["quick_actions_enabled"] = False
        assert server._try_quick_action("调小音量") is None

        # Enabled + custom rule
        with server._cfg_lock:
            server._config["voice"]["quick_actions_enabled"] = True
            server._config["voice"]["quick_actions_custom"] = cleaned
        r_custom = server._try_quick_action("帮我安静一点")
        assert r_custom is not None and r_custom["quick_action"] == "volume_down" and r_custom["ok"] is True
        assert fake_calls[-1] == ("down", "3")

        # Built-in volume set & Aura mood
        r_set = server._try_quick_action("把音量调到60%")
        assert r_set is not None and r_set["quick_action"] == "volume_set" and fake_calls[-1] == ("set", "60%")
        r_mood = server._try_quick_action("切到午夜星云")
        assert r_mood is not None and r_mood["quick_action"] == "aura_mood" and r_mood["aura_mood"] == "nebula"

        # /api/gadget/panel supports volume & aura, rejects invalid mood
        hdr = {"X-LX04-Gadget-Token": "qa-token"}
        assert client.post("/api/gadget/panel", json={"action": "volume_down"}, headers=hdr).status_code == 200
        assert client.post("/api/gadget/panel", json={"action": "aura_surf", "value": "veil"}, headers=hdr).status_code == 200
        assert client.post("/api/gadget/panel", json={"action": "aura_mood", "value": "bad"}, headers=hdr).status_code == 400
    print("[OK] Quick Actions config, custom rules, volume & Aura /api/gadget/panel")


def test_display_aura_api_validation(client: TestClient) -> None:
    r_bad = client.post("/api/display", json={"aura_mood": "neon_invalid"})
    assert r_bad.status_code == 400
    r_bad_s = client.post("/api/display", json={"aura_surf": "glass"})
    assert r_bad_s.status_code == 400
    r_bad_f = client.post("/api/display", json={"aura_font": "comic"})
    assert r_bad_f.status_code == 400

    with mock.patch.object(server, "_save_config", lambda cfg: None):
        r_ok = client.post("/api/display", json={"aura_mood": "nebula", "aura_surf": "veil", "aura_font": "mono"})
        assert r_ok.status_code == 200
        body = r_ok.json()
        assert body["ok"] is True
        assert body["aura"] == {"mood": "nebula", "surf": "veil", "font": "mono"}
        dash = client.get("/api/dashboard").json()
        assert dash["aura"] == {"mood": "nebula", "surf": "veil", "font": "mono"}
    print("[OK] POST /api/display aura_mood/surf/font sync & validation")


def main() -> int:
    snap = _snapshot_globals()
    client = TestClient(server.app)
    try:
        with tempfile.TemporaryDirectory() as td:
            tmp = pathlib.Path(td)
            test_briefing_race_stale_mp3_and_delete(client, tmp)
            test_gadget_token_auth(client)
            test_replay_fallback_and_empty(client, tmp)
            test_dashboard_security_status(client)
            test_bridge_and_restricted_runner_ast()
            test_background_image_sanitization()
            test_mascot_video_visibility_guard()
            test_gadget_briefing_anti_interrupt(client, tmp)
            test_quick_actions_and_panel_volume(client)
            test_display_aura_api_validation(client)
    finally:
        _restore_globals(snap)
    print("ALL_V020_REGRESSIONS_PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
