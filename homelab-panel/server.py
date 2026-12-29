from __future__ import annotations

import asyncio
import base64
import datetime as dt
import hashlib
import hmac
import json
import logging
import os
import re
import shlex
import shutil
import struct
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path
from typing import Any

log = logging.getLogger("lx04-panel")
MAX_VOICE_FRAME_PAYLOAD = 256 * 1024
_chime_lock = threading.Lock()
_OPTIONAL_API_TOKEN = os.environ.get("LX04_API_TOKEN", "").strip()

import edge_tts
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from collectors import DEFAULT_HOMELAB_SERVICES, DEFAULT_NETWORK_CFG, MetricsCollector, _WEEKDAYS, solar_to_lunar
from kws_engine import DualKwsEngine

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
DATA_DIR = Path(os.environ.get("LX04_DATA_DIR") or (BASE_DIR.parent / "data")).resolve()
DATA_DIR.mkdir(parents=True, exist_ok=True)
CONFIG_FILE = DATA_DIR / "config.json"
HISTORY_FILE = DATA_DIR / "history.json"
MASCOT_DIR = DATA_DIR / "mascot"
MASCOT_DIR.mkdir(parents=True, exist_ok=True)
BACKGROUNDS_DIR = DATA_DIR / "backgrounds"
BACKGROUNDS_DIR.mkdir(parents=True, exist_ok=True)
BRIEFINGS_DIR = DATA_DIR / "briefings"
BRIEFINGS_DIR.mkdir(parents=True, exist_ok=True)
BRIEFINGS_FILE = BRIEFINGS_DIR / "briefings.json"
DEFAULT_MASCOT_DIR = STATIC_DIR / "assets" / "default-mascot"
TTS_CACHE_DIR = Path("/tmp/lx04_tts_cache")
TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)

MASCOT_PRESETS = ("orb", "bot", "custom")
MASCOT_VIDEO_SLOTS = ("orb", "working", "done", "orb_night", "working_night", "done_night")
MASCOT_IMAGE_SLOTS = ("idle", "idle_night")
_media_version = int(time.time())

GRID_COLS = 12
GRID_ROWS = 6
ALLOWED_WIDGET_TYPES = {
    "clock",
    "time_only",
    "date_only",
    "weather",
    "mascot",
    "network",
    "homelab",
    "services",
    "mini_bar",
    "quick_actions",
    "note",
}
WIDGET_MIN_SIZE: dict[str, tuple[int, int]] = {
    "clock": (3, 1),
    "time_only": (2, 1),
    "date_only": (2, 1),
    "weather": (3, 1),
    "mascot": (3, 2),
    "network": (3, 2),
    "homelab": (3, 2),
    "services": (3, 2),
    "mini_bar": (4, 1),
    "quick_actions": (2, 1),
    "note": (3, 1),
}

ALLOWED_BOTTOM_BAR_ITEMS = (
    "ask",
    "mihome",
    "preset",
    "night",
    "details",
    "voice_live",
    "mode",
    "settings",
    "clock",
    "briefing",
)
DEFAULT_BOTTOM_BAR_ITEMS = ["ask", "mihome", "preset", "night", "details"]

ALLOWED_GRADIENTS = {"aurora", "sunset", "ocean", "forest", "lavender", "warm_paper"}
DEFAULT_BACKGROUND: dict[str, Any] = {
    "type": "theme",
    "color": "#0F172A",
    "gradient": "aurora",
    "image": "",
    "dim": 0.25,
    "card_opacity": 0.82,
    "text_tone": "auto",
}

DEFAULT_CUSTOM_LAYOUTS: list[dict[str, Any]] = [
    {
        "id": "custom_desk",
        "name": "自定义桌搭",
        "show_bottom_bar": True,
        "bottom_bar_items": list(DEFAULT_BOTTOM_BAR_ITEMS),
        "background": dict(DEFAULT_BACKGROUND),
        "widgets": [
            {"id": "w_clock_1", "type": "clock", "x": 0, "y": 0, "w": 7, "h": 2, "font_scale": 1.0, "text": ""},
            {"id": "w_weather_1", "type": "weather", "x": 0, "y": 2, "w": 7, "h": 2, "font_scale": 1.0, "text": ""},
            {"id": "w_net_1", "type": "network", "x": 0, "y": 4, "w": 4, "h": 2, "font_scale": 1.0, "text": ""},
            {"id": "w_lab_1", "type": "homelab", "x": 4, "y": 4, "w": 3, "h": 2, "font_scale": 1.0, "text": ""},
            {"id": "w_mascot_1", "type": "mascot", "x": 7, "y": 0, "w": 5, "h": 6, "font_scale": 1.0, "text": ""},
        ],
    },
    {
        "id": "custom_living",
        "name": "自定义客厅",
        "show_bottom_bar": False,
        "bottom_bar_items": list(DEFAULT_BOTTOM_BAR_ITEMS),
        "background": dict(DEFAULT_BACKGROUND),
        "widgets": [
            {"id": "w_clock_2", "type": "clock", "x": 0, "y": 0, "w": 7, "h": 3, "font_scale": 1.05, "text": ""},
            {"id": "w_weather_2", "type": "weather", "x": 0, "y": 3, "w": 7, "h": 2, "font_scale": 1.0, "text": ""},
            {"id": "w_mini_2", "type": "mini_bar", "x": 0, "y": 5, "w": 7, "h": 1, "font_scale": 1.0, "text": ""},
            {"id": "w_mascot_2", "type": "mascot", "x": 7, "y": 0, "w": 5, "h": 5, "font_scale": 1.0, "text": ""},
            {"id": "w_actions_2", "type": "quick_actions", "x": 7, "y": 5, "w": 5, "h": 1, "font_scale": 1.0, "text": "", "buttons": ["preset", "ask", "night", "mihome"]},
        ],
    },
]

ALLOWED_AURA_MOODS = ("auto", "aurora", "porcelain", "nebula", "dusk")
ALLOWED_AURA_SURFS = ("pure", "veil")
ALLOWED_AURA_FONTS = ("thin", "geo", "mono")


def _resolve_aura_cfg(cfg: dict[str, Any]) -> dict[str, str]:
    disp = cfg.get("display") if isinstance(cfg.get("display"), dict) else {}
    mood = str(disp.get("aura_mood") or "auto").strip()
    if mood not in ALLOWED_AURA_MOODS:
        mood = "auto"
    surf = str(disp.get("aura_surf") or "pure").strip()
    if surf not in ALLOWED_AURA_SURFS:
        surf = "pure"
    font = str(disp.get("aura_font") or "thin").strip()
    if font not in ALLOWED_AURA_FONTS:
        font = "thin"
    return {"mood": mood, "surf": surf, "font": font}


DEFAULT_CONFIG: dict[str, Any] = {
    "weather": {"city": "北京", "lat": 39.9042, "lon": 116.4074},
    "display": {
        "mode": "desk",
        "active_layout_id": "custom_desk",
        "aura_mood": "auto",
        "aura_surf": "pure",
        "aura_font": "thin",
    },
    "layouts": DEFAULT_CUSTOM_LAYOUTS,
    "theme": {"mode": "auto", "day_start": "07:00", "night_start": "21:30", "night_brightness": 0.14},
    "mascot": {
        "name": "Muse",
        "preset": "orb",
        "ambient_interval_sec": 60,
        "reminder": "喊「你好缪斯 / Hey Muse」· 小爱原厂",
    },
    "network": dict(DEFAULT_NETWORK_CFG),
    "homelab": {"services": list(DEFAULT_HOMELAB_SERVICES)},
    "voice": {
        "provider": "none",
        "muse_run_group": "",
        "thread_id": "",
        "wake_enabled": True,
        "meta_wake_enabled": False,
        "kws_use_default_zh": True,
        "wake_sensitivity": "default",
        "mic_gain": 6.0,
        "playback_gain": 2.6,
        "voice_idle_timeout": 18,
        "triggers": ["问muse", "让muse", "叫muse", "问缪斯", "缪斯", "慕斯"],
        "kws_zh_extra": [],
        "kws_en_extra": [],
        "tts_enabled": True,
        "tts_voice": "zh-CN-XiaoxiaoNeural",
        "tts_rate": "+6%",
        "thinking_tts_enabled": True,
        "thinking_phrase": "嗯，让我想一下",
        "max_tts_chars": 240,
        "auto_return_sec": 18,
        "quick_actions_enabled": True,
        "quick_actions_custom": [],
    },
}


ALLOWED_QUICK_ACTIONS = (
    "play_briefing_morning",
    "play_briefing_evening",
    "mode_desk",
    "mode_living",
    "mode_custom",
    "next_preset",
    "theme_dark",
    "theme_light",
    "theme_auto",
    "aura_mood",
    "aura_surf",
    "aura_font",
    "volume_up",
    "volume_down",
    "volume_set",
    "volume_get",
    "stop_audio",
    "reload",
)


def _sanitize_quick_actions(raw: Any) -> list[dict[str, str]]:
    if not isinstance(raw, list):
        return []
    out: list[dict[str, str]] = []
    seen_phrases: set[str] = set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        phrase = str(item.get("phrase") or "").strip()[:24]
        action = str(item.get("action") or "").strip().lower()
        value = str(item.get("value") or "").strip()[:32]
        if not phrase or action not in ALLOWED_QUICK_ACTIONS:
            continue
        key = phrase.lower()
        if key in seen_phrases:
            continue
        seen_phrases.add(key)
        out.append({"phrase": phrase, "action": action, "value": value})
        if len(out) >= 30:
            break
    return out


def _safe_float(val: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        f = float(val)
        if f != f:  # NaN check
            return fallback
        return max(lo, min(hi, f))
    except Exception:
        return fallback


def _clamp_int(val: Any, lo: int, hi: int, fallback: int) -> int:
    try:
        return max(lo, min(hi, int(round(float(val)))))
    except Exception:
        return fallback


def _sanitize_background(raw_bg: Any) -> dict[str, Any]:
    if not isinstance(raw_bg, dict):
        return dict(DEFAULT_BACKGROUND)
    btype = str(raw_bg.get("type") or "theme").strip()
    if btype not in ("theme", "solid", "gradient", "image"):
        btype = "theme"
    color = str(raw_bg.get("color") or DEFAULT_BACKGROUND["color"]).strip()
    if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
        color = str(DEFAULT_BACKGROUND["color"])
    gradient = str(raw_bg.get("gradient") or "aurora").strip()
    if gradient not in ALLOWED_GRADIENTS:
        gradient = "aurora"
    image = str(raw_bg.get("image") or "").strip()
    if image:
        if not re.fullmatch(r"/(?:static/assets|media)/backgrounds/[A-Za-z0-9._-]+", image) or ".." in image:
            image = ""
    try:
        dim = round(max(0.0, min(0.75, float(raw_bg.get("dim", 0.25)))), 2)
    except Exception:
        dim = 0.25
    try:
        card_opacity = round(max(0.35, min(1.0, float(raw_bg.get("card_opacity", 0.82)))), 2)
    except Exception:
        card_opacity = 0.82
    text_tone = str(raw_bg.get("text_tone") or "auto").strip()
    if text_tone not in ("auto", "light", "dark"):
        text_tone = "auto"
    return {
        "type": btype,
        "color": color,
        "gradient": gradient,
        "image": image,
        "dim": dim,
        "card_opacity": card_opacity,
        "text_tone": text_tone,
    }


def _sanitize_widget_buttons(raw_buttons: Any) -> list[str]:
    if not isinstance(raw_buttons, list):
        return list(DEFAULT_BOTTOM_BAR_ITEMS)
    out: list[str] = []
    for item in raw_buttons:
        s = str(item or "").strip()
        if s in ALLOWED_BOTTOM_BAR_ITEMS and s not in out:
            out.append(s)
        if len(out) >= 5:
            break
    if not out:
        return list(DEFAULT_BOTTOM_BAR_ITEMS)
    return out


def _sanitize_bottom_bar_items(raw_items: Any) -> list[str]:
    if not isinstance(raw_items, list):
        return list(DEFAULT_BOTTOM_BAR_ITEMS)
    out: list[str] = []
    for item in raw_items:
        s = str(item or "").strip()
        if s in ALLOWED_BOTTOM_BAR_ITEMS and s not in out:
            out.append(s)
        if len(out) >= 5:
            break
    if len(out) < 2:
        return list(DEFAULT_BOTTOM_BAR_ITEMS)
    return out


def _sanitize_layouts(raw_layouts: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_layouts, list):
        return [
            {
                "id": l["id"],
                "name": l["name"],
                "show_bottom_bar": bool(l["show_bottom_bar"]),
                "bottom_bar_items": _sanitize_bottom_bar_items(l.get("bottom_bar_items")),
                "background": _sanitize_background(l.get("background")),
                "widgets": [dict(w) for w in l["widgets"]],
            }
            for l in DEFAULT_CUSTOM_LAYOUTS
        ]
    cleaned: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for idx, item in enumerate(raw_layouts):
        if not isinstance(item, dict):
            continue
        lid = re.sub(r"[^a-zA-Z0-9_-]", "", str(item.get("id") or f"layout_{idx + 1}"))[:40]
        if not lid:
            lid = f"layout_{idx + 1}"
        if lid in seen_ids:
            lid = f"{lid}_{idx + 1}"
        seen_ids.add(lid)
        name = str(item.get("name") or f"自定义布局 {idx + 1}").strip()[:24] or f"自定义布局 {idx + 1}"
        show_bar = bool(item.get("show_bottom_bar", True))
        raw_widgets = item.get("widgets")
        widgets: list[dict[str, Any]] = []
        mascot_count = 0
        seen_wids: set[str] = set()
        if isinstance(raw_widgets, list):
            for w_idx, w in enumerate(raw_widgets):
                if not isinstance(w, dict):
                    continue
                wtype = str(w.get("type") or "").strip()
                if wtype not in ALLOWED_WIDGET_TYPES:
                    continue
                if wtype == "mascot":
                    if mascot_count >= 1:
                        continue
                    mascot_count += 1
                min_w, min_h = WIDGET_MIN_SIZE.get(wtype, (2, 1))
                ww = _clamp_int(w.get("w"), min_w, GRID_COLS, min_w)
                wh = _clamp_int(w.get("h"), min_h, GRID_ROWS, min_h)
                wx = _clamp_int(w.get("x"), 0, GRID_COLS - ww, 0)
                wy = _clamp_int(w.get("y"), 0, GRID_ROWS - wh, 0)
                try:
                    fs = round(max(0.7, min(1.4, float(w.get("font_scale", 1.0)))), 2)
                except Exception:
                    fs = 1.0
                wid = re.sub(r"[^a-zA-Z0-9_-]", "", str(w.get("id") or f"w_{wtype}_{w_idx + 1}"))[:40]
                if not wid or wid in seen_wids:
                    wid = f"w_{wtype}_{w_idx + 1}"
                seen_wids.add(wid)
                text = str(w.get("text") or "").strip()[:120]
                entry: dict[str, Any] = {
                    "id": wid,
                    "type": wtype,
                    "x": wx,
                    "y": wy,
                    "w": ww,
                    "h": wh,
                    "font_scale": fs,
                    "text": text,
                }
                if wtype == "quick_actions":
                    entry["buttons"] = _sanitize_widget_buttons(w.get("buttons"))
                widgets.append(entry)
        cleaned.append({
            "id": lid,
            "name": name,
            "show_bottom_bar": show_bar,
            "bottom_bar_items": _sanitize_bottom_bar_items(item.get("bottom_bar_items")),
            "background": _sanitize_background(item.get("background")),
            "widgets": widgets,
        })
    if not cleaned:
        return _sanitize_layouts(DEFAULT_CUSTOM_LAYOUTS)
    return cleaned


def _resolve_active_layout(cfg: dict[str, Any]) -> tuple[str, dict[str, Any]]:
    layouts = _sanitize_layouts(cfg.get("layouts"))
    active_id = str((cfg.get("display") or {}).get("active_layout_id") or "")
    for l in layouts:
        if l["id"] == active_id:
            return l["id"], l
    return layouts[0]["id"], layouts[0]


def _deep_merge(base: dict[str, Any], override: dict[str, Any]) -> dict[str, Any]:
    out = dict(base)
    for k, v in override.items():
        if isinstance(v, dict) and isinstance(out.get(k), dict):
            out[k] = _deep_merge(out[k], v)
        else:
            out[k] = v
    return out


def _sanitize_homelab_services(raw_svcs: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_svcs, list):
        return list(DEFAULT_HOMELAB_SERVICES)
    out: list[dict[str, Any]] = []
    for item in raw_svcs:
        if not isinstance(item, dict):
            continue
        label = str(item.get("label") or "").strip()[:24]
        unit = str(item.get("unit") or "").strip()[:80]
        if not label or not unit or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.@-]*", unit):
            continue
        scope = "user" if str(item.get("scope") or "system").strip() == "user" else "system"
        entry: dict[str, Any] = {"label": label, "unit": unit, "scope": scope}
        req_sock = str(item.get("require_socket") or "").strip()
        if req_sock.startswith("/") and ".." not in req_sock:
            entry["require_socket"] = req_sock[:160]
        out.append(entry)
        if len(out) >= 12:
            break
    return out


def _sanitize_network_cfg(raw_net: Any) -> dict[str, Any]:
    out = dict(DEFAULT_NETWORK_CFG)
    if not isinstance(raw_net, dict):
        return out
    ssh_host = str(raw_net.get("router_ssh_host") or "").strip()[:64]
    if ssh_host and not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._@-]*", ssh_host):
        ssh_host = ""
    out["router_ssh_host"] = ssh_host
    out["router_wan_iface"] = re.sub(r"[^A-Za-z0-9_.-]", "", str(raw_net.get("router_wan_iface") or "pppoe-wan"))[:32] or "pppoe-wan"
    out["router_lan_bridge"] = re.sub(r"[^A-Za-z0-9_.-]", "", str(raw_net.get("router_lan_bridge") or "br-lan"))[:32] or "br-lan"
    out["router_label"] = str(raw_net.get("router_label") or "路由器").strip()[:24] or "路由器"
    targets = raw_net.get("ping_targets")
    if isinstance(targets, list):
        cleaned = [str(t).strip()[:64] for t in targets if str(t).strip() and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.:-]*", str(t).strip())]
        if cleaned:
            out["ping_targets"] = cleaned[:5]
    return out


def _sanitize_extra_kws(raw_list: Any) -> list[dict[str, str]]:
    if not isinstance(raw_list, list):
        return []
    out: list[dict[str, str]] = []
    for item in raw_list:
        if not isinstance(item, dict):
            continue
        pinyin = str(item.get("pinyin") or "").strip()[:120]
        label = str(item.get("label") or "").strip().replace("@", "")[:24]
        if pinyin and label:
            out.append({"pinyin": pinyin, "label": label})
        if len(out) >= 20:
            break
    return out


def _mascot_media_status(cfg: dict[str, Any] | None = None) -> dict[str, Any]:
    global _media_version
    c = cfg if cfg is not None else _config
    m = c.get("mascot") or {}
    preset = str(m.get("preset") or "orb").strip()
    if preset not in MASCOT_PRESETS:
        preset = "orb"
    has_custom_idle = (MASCOT_DIR / "idle.jpg").exists()
    has_night_idle = (MASCOT_DIR / "idle_night.jpg").exists()
    if preset == "custom" and not has_custom_idle:
        preset = "orb"
    videos = {slot: (MASCOT_DIR / f"{slot}.mp4").exists() for slot in MASCOT_VIDEO_SLOTS}
    return {
        "preset": preset,
        "name": str(m.get("name") or "Muse").strip() or "Muse",
        "has_custom_idle": has_custom_idle,
        "has_night_idle": has_night_idle,
        "videos": videos,
        "idle_url": f"/media/mascot/idle?v={_media_version}",
        "idle_night_url": f"/media/mascot/idle_night?v={_media_version}" if has_night_idle else f"/media/mascot/idle?v={_media_version}",
        "media_version": _media_version,
    }


def _resolve_idle_mascot_file(preset: str) -> Path:
    if preset == "custom":
        p = MASCOT_DIR / "idle.jpg"
        if p.exists():
            return p
    if preset == "bot":
        p = DEFAULT_MASCOT_DIR / "bot.jpg"
        if p.exists():
            return p
    return DEFAULT_MASCOT_DIR / "orb.jpg"


def _load_config() -> dict[str, Any]:
    if CONFIG_FILE.exists():
        try:
            data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
            if not isinstance(data, dict):
                raise ValueError("config root must be a JSON object")
            merged = _deep_merge(DEFAULT_CONFIG, data)
            merged["layouts"] = _sanitize_layouts(merged.get("layouts"))
            active_id, _ = _resolve_active_layout(merged)
            merged.setdefault("display", {})["active_layout_id"] = active_id
            merged["network"] = _sanitize_network_cfg(merged.get("network"))
            merged["homelab"] = {"services": _sanitize_homelab_services((merged.get("homelab") or {}).get("services"))}
            v = merged.setdefault("voice", {})
            raw_tid = str(v.get("thread_id") or "").strip()
            try:
                v["thread_id"] = str(uuid.UUID(raw_tid)) if raw_tid else str(uuid.uuid4())
            except Exception:
                log.warning("Invalid voice.thread_id in config.json; generating fresh UUID")
                v["thread_id"] = str(uuid.uuid4())
            if v.get("provider") not in ("muse", "none"):
                v["provider"] = "none"
            v["kws_zh_extra"] = _sanitize_extra_kws(v.get("kws_zh_extra"))
            v["kws_en_extra"] = _sanitize_extra_kws(v.get("kws_en_extra"))
            m = merged.setdefault("mascot", {})
            m["name"] = str(m.get("name") or "Muse").strip()[:16] or "Muse"
            m["reminder"] = str(m.get("reminder") or "")[:120]
            if m.get("preset") not in MASCOT_PRESETS:
                m["preset"] = "custom" if (MASCOT_DIR / "idle.jpg").exists() else "orb"
            return merged
        except Exception as exc:
            broken_path = CONFIG_FILE.with_name(f"config.broken-{int(time.time())}.json")
            try:
                CONFIG_FILE.rename(broken_path)
                log.error("Failed to parse config.json (%s); preserved broken copy at %s and using defaults without overwriting", exc, broken_path)
            except Exception as ren_exc:
                log.error("Failed to parse config.json (%s) and failed to rename (%s); using defaults without overwriting", exc, ren_exc)
            fresh = _deep_merge(DEFAULT_CONFIG, {})
            fresh["layouts"] = _sanitize_layouts(DEFAULT_CUSTOM_LAYOUTS)
            fresh["voice"]["thread_id"] = str(uuid.uuid4())
            fresh["mascot"]["preset"] = "custom" if (MASCOT_DIR / "idle.jpg").exists() else "orb"
            return fresh
    fresh = _deep_merge(DEFAULT_CONFIG, {})
    fresh["layouts"] = _sanitize_layouts(DEFAULT_CUSTOM_LAYOUTS)
    fresh["voice"]["thread_id"] = str(uuid.uuid4())
    fresh["mascot"]["preset"] = "custom" if (MASCOT_DIR / "idle.jpg").exists() else "orb"
    _save_config(fresh)
    return fresh


def _save_config(cfg: dict[str, Any]) -> None:
    if CONFIG_FILE.exists():
        try:
            shutil.copy2(CONFIG_FILE, CONFIG_FILE.with_suffix(".json.bak"))
        except Exception as exc:
            log.warning("Failed to backup config.json: %s", exc)
    tmp = CONFIG_FILE.with_suffix(".tmp")
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(json.dumps(cfg, ensure_ascii=False, indent=2))
        fh.flush()
        os.fsync(fh.fileno())
    tmp.replace(CONFIG_FILE)


def _load_history() -> list[dict[str, Any]]:
    if HISTORY_FILE.exists():
        try:
            data = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
            if isinstance(data, list):
                return data[-25:]
        except Exception:
            pass
    return []


def _save_history(items: list[dict[str, Any]]) -> None:
    try:
        tmp = HISTORY_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(items[-25:], ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(HISTORY_FILE)
    except Exception:
        pass


_cfg_lock = threading.Lock()
_config = _load_config()

_hist_lock = threading.Lock()
_history = _load_history()

app = FastAPI(title="XiaoAI LX04 Muse Panel", version="0.2.0")
collector = MetricsCollector(
    city=str(_config["weather"]["city"]),
    lat=float(_config["weather"]["lat"]),
    lon=float(_config["weather"]["lon"]),
    homelab_services=(_config.get("homelab") or {}).get("services"),
    network_cfg=_config.get("network"),
    voice_provider=str((_config.get("voice") or {}).get("provider", "none")),
)

_state_lock = threading.Lock()
_state: dict[str, Any] = {
    "muse_state": "idle",  # idle | listening | thinking | speaking | done
    "prompt": "",
    "reply": "",
    "session_id": str(_config["voice"].get("thread_id") or uuid.uuid4()),
    "state_updated_at": int(time.time()),
    "auto_return_at": 0.0,
    "busy": False,
    "audio_source": "",
    "audio_seq": int(time.time()),
    "audio_url": "",
    "audio_notify_end": False,
    "stop_seq": 0,
    "cmd_seq": int(time.time()),
    "cmd_action": "",
    "lx04_last_seen": 0.0,
    "thinking_chime_file": "",
}

VOICE_BRIDGE_HOST = "127.0.0.1"
VOICE_BRIDGE_PORT = 18089
VOICE_BRIDGE_HTTP = "http://127.0.0.1:18091"
MSG_JSON = 0x10

BRIEFING_SLOTS = ("morning", "evening", "custom")
_briefing_lock = threading.Lock()


def _load_briefings() -> dict[str, Any]:
    if not BRIEFINGS_FILE.exists():
        return {}
    try:
        data = json.loads(BRIEFINGS_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception as exc:
        log.warning("Failed to load briefings.json: %s", exc)
        return {}


def _save_briefings(data: dict[str, Any]) -> None:
    BRIEFINGS_DIR.mkdir(parents=True, exist_ok=True)
    tmp = BRIEFINGS_FILE.with_suffix(".tmp")
    bak = BRIEFINGS_FILE.with_suffix(".json.bak")
    if BRIEFINGS_FILE.exists():
        try:
            shutil.copy2(BRIEFINGS_FILE, bak)
        except Exception:
            pass
    raw = json.dumps(data, ensure_ascii=False, indent=2)
    with tmp.open("w", encoding="utf-8") as fh:
        fh.write(raw)
        fh.flush()
        os.fsync(fh.fileno())
    tmp.replace(BRIEFINGS_FILE)


def _call_bridge_http(path: str, payload: dict[str, Any], timeout: float = 60.0) -> dict[str, Any] | None:
    try:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        headers = {"Content-Type": "application/json"}
        tok = _load_gadget_token()
        if tok:
            headers["X-LX04-Gadget-Token"] = tok
        req = urllib.request.Request(
            f"{VOICE_BRIDGE_HTTP}{path}",
            data=body,
            headers=headers,
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        log.warning("Bridge HTTP %s failed: %s", path, type(exc).__name__)
        return None


def _write_mp3_atomic(path: Path, raw: bytes) -> bool:
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        with tmp.open("wb") as fh:
            fh.write(raw)
            fh.flush()
            os.fsync(fh.fileno())
        tmp.replace(path)
        return True
    except Exception as exc:
        log.warning("Failed to save MP3 %s: %s", path.name, exc)
        return False


def _cache_briefing_audio_worker(
    slot: str,
    text: str,
    message_id: str,
    sid: str,
    expected_saved_at: int = 0,
) -> None:
    if slot not in BRIEFING_SLOTS or not text.strip():
        return
    with _cfg_lock:
        vcfg = dict(_config["voice"])
    BRIEFINGS_DIR.mkdir(parents=True, exist_ok=True)
    out_path = BRIEFINGS_DIR / f"{slot}.mp3"
    tag = expected_saved_at or int(time.time() * 1000)
    tmp_path = BRIEFINGS_DIR / f"{slot}.{tag}.tmp"
    audio_source = ""

    def _still_current() -> bool:
        if expected_saved_at <= 0:
            return True
        with _briefing_lock:
            cur = _load_briefings().get(slot)
            return isinstance(cur, dict) and int(cur.get("saved_at") or 0) == expected_saved_at

    def _write_tmp(raw: bytes) -> bool:
        try:
            with tmp_path.open("wb") as fh:
                fh.write(raw)
                fh.flush()
                os.fsync(fh.fileno())
            return True
        except Exception as exc:
            log.warning("Failed to write temp briefing MP3 %s: %s", tmp_path.name, exc)
            tmp_path.unlink(missing_ok=True)
            return False

    try:
        # 1. Try direct Muse original voice via message_id
        if message_id and vcfg.get("provider", "none") == "muse":
            res = _call_bridge_http(
                "/internal/tts_message",
                {"message_id": message_id, "tts_timeout_s": 150.0},
                timeout=165.0,
            )
            if res and res.get("ok") and res.get("audio_b64"):
                try:
                    raw = base64.b64decode(res["audio_b64"])
                    if raw and _write_tmp(raw):
                        audio_source = "muse_tts"
                except Exception:
                    pass

        if not _still_current():
            log.info("Discarding stale briefing audio cache: slot=%s saved_at=%s", slot, expected_saved_at)
            return

        # 2. Fallback: ask Muse voice-modality side chat to read briefing aloud in its own voice
        if not audio_source and vcfg.get("provider", "none") == "muse":
            prompt = f"请直接用自然口语把下面这篇简报念给我听，不要额外寒暄或补充：\n{text[:2400]}"
            res = _call_bridge_http(
                "/internal/ask_voice",
                {
                    "text": prompt,
                    "session_id": sid,
                    "output_modality": "voice",
                    "device": "mcu-wearable",
                    "want_audio": True,
                    "wait_s": 90.0,
                    "tts_timeout_s": 150.0,
                },
                timeout=210.0,
            )
            if res and res.get("ok") and res.get("audio_b64"):
                try:
                    raw = base64.b64decode(res["audio_b64"])
                    if raw and _write_tmp(raw):
                        audio_source = "muse_tts"
                except Exception:
                    pass

        if not _still_current():
            log.info("Discarding stale briefing audio cache: slot=%s saved_at=%s", slot, expected_saved_at)
            return

        # 3. Final fallback: local edge-tts
        if not audio_source:
            tts_text = _strip_for_tts(text, 1200)
            if tts_text and _synthesize_mp3(
                tts_text,
                str(vcfg.get("tts_voice", "zh-CN-XiaoxiaoNeural")),
                str(vcfg.get("tts_rate", "+6%")),
                tmp_path,
            ):
                audio_source = "edge_tts"

        if audio_source and tmp_path.exists():
            with _briefing_lock:
                data = _load_briefings()
                cur = data.get(slot)
                if expected_saved_at > 0 and (not isinstance(cur, dict) or int(cur.get("saved_at") or 0) != expected_saved_at):
                    log.info("Discarding stale briefing audio commit: slot=%s saved_at=%s", slot, expected_saved_at)
                    return
                tmp_path.replace(out_path)
                if isinstance(cur, dict):
                    cur["audio_source"] = audio_source
                    cur["audio_ready"] = True
                    cur["audio_updated_at"] = int(time.time())
                    _save_briefings(data)
            log.info("Briefing audio cached: slot=%s source=%s", slot, audio_source)
    finally:
        tmp_path.unlink(missing_ok=True)


def _save_briefing_entry(
    slot: str,
    title: str,
    text: str,
    message_id: str = "",
    speak: bool = False,
) -> dict[str, Any]:
    s = slot if slot in BRIEFING_SLOTS else "morning"
    clean_title = (title or ("今早晨报" if s == "morning" else ("今晚晚报" if s == "evening" else "简报"))).strip()[:80]
    clean_text = (text or "").strip()[:4000]
    if not clean_text:
        return {"ok": False, "error": "empty_text"}
    now_ts = int(time.time())
    entry = {
        "slot": s,
        "title": clean_title,
        "text": clean_text,
        "message_id": str(message_id or "").strip()[:128],
        "saved_at": now_ts,
        "saved_at_str": dt.datetime.now().strftime("%m-%d %H:%M"),
        "audio_ready": False,
        "audio_source": "",
    }
    with _briefing_lock:
        data = _load_briefings()
        # Ensure stale audio from a previous briefing can never play for this new entry
        (BRIEFINGS_DIR / f"{s}.mp3").unlink(missing_ok=True)
        data[s] = entry
        _save_briefings(data)
    with _cfg_lock:
        sid = str(_config["voice"].get("thread_id") or _state["session_id"]).strip()
    threading.Thread(
        target=_cache_briefing_audio_worker,
        args=(s, clean_text, entry["message_id"], sid, now_ts),
        daemon=True,
        name=f"briefing-tts-{s}",
    ).start()
    if speak:
        return _play_briefing_slot(s)
    return {"ok": True, "saved": True, "slot": s, "title": clean_title, "saved_at": now_ts}


def _play_briefing_slot(slot: str = "latest", from_gadget: bool = False) -> dict[str, Any]:
    with _briefing_lock:
        data = _load_briefings()
    if not data:
        return {"ok": False, "error": "no_briefing_saved"}
    chosen = ""
    if slot in BRIEFING_SLOTS and slot in data:
        chosen = slot
    else:
        latest_item = max(data.items(), key=lambda kv: int((kv[1] or {}).get("saved_at") or 0))
        chosen = latest_item[0]
    entry = data.get(chosen) or {}
    text = str(entry.get("text") or "").strip()
    title = str(entry.get("title") or "简报").strip()
    if not text:
        return {"ok": False, "error": "briefing_empty"}

    # Anti-interrupt guard: if Muse already spoke a substantial reply during a live
    # VoiceCall and then called lx04.briefing(play) belatedly, do NOT cut it off and replay.
    if from_gadget:
        with _state_lock:
            is_realtime_speaking = (
                _state.get("muse_state") == "speaking"
                and _state.get("audio_source") == "realtime"
            )
            spoken_chars = len(str(_voice_call_ctx.get("reply_buf") or "").strip())
            started_at = float(_voice_call_ctx.get("speaking_started_at") or 0.0)
            spoken_sec = (time.monotonic() - started_at) if started_at > 0.0 else 0.0
        if is_realtime_speaking and (spoken_chars >= 80 or spoken_sec >= 6.0):
            log.info(
                "Skipping duplicate gadget briefing play: slot=%s spoken_chars=%d spoken_sec=%.1f",
                chosen,
                spoken_chars,
                spoken_sec,
            )
            return {
                "ok": True,
                "played_on_speaker": False,
                "skipped_duplicate": True,
                "slot": chosen,
                "reason": "realtime_voice_already_speaking",
                "note": "Live voice call is already reading aloud; did not interrupt.",
            }

    # Stop any live VoiceCall so it doesn't overlap cached playback
    _send_vb_cmd("stop_call")

    mp3_path = BRIEFINGS_DIR / f"{chosen}.mp3"
    audio_source = str(entry.get("audio_source") or "")
    if not mp3_path.exists():
        # Synthesize immediately via edge-tts so on-demand playback never fails silently
        with _cfg_lock:
            vcfg = dict(_config["voice"])
        tts_text = _strip_for_tts(text, 1200)
        if tts_text and _synthesize_mp3(
            tts_text,
            str(vcfg.get("tts_voice", "zh-CN-XiaoxiaoNeural")),
            str(vcfg.get("tts_rate", "+6%")),
            mp3_path,
        ):
            audio_source = "edge_tts"

    has_audio = mp3_path.exists()
    ts = int(time.time())
    with _state_lock:
        _state["busy"] = False
        _state["prompt"] = title
        _state["reply"] = text
        _state["state_updated_at"] = ts
        if has_audio:
            _state["muse_state"] = "speaking"
            _state["audio_source"] = audio_source or "edge_tts"
            _state["audio_url"] = f"/api/briefing/audio/{chosen}?v={ts}"
            _state["audio_notify_end"] = True
            _state["audio_seq"] += 1
            _state["auto_return_at"] = time.time() + 360
        else:
            _state["muse_state"] = "done"
            _state["audio_source"] = ""
            _state["auto_return_at"] = time.time() + 60
    _record_history("briefing", title, text, 0.0, True)
    return {
        "ok": True,
        "played_on_speaker": True,
        "slot": chosen,
        "title": title,
        "audio_source": audio_source or ("none" if not has_audio else "edge_tts"),
        "note": "The LX04 speaker is already displaying and reading this briefing aloud; keep your reply minimal or silent.",
    }


def _adb_base_cmd() -> list[str]:
    serial = os.environ.get("LX04_ADB_SERIAL", "").strip()
    if serial and re.fullmatch(r"[A-Za-z0-9.:_-]{1,64}", serial):
        return ["adb", "-s", serial]
    return ["adb"]


def _lx04_volume(op: str, value: str = "") -> dict[str, Any]:
    base = _adb_base_cmd()
    try:
        res = subprocess.run(
            base + ["shell", "media", "volume", "--stream", "3", "--get"],
            capture_output=True,
            text=True,
            timeout=4,
        )
    except Exception:
        return {"ok": False, "error": "adb_unavailable"}
    out = (res.stdout or "") + "\n" + (res.stderr or "")
    m = re.search(r"volume is (\d+) in range \[(\d+)\.\.(\d+)\]", out)
    if res.returncode != 0 or not m:
        return {"ok": False, "error": "adb_unavailable"}
    cur, lo, hi = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if hi <= lo:
        hi = 20
    if op == "get":
        return {"ok": True, "volume": cur, "min": lo, "max": hi, "pct": round(cur * 100 / max(1, hi))}
    val_s = str(value or "").strip()
    if op in ("up", "down"):
        step = 2
        if val_s:
            ms = re.search(r"\d+", val_s)
            if ms:
                step = max(1, min(5, int(ms.group(0))))
        target = min(hi, cur + step) if op == "up" else max(lo, cur - step)
    elif op == "set":
        ms = re.search(r"\d+", val_s)
        if not ms:
            return {"ok": False, "error": "invalid_volume_value"}
        num = int(ms.group(0))
        if "%" in val_s or num > hi:
            pct = max(0, min(100, num))
            target = round(lo + (hi - lo) * pct / 100)
        else:
            target = max(lo, min(hi, num))
    else:
        return {"ok": False, "error": "invalid_volume_op"}
    try:
        res2 = subprocess.run(
            base + ["shell", "media", "volume", "--stream", "3", "--set", str(target)],
            capture_output=True,
            text=True,
            timeout=4,
        )
    except Exception:
        return {"ok": False, "error": "adb_unavailable"}
    if res2.returncode != 0:
        return {"ok": False, "error": "adb_unavailable"}
    return {
        "ok": True,
        "volume": target,
        "min": lo,
        "max": hi,
        "pct": round(target * 100 / max(1, hi)),
        "note": "Volume updated on LX04; give only one brief confirmation sentence.",
    }


def _execute_panel_action(action: str, value: str = "") -> tuple[dict[str, Any], int]:
    act = str(action or "").strip().lower()
    val = str(value or "").strip()
    brief_note = "Action completed on LX04; reply with at most one brief confirmation sentence."

    if act == "play_briefing_morning":
        res = _play_briefing_slot("morning")
        return res, (200 if res.get("ok") else 404)
    if act == "play_briefing_evening":
        res = _play_briefing_slot("evening")
        return res, (200 if res.get("ok") else 404)
    if act in ("mode_desk", "mode_living", "mode_custom"):
        mode = act.split("_", 1)[1]
        with _cfg_lock:
            _config.setdefault("display", {})["mode"] = mode
            _save_config(_config)
        return {"ok": True, "action": act, "mode": mode, "note": brief_note}, 200
    if act == "next_preset":
        with _cfg_lock:
            layouts = _sanitize_layouts(_config.get("layouts"))
            _config["layouts"] = layouts
            cur_id = str((_config.get("display") or {}).get("active_layout_id") or "")
            ids = [l["id"] for l in layouts]
            nxt = ids[(ids.index(cur_id) + 1) % len(ids)] if cur_id in ids else ids[0]
            _config["display"]["mode"] = "custom"
            _config["display"]["active_layout_id"] = nxt
            _save_config(_config)
        return {"ok": True, "action": act, "active_layout_id": nxt, "note": brief_note}, 200
    if act in ("theme_dark", "theme_light", "theme_auto"):
        tmode = act.split("_", 1)[1]
        with _cfg_lock:
            _config.setdefault("theme", {})["mode"] = tmode
            _save_config(_config)
        return {"ok": True, "action": act, "theme": tmode, "note": brief_note}, 200
    if act == "aura_mood":
        if val not in ALLOWED_AURA_MOODS:
            return {"ok": False, "error": "invalid aura_mood"}, 400
        with _cfg_lock:
            _config.setdefault("display", {})["aura_mood"] = val
            _save_config(_config)
        return {"ok": True, "action": act, "aura_mood": val, "note": brief_note}, 200
    if act == "aura_surf":
        if val not in ALLOWED_AURA_SURFS:
            return {"ok": False, "error": "invalid aura_surf"}, 400
        with _cfg_lock:
            _config.setdefault("display", {})["aura_surf"] = val
            _save_config(_config)
        return {"ok": True, "action": act, "aura_surf": val, "note": brief_note}, 200
    if act == "aura_font":
        if val not in ALLOWED_AURA_FONTS:
            return {"ok": False, "error": "invalid aura_font"}, 400
        with _cfg_lock:
            _config.setdefault("display", {})["aura_font"] = val
            _save_config(_config)
        return {"ok": True, "action": act, "aura_font": val, "note": brief_note}, 200
    if act in ("volume_up", "volume_down", "volume_set", "volume_get"):
        op = act.split("_", 1)[1]
        vres = _lx04_volume(op, val)
        vres["action"] = act
        if vres.get("ok"):
            return vres, 200
        code = 400 if vres.get("error") == "invalid_volume_value" else 503
        return vres, code
    if act == "stop_audio":
        _send_vb_cmd("stop_call")
        with _state_lock:
            _state["stop_seq"] += 1
            _state["busy"] = False
            _state["muse_state"] = "idle"
            _state["auto_return_at"] = 0.0
        return {"ok": True, "action": act, "note": brief_note}, 200
    if act == "reload":
        with _state_lock:
            _state["cmd_action"] = "reload"
            _state["cmd_seq"] += 1
        return {"ok": True, "action": act, "note": brief_note}, 200
    if act == "set_reminder":
        with _cfg_lock:
            _config.setdefault("mascot", {})["reminder"] = val[:120]
            _save_config(_config)
        return {"ok": True, "action": act, "reminder": val[:120], "note": brief_note}, 200
    if act == "status":
        snap = collector.snapshot()
        with _cfg_lock:
            mode = (_config.get("display") or {}).get("mode", "desk")
            theme = (_config.get("theme") or {}).get("mode", "auto")
            aura = _resolve_aura_cfg(_config)
        return {
            "ok": True,
            "mode": mode,
            "theme": theme,
            "aura": aura,
            "weather": snap["weather"],
            "network": {"online": snap["network"]["online"], "latency_ms": snap["network"]["latency_ms"]},
            "homelab": {"cpu_pct": snap["homelab"]["cpu_pct"], "mem_pct": snap["homelab"]["mem_pct"], "services": snap["homelab"]["services"]},
        }, 200
    return {"ok": False, "error": "invalid action"}, 400


def _try_quick_action(text: str) -> dict[str, Any] | None:
    q = (text or "").strip().lower()
    if not q or len(q) > 28:
        return None
    with _cfg_lock:
        vcfg = _config.get("voice") or {}
        if not bool(vcfg.get("quick_actions_enabled", True)):
            return None
        custom_rules = _sanitize_quick_actions(vcfg.get("quick_actions_custom"))

    # 1. User-defined custom rules (longest phrase wins)
    for rule in sorted(custom_rules, key=lambda r: len(r["phrase"]), reverse=True):
        if rule["phrase"].lower() in q:
            res, _ = _execute_panel_action(rule["action"], rule.get("value", ""))
            return {"quick_action": rule["action"], "matched_phrase": rule["phrase"], **res}

    if any(w in q for w in ("什么", "为什么", "怎么", "吗", "多少", "谁", "哪", "?", "？")):
        return None
    # 2. Morning/evening briefing playback
    if any(k in q for k in ("晨报", "早报")):
        if any(v in q for v in ("念", "读", "播", "听", "看", "打开", "放", "今早", "今日", "今天")):
            res, _ = _execute_panel_action("play_briefing_morning")
            return {"quick_action": "play_briefing_morning", **res}
    if "晚报" in q:
        if any(v in q for v in ("念", "读", "播", "听", "看", "打开", "放", "今晚", "今日", "今天")):
            res, _ = _execute_panel_action("play_briefing_evening")
            return {"quick_action": "play_briefing_evening", **res}
    # 3. Hardware volume control
    mv = re.search(r"(?:音量(?:调到|调至|设为|设置为|改成)|把音量(?:调到|调至|设为))[^\d]{0,4}(\d{1,3}\s*%?)", q)
    if mv:
        val = mv.group(1).replace(" ", "")
        res, _ = _execute_panel_action("volume_set", val)
        return {"quick_action": "volume_set", **res}
    if any(k in q for k in ("调大音量", "音量调大", "声音大一点", "音量大一点", "大声一点", "大声点")):
        res, _ = _execute_panel_action("volume_up")
        return {"quick_action": "volume_up", **res}
    if any(k in q for k in ("调小音量", "调低音量", "音量调小", "音量调低", "声音小一点", "音量小一点", "小声一点", "小声点")):
        res, _ = _execute_panel_action("volume_down")
        return {"quick_action": "volume_down", **res}
    # 4. Display modes
    mode_target = None
    if "客厅模式" in q or q in ("切客厅", "切换客厅"):
        mode_target = "living"
    elif "桌搭模式" in q or q in ("切桌搭", "切换桌搭"):
        mode_target = "desk"
    elif "自定义模式" in q or "自定义布局" in q:
        mode_target = "custom"
    if mode_target:
        res, _ = _execute_panel_action(f"mode_{mode_target}")
        return {"quick_action": f"mode_{mode_target}", **res}
    # 5. Theme switching
    theme_target = None
    if any(k in q for k in ("深色模式", "夜间模式", "暗黑模式", "暗色模式")):
        theme_target = "dark"
    elif any(k in q for k in ("浅色模式", "白天模式", "日间模式", "亮色模式")):
        theme_target = "light"
    elif "自动主题" in q or "自动模式" in q:
        theme_target = "auto"
    if theme_target:
        res, _ = _execute_panel_action(f"theme_{theme_target}")
        return {"quick_action": f"theme_{theme_target}", **res}
    # 6. Aura moods & surfaces
    for kw, mood in (("极光深海", "aurora"), ("暖晨瓷白", "porcelain"), ("午夜星云", "nebula"), ("暖琥暮霭", "dusk")):
        if kw in q:
            res, _ = _execute_panel_action("aura_mood", mood)
            return {"quick_action": "aura_mood", **res}
    for kw, surf in (("纯无界", "pure"), ("极淡雾面", "veil")):
        if kw in q:
            res, _ = _execute_panel_action("aura_surf", surf)
            return {"quick_action": "aura_surf", **res}
    # 7. Stop / refresh
    if any(k in q for k in ("停止播报", "别念了", "暂停播报", "闭嘴", "静音")):
        res, _ = _execute_panel_action("stop_audio")
        return {"quick_action": "stop_audio", **res}
    if any(k in q for k in ("刷新屏幕", "刷新面板", "重载面板")):
        res, _ = _execute_panel_action("reload")
        return {"quick_action": "reload", **res}
    return None

_vb_lock = threading.Lock()
_vb_state: dict[str, Any] = {
    "connected": False,
    "state": "disconnected",
    "raw_rms": 0.0,
    "boosted_rms": 0.0,
    "meta_peak_score": 0.0,
    "wake_enabled": True,
    "sensitivity": "default",
    "wakes": 0,
    "last_keyword": "",
    "last_keyword_at": 0.0,
    "last_seen": 0.0,
}
_vb_loop: asyncio.AbstractEventLoop | None = None
_vb_writer: asyncio.StreamWriter | None = None

_voice_call_ctx: dict[str, Any] = {
    "t0": 0.0,
    "source": "wakeword",
    "reply_buf": "",
    "last_saved_reply": "",
    "speaking_started_at": 0.0,
}


def _send_vb_cmd(cmd: str, extra: dict[str, Any] | None = None) -> bool:
    with _vb_lock:
        loop = _vb_loop
        writer = _vb_writer
    if loop is None or writer is None or writer.is_closing():
        return False
    body: dict[str, Any] = {"cmd": cmd}
    if extra:
        body.update(extra)
    payload = json.dumps(body, ensure_ascii=False).encode("utf-8")
    frame = struct.pack(">BI", MSG_JSON, len(payload)) + payload

    def _write() -> None:
        try:
            if not writer.is_closing():
                writer.write(frame)
        except Exception:
            pass

    try:
        loop.call_soon_threadsafe(_write)
        return True
    except Exception:
        return False


def _on_kws_wake(keyword: str) -> None:
    with _vb_lock:
        _vb_state["last_keyword"] = keyword
        _vb_state["last_keyword_at"] = time.time()
    kws_engine.set_paused(True)
    ok = _send_vb_cmd("trigger_call", {"source": "kws", "keyword": keyword})
    if not ok:
        kws_engine.set_paused(False)


kws_engine = DualKwsEngine(
    on_wake=_on_kws_wake,
    sensitivity=str(_config["voice"].get("wake_sensitivity", "default")),
    data_dir=DATA_DIR,
    extra_zh=_config["voice"].get("kws_zh_extra"),
    extra_en=_config["voice"].get("kws_en_extra"),
    use_default_zh=bool(_config["voice"].get("kws_use_default_zh", True)),
)


def _parse_hhmm(s: str, fallback: int) -> int:
    try:
        h, m = str(s).strip().split(":")
        return max(0, min(1439, int(h) * 60 + int(m)))
    except Exception:
        return fallback


def _effective_theme(cfg: dict[str, Any], now: dt.datetime) -> str:
    mode = cfg["theme"].get("mode", "auto")
    if mode == "light":
        return "light"
    if mode == "dark":
        return "dark"
    day_s = _parse_hhmm(cfg["theme"].get("day_start", "07:00"), 7 * 60)
    night_s = _parse_hhmm(cfg["theme"].get("night_start", "21:30"), 21 * 60 + 30)
    mins = now.hour * 60 + now.minute
    if day_s < night_s:
        return "light" if (day_s <= mins < night_s) else "dark"
    return "dark" if (night_s <= mins < day_s) else "light"


def _strip_for_tts(text: str, max_chars: int) -> str:
    s = re.sub(r"```.*?```", " ", text, flags=re.S)
    s = re.sub(r"`([^`]+)`", r"\1", s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"\1", s)
    s = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", s)
    s = re.sub(r"https?://\S+", " ", s)
    s = re.sub(r"[#>*_~|]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if len(s) > max_chars:
        cut = s[:max_chars]
        idx = max(cut.rfind("。"), cut.rfind("！"), cut.rfind("？"), cut.rfind("，"))
        s = (cut[:idx + 1] if idx > max_chars // 2 else cut) + "。"
    return s


def _prune_tts_cache() -> None:
    files = sorted(
        [p for p in TTS_CACHE_DIR.glob("reply_*.mp3")],
        key=lambda p: p.stat().st_mtime,
    )
    for old in files[:-30]:
        try:
            old.unlink()
        except Exception:
            pass


def _synthesize_mp3(text: str, voice: str, rate: str, out_path: Path) -> bool:
    tmp = out_path.with_suffix(".tmp")
    try:
        async def _run() -> None:
            comm = edge_tts.Communicate(text=text, voice=voice, rate=rate, volume="+35%")
            await asyncio.wait_for(comm.save(str(tmp)), timeout=20.0)
        asyncio.run(_run())
        if tmp.exists() and tmp.stat().st_size > 200:
            tmp.replace(out_path)
            return True
        tmp.unlink(missing_ok=True)
        return False
    except Exception as exc:
        log.warning("TTS synthesis failed: %s", exc)
        tmp.unlink(missing_ok=True)
        return False


def _ensure_thinking_chime() -> str:
    with _chime_lock:
        with _cfg_lock:
            phrase = str(_config["voice"].get("thinking_phrase") or "嗯，让我想一下").strip()
            voice = str(_config["voice"].get("tts_voice") or "zh-CN-XiaoxiaoNeural")
            rate = str(_config["voice"].get("tts_rate") or "+6%")
        key = hashlib.sha1(f"{voice}|{rate}|{phrase}".encode("utf-8")).hexdigest()[:10]
        fname = f"chime_{key}.mp3"
        out_path = TTS_CACHE_DIR / fname
        if not out_path.exists() or out_path.stat().st_size < 200:
            if not _synthesize_mp3(phrase, voice, rate, out_path):
                return ""
        with _state_lock:
            _state["thinking_chime_file"] = fname
        return fname


def _match_and_strip_trigger(raw_text: str, triggers: list[str]) -> tuple[bool, str]:
    txt = raw_text.strip()
    if not txt:
        return False, ""
    lower = txt.lower()
    # Sort longest first so multi-char triggers beat short aliases
    for trig in sorted([t.strip() for t in triggers if t.strip()], key=len, reverse=True):
        tl = trig.lower()
        pos = lower.find(tl)
        if pos != -1 and pos <= 6:
            cleaned = txt[pos + len(trig):].lstrip(" ，,。？！?!：:、")
            return True, cleaned.strip() or txt
    return False, ""


def _record_history(source: str, prompt: str, reply: str, elapsed_s: float, ok: bool) -> None:
    entry = {
        "time": dt.datetime.now().strftime("%H:%M:%S"),
        "date": dt.datetime.now().strftime("%Y-%m-%d"),
        "source": source,
        "prompt": prompt,
        "reply": reply,
        "elapsed_s": round(elapsed_s, 2),
        "ok": ok,
    }
    with _hist_lock:
        _history.append(entry)
        if len(_history) > 25:
            del _history[:-25]
        _save_history(_history)


def _interrupt_lx04_if_adb() -> None:
    try:
        subprocess.run(
            ["adb", "shell", "am start -a com.xiaomi.micolauncher.STOP_PLAY_URL >/dev/null 2>&1; input keyevent 127 >/dev/null 2>&1"],
            capture_output=True,
            timeout=3,
        )
    except Exception:
        pass


def _show_panel_if_adb() -> bool:
    try:
        res = subprocess.run(
            ["adb", "shell", "am start -n com.lx04.homelabpanel/.MainActivity"],
            capture_output=True,
            text=True,
            timeout=4,
        )
        return res.returncode == 0
    except Exception:
        return False


def _ask_muse_worker(text: str, source: str, session_id: str) -> None:
    t0 = time.monotonic()
    with _cfg_lock:
        vcfg = dict(_config["voice"])
        mascot_name = str((_config.get("mascot") or {}).get("name") or "Muse").strip() or "Muse"
    if vcfg.get("provider", "none") == "none":
        msg = f"{mascot_name} 语音助手未启用，当前为纯信息面板模式。"
        with _state_lock:
            _state["reply"] = msg
            _state["muse_state"] = "idle"
            _state["state_updated_at"] = int(time.time())
            _state["auto_return_at"] = 0.0
            _state["busy"] = False
        _record_history(source, text, msg, 0.0, False)
        return
    try:
        safe_sid = str(uuid.UUID(str(session_id)))
    except Exception:
        safe_sid = str(uuid.uuid4())
    try:
        tts_enabled = bool(vcfg.get("tts_enabled", True))
        reply = ""
        audio_url = ""
        audio_source = ""
        used_bridge = False

        # Prefer Muse native original voice via internal voice-bridge HTTP API
        bridge_res = _call_bridge_http(
            "/internal/ask_voice",
            {
                "text": text,
                "session_id": safe_sid,
                "output_modality": "voice" if tts_enabled else "text",
                "want_audio": tts_enabled,
                "wait_s": 55.0,
            },
            timeout=65.0,
        )
        if bridge_res and bridge_res.get("ok") and str(bridge_res.get("reply") or "").strip():
            used_bridge = True
            reply = str(bridge_res["reply"]).strip()
            if tts_enabled and bridge_res.get("audio_b64"):
                try:
                    raw_mp3 = base64.b64decode(bridge_res["audio_b64"])
                    fname = f"reply_{int(time.time() * 1000)}.mp3"
                    if raw_mp3 and _write_mp3_atomic(TTS_CACHE_DIR / fname, raw_mp3):
                        audio_url = f"/api/audio/{fname}"
                        audio_source = "muse_tts"
                        _prune_tts_cache()
                except Exception:
                    audio_url = ""

        # Fallback to CLI send-user-msg if internal bridge API wasn't available
        err_msg = ""
        if not used_bridge:
            muse_group = str(vcfg.get("muse_run_group") or os.environ.get("MUSE_RUN_GROUP") or "").strip()
            if muse_group and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", muse_group):
                cmd = [
                    "sg",
                    muse_group,
                    "-c",
                    f"/usr/local/bin/musegadget send-user-msg --session-id {shlex.quote(safe_sid)} --wait 60 -",
                ]
            else:
                cmd = [
                    "/usr/local/bin/musegadget",
                    "send-user-msg",
                    "--session-id",
                    safe_sid,
                    "--wait",
                    "60",
                    "-",
                ]
            res = subprocess.run(cmd, input=text, capture_output=True, text=True, timeout=68)
            if res.returncode == 0 and res.stdout.strip():
                reply = res.stdout.strip()
            else:
                err_msg = (res.stderr or res.stdout or "连接超时").strip()[:120]

        elapsed = time.monotonic() - t0
        if reply:
            if tts_enabled and not audio_url:
                tts_text = _strip_for_tts(reply, int(vcfg.get("max_tts_chars", 240)))
                fname = f"reply_{int(time.time() * 1000)}.mp3"
                out_path = TTS_CACHE_DIR / fname
                if tts_text and _synthesize_mp3(
                    tts_text,
                    str(vcfg.get("tts_voice", "zh-CN-XiaoxiaoNeural")),
                    str(vcfg.get("tts_rate", "+6%")),
                    out_path,
                ):
                    audio_url = f"/api/audio/{fname}"
                    audio_source = "edge_tts"
                    _prune_tts_cache()

            auto_sec = int(vcfg.get("auto_return_sec", 18))
            with _state_lock:
                _state["reply"] = reply
                _state["state_updated_at"] = int(time.time())
                _state["busy"] = False
                if audio_url:
                    _state["muse_state"] = "speaking"
                    _state["audio_source"] = audio_source or "edge_tts"
                    _state["audio_url"] = audio_url
                    _state["audio_notify_end"] = True
                    _state["audio_seq"] += 1
                    _state["auto_return_at"] = time.time() + 45
                else:
                    _state["muse_state"] = "done"
                    _state["auto_return_at"] = time.time() + auto_sec
            _record_history(source, text, reply, elapsed, True)
        else:
            err = err_msg or "连接超时"
            msg = f"抱歉，{mascot_name}暂时没联系上：{err}"
            with _state_lock:
                _state["reply"] = msg
                _state["muse_state"] = "idle"
                _state["state_updated_at"] = int(time.time())
                _state["auto_return_at"] = 0.0
                _state["busy"] = False
            _record_history(source, text, msg, elapsed, False)
    except Exception as exc:
        elapsed = time.monotonic() - t0
        msg = f"调用异常：{exc}"
        with _state_lock:
            _state["reply"] = msg
            _state["muse_state"] = "idle"
            _state["state_updated_at"] = int(time.time())
            _state["busy"] = False
        _record_history(source, text, msg, elapsed, False)


def _start_muse_turn(text: str, source: str) -> dict[str, Any]:
    with _cfg_lock:
        vcfg = dict(_config["voice"])
    with _state_lock:
        if _state["busy"]:
            return {"ok": False, "error": "busy"}
        _state["busy"] = True
        _state["muse_state"] = "thinking"
        _state["prompt"] = text
        _state["reply"] = ""
        _state["state_updated_at"] = int(time.time())
        _state["auto_return_at"] = 0.0
        sid = str(vcfg.get("thread_id") or _state["session_id"]).strip()
        try:
            sid = str(uuid.UUID(sid))
        except Exception:
            sid = _state["session_id"]
        if vcfg.get("thinking_tts_enabled", True) and _state["thinking_chime_file"]:
            _state["audio_url"] = f"/api/audio/{_state['thinking_chime_file']}"
            _state["audio_notify_end"] = False
            _state["audio_seq"] += 1

    threading.Thread(target=_ask_muse_worker, args=(text, source, sid), daemon=True).start()
    return {"ok": True, "state": "thinking", "query": text}


@app.on_event("startup")
def _startup() -> None:
    if not _OPTIONAL_API_TOKEN:
        log.warning(
            "SECURITY: LX04_API_TOKEN 未设置 — /admin、/api/* 与 /ws/voice 当前对局域网无鉴权，请勿将端口暴露到公网。"
        )
    else:
        log.warning(
            "SECURITY: /admin 与 /api/* 当前对局域网无鉴权（/ws/voice 已启用 LX04_API_TOKEN 保护），请仅在可信局域网访问。"
        )
    collector.start()
    if str((_config.get("voice") or {}).get("provider", "none")) != "none":
        kws_engine.start()
    threading.Thread(target=_ensure_thinking_chime, daemon=True, name="init-chime").start()


@app.on_event("shutdown")
def _shutdown() -> None:
    kws_engine.stop()
    collector.stop()


class ThemeReq(BaseModel):
    mode: str = "toggle"


class DisplayReq(BaseModel):
    mode: str | None = None
    active_layout_id: str | None = None
    aura_mood: str | None = None
    aura_surf: str | None = None
    aura_font: str | None = None


class StateReq(BaseModel):
    state: str | None = None
    prompt: str | None = None
    reply: str | None = None
    reminder: str | None = None
    ttl: int | None = None


class AskReq(BaseModel):
    text: str
    source: str = "panel"


class VoiceQueryReq(BaseModel):
    raw_text: str | None = None
    text: str | None = None
    source: str = "voice"


class ActionReq(BaseModel):
    action: str


class TtsPreviewReq(BaseModel):
    voice: str = "zh-CN-XiaoxiaoNeural"
    rate: str = "+6%"
    text: str | None = None


@app.get("/")
def index() -> FileResponse:
    return FileResponse(
        STATIC_DIR / "index.html",
        headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
    )


@app.get("/admin")
def admin_page() -> FileResponse:
    built = STATIC_DIR / "admin" / "index.html"
    if built.exists():
        return FileResponse(
            built,
            headers={"Cache-Control": "no-store, no-cache, must-revalidate"},
        )
    raise HTTPException(status_code=404, detail="Admin UI not built. Run npm run build in homelab-panel/admin-web.")


@app.get("/api/audio/{filename}")
def get_audio(filename: str) -> FileResponse:
    safe = Path(filename).name
    if not safe.endswith(".mp3") or safe != filename:
        raise HTTPException(status_code=400, detail="invalid filename")
    path = TTS_CACHE_DIR / safe
    if not path.exists():
        raise HTTPException(status_code=404, detail="not found")
    return FileResponse(path, media_type="audio/mpeg")


@app.get("/api/config")
def get_config() -> JSONResponse:
    with _cfg_lock:
        snapshot = _deep_merge(_config, {})
    return JSONResponse(snapshot)


@app.post("/api/config")
async def update_config(request: Request) -> JSONResponse:
    body = await request.json()
    if not isinstance(body, dict):
        return JSONResponse({"ok": False, "error": "invalid json"}, status_code=400)
    with _cfg_lock:
        old_w = dict(_config["weather"])
        old_v = dict(_config["voice"])
        merged = _deep_merge(_config, body)
        # Validate triggers as list of strings
        if isinstance(merged["voice"].get("triggers"), str):
            merged["voice"]["triggers"] = [
                x.strip() for x in re.split(r"[,，\n]+", merged["voice"]["triggers"]) if x.strip()
            ]
        # Validate voice.thread_id as UUID (persistent Muse side chat)
        raw_tid = str(merged["voice"].get("thread_id") or "").strip()
        if raw_tid:
            try:
                merged["voice"]["thread_id"] = str(uuid.UUID(raw_tid))
            except Exception:
                merged["voice"]["thread_id"] = str(uuid.uuid4())
        else:
            merged["voice"]["thread_id"] = str(old_v.get("thread_id") or uuid.uuid4())
        # Sanitize numeric / range fields in weather, theme, mascot, network, homelab, voice
        w_cfg = merged.setdefault("weather", {})
        w_cfg["city"] = str(w_cfg.get("city") or old_w.get("city") or "北京").strip()[:20] or "北京"
        w_cfg["lat"] = round(_safe_float(w_cfg.get("lat"), -90.0, 90.0, float(old_w.get("lat", 39.9042))), 4)
        w_cfg["lon"] = round(_safe_float(w_cfg.get("lon"), -180.0, 180.0, float(old_w.get("lon", 116.4074))), 4)
        t_cfg = merged.setdefault("theme", {})
        t_cfg["night_brightness"] = round(_safe_float(t_cfg.get("night_brightness"), 0.05, 1.0, 0.14), 2)
        m_cfg = merged.setdefault("mascot", {})
        m_cfg["name"] = str(m_cfg.get("name") or "Muse").strip()[:16] or "Muse"
        m_cfg["reminder"] = str(m_cfg.get("reminder") or "")[:120]
        if m_cfg.get("preset") not in MASCOT_PRESETS:
            m_cfg["preset"] = "orb"
        if m_cfg.get("preset") == "custom" and not (MASCOT_DIR / "idle.jpg").exists():
            m_cfg["preset"] = "orb"
        m_cfg["ambient_interval_sec"] = _clamp_int(m_cfg.get("ambient_interval_sec"), 15, 600, 60)
        merged["network"] = _sanitize_network_cfg(merged.get("network"))
        merged["homelab"] = {"services": _sanitize_homelab_services((merged.get("homelab") or {}).get("services"))}
        v_cfg = merged.setdefault("voice", {})
        if v_cfg.get("provider") not in ("muse", "none"):
            v_cfg["provider"] = "none"
        v_cfg["kws_zh_extra"] = _sanitize_extra_kws(v_cfg.get("kws_zh_extra"))
        v_cfg["kws_en_extra"] = _sanitize_extra_kws(v_cfg.get("kws_en_extra"))
        v_cfg["mic_gain"] = round(_safe_float(v_cfg.get("mic_gain"), 1.0, 20.0, float(old_v.get("mic_gain", 6.0))), 1)
        v_cfg["playback_gain"] = round(_safe_float(v_cfg.get("playback_gain"), 0.5, 5.0, float(old_v.get("playback_gain", 2.6))), 1)
        v_cfg["voice_idle_timeout"] = _clamp_int(v_cfg.get("voice_idle_timeout"), 8, 60, int(old_v.get("voice_idle_timeout", 18)))
        v_cfg["auto_return_sec"] = _clamp_int(v_cfg.get("auto_return_sec"), 5, 120, int(old_v.get("auto_return_sec", 18)))
        v_cfg["max_tts_chars"] = _clamp_int(v_cfg.get("max_tts_chars"), 20, 1000, int(old_v.get("max_tts_chars", 240)))
        tts_v = str(v_cfg.get("tts_voice") or "").strip()
        if not re.fullmatch(r"[a-z]{2}-[A-Z]{2}-[A-Za-z0-9-]+Neural", tts_v):
            v_cfg["tts_voice"] = str(old_v.get("tts_voice") or "zh-CN-XiaoxiaoNeural")
        tts_r = str(v_cfg.get("tts_rate") or "").strip()
        if not re.fullmatch(r"[+-]?\d{1,2}%", tts_r):
            v_cfg["tts_rate"] = str(old_v.get("tts_rate") or "+6%")
        v_cfg["quick_actions_enabled"] = bool(v_cfg.get("quick_actions_enabled", True))
        v_cfg["quick_actions_custom"] = _sanitize_quick_actions(v_cfg.get("quick_actions_custom"))
        # Sanitize custom layouts and ensure active_layout_id and aura display prefs exist
        merged["layouts"] = _sanitize_layouts(merged.get("layouts"))
        active_id, _ = _resolve_active_layout(merged)
        disp_cfg = merged.setdefault("display", {})
        disp_cfg["active_layout_id"] = active_id
        aura_cfg = _resolve_aura_cfg(merged)
        disp_cfg["aura_mood"] = aura_cfg["mood"]
        disp_cfg["aura_surf"] = aura_cfg["surf"]
        disp_cfg["aura_font"] = aura_cfg["font"]
        _config.clear()
        _config.update(merged)
        _save_config(_config)
        new_w = dict(_config["weather"])
        new_v = dict(_config["voice"])
        new_net = dict(_config["network"])
        new_svcs = list(_config["homelab"]["services"])

    if (
        new_w.get("city") != old_w.get("city")
        or float(new_w.get("lat", 0)) != float(old_w.get("lat", 0))
        or float(new_w.get("lon", 0)) != float(old_w.get("lon", 0))
    ):
        collector.set_location(str(new_w["city"]), float(new_w["lat"]), float(new_w["lon"]))

    collector.update_settings(
        homelab_services=new_svcs,
        network_cfg=new_net,
        voice_provider=str(new_v.get("provider", "none")),
    )

    if (
        new_v.get("thinking_phrase") != old_v.get("thinking_phrase")
        or new_v.get("tts_voice") != old_v.get("tts_voice")
        or new_v.get("tts_rate") != old_v.get("tts_rate")
    ):
        threading.Thread(target=_ensure_thinking_chime, daemon=True).start()

    kws_engine.reload_keywords(
        new_v.get("kws_zh_extra"),
        new_v.get("kws_en_extra"),
        use_default_zh=bool(new_v.get("kws_use_default_zh", True)),
    )
    kws_engine.set_sensitivity(str(new_v.get("wake_sensitivity", "default")))
    if new_v.get("provider", "none") != "none" and not kws_engine.ready:
        kws_engine.start()
    _send_vb_cmd("reload_config")
    return JSONResponse({"ok": True, "config": merged})


@app.get("/api/history")
def get_history() -> JSONResponse:
    with _hist_lock:
        return JSONResponse({"items": list(reversed(_history))})


def _security_status() -> dict[str, bool]:
    return {
        "gadget_token_enabled": bool(_load_gadget_token()),
        "musegadget_restricted": Path("/etc/systemd/system/musegadget.service.d/10-lx04-restrict.conf").is_file(),
        "voice_ws_token_enabled": bool(_OPTIONAL_API_TOKEN),
    }


@app.get("/api/dashboard")
def dashboard(client: str | None = None) -> JSONResponse:
    now = dt.datetime.now()
    snap = collector.snapshot()
    with _cfg_lock:
        cfg = _deep_merge(_config, {})
    with _state_lock:
        if client == "lx04":
            _state["lx04_last_seen"] = time.time()
        if _state["busy"] and (time.time() - _state["state_updated_at"]) > 195:
            _state["busy"] = False
            _state["muse_state"] = "idle"
            _state["auto_return_at"] = 0.0
        if _state["auto_return_at"] and time.time() >= _state["auto_return_at"] and not _state["busy"]:
            _state["muse_state"] = "idle"
            _state["auto_return_at"] = 0.0
        st = dict(_state)

    eff_theme = _effective_theme(cfg, now)
    lx04_age = int(time.time() - st["lx04_last_seen"]) if st["lx04_last_seen"] else None
    with _vb_lock:
        vb = dict(_vb_state)
    vb_connected = bool(vb["connected"] and (time.time() - vb["last_seen"]) < 6.0)
    disp_mode = str((cfg.get("display") or {}).get("mode", "desk"))
    if disp_mode not in ("desk", "living", "custom"):
        disp_mode = "desk"
    active_layout_id, active_layout = _resolve_active_layout(cfg)
    voice_provider = str((cfg.get("voice") or {}).get("provider", "none"))
    auth_warning = (
        "当前未设置 LX04_API_TOKEN：/admin、/api/* 与 /ws/voice 对局域网无鉴权，请勿暴露到公网。"
        if not _OPTIONAL_API_TOKEN
        else "/admin 与 /api/* 对局域网无鉴权（/ws/voice 已启用令牌保护），请仅在可信局域网访问。"
    )
    return JSONResponse({
        "time": now.strftime("%H:%M"),
        "date": f"{now.month}月{now.day}日",
        "weekday": _WEEKDAYS[now.weekday()],
        "lunar": solar_to_lunar(now.date()),
        "city": cfg["weather"]["city"],
        "display_mode": disp_mode,
        "active_layout_id": active_layout_id,
        "active_layout": active_layout,
        "aura": _resolve_aura_cfg(cfg),
        "auth_warning": auth_warning,
        "voice_token_enabled": bool(_OPTIONAL_API_TOKEN),
        "security": _security_status(),
        "theme": {
            "mode": cfg["theme"]["mode"],
            "effective": eff_theme,
        },
        "config_summary": {
            "night_brightness": float(cfg["theme"].get("night_brightness", 0.14)),
            "ambient_interval_sec": int(cfg["mascot"].get("ambient_interval_sec", 60)),
        },
        "weather": snap["weather"],
        "network": snap["network"],
        "homelab": snap["homelab"],
        "muse": {
            "name": str((cfg.get("mascot") or {}).get("name") or "Muse"),
            "provider": str((cfg.get("voice") or {}).get("provider", "none")),
            "online": snap["homelab"]["muse_online"],
            "state": st["muse_state"],
            "prompt": st["prompt"],
            "reply": st["reply"],
            "reminder": cfg["mascot"].get("reminder", ""),
            "updated_at": st["state_updated_at"],
            "busy": st["busy"],
            "audio_source": st.get("audio_source", ""),
            "media": _mascot_media_status(cfg),
        },
        "voice_bridge": {
            "connected": vb_connected,
            "state": vb["state"] if vb_connected else "disconnected",
            "raw_rms": vb["raw_rms"],
            "boosted_rms": vb["boosted_rms"],
            "meta_peak_score": vb.get("meta_peak_score", 0.0),
            "wake_enabled": bool(cfg["voice"].get("wake_enabled", True)),
            "sensitivity": str(cfg["voice"].get("wake_sensitivity", "default")),
            "wakes": vb["wakes"],
            "kws_ready": kws_engine.ready,
            "kws_reason": "disabled" if voice_provider == "none" else kws_engine.reason,
            "kws_keywords": kws_engine.keyword_labels,
            "last_keyword": vb.get("last_keyword", ""),
        },
        "audio": {
            "seq": st["audio_seq"],
            "url": st["audio_url"],
            "notify_end": st["audio_notify_end"],
            "stop_seq": st["stop_seq"],
        },
        "cmd": {
            "seq": st["cmd_seq"],
            "action": st["cmd_action"],
        },
        "lx04_online": (lx04_age is not None and lx04_age <= 10),
        "lx04_last_seen_sec": lx04_age,
    })


@app.post("/api/theme")
def set_theme(req: ThemeReq) -> JSONResponse:
    now = dt.datetime.now()
    with _cfg_lock:
        if req.mode == "toggle":
            cur = _effective_theme(_config, now)
            _config["theme"]["mode"] = "dark" if cur == "light" else "light"
        elif req.mode in ("auto", "light", "dark"):
            _config["theme"]["mode"] = req.mode
        _save_config(_config)
        mode = _config["theme"]["mode"]
        eff = _effective_theme(_config, now)
    return JSONResponse({"ok": True, "mode": mode, "effective": eff})


@app.post("/api/display")
def set_display(req: DisplayReq) -> JSONResponse:
    with _cfg_lock:
        cur = str((_config.get("display") or {}).get("mode", "desk"))
        disp = _config.setdefault("display", {})
        layouts = _sanitize_layouts(_config.get("layouts"))
        _config["layouts"] = layouts
        if req.aura_mood is not None:
            if req.aura_mood not in ALLOWED_AURA_MOODS:
                return JSONResponse({"ok": False, "error": "invalid aura_mood"}, status_code=400)
            disp["aura_mood"] = req.aura_mood
        if req.aura_surf is not None:
            if req.aura_surf not in ALLOWED_AURA_SURFS:
                return JSONResponse({"ok": False, "error": "invalid aura_surf"}, status_code=400)
            disp["aura_surf"] = req.aura_surf
        if req.aura_font is not None:
            if req.aura_font not in ALLOWED_AURA_FONTS:
                return JSONResponse({"ok": False, "error": "invalid aura_font"}, status_code=400)
            disp["aura_font"] = req.aura_font
        if req.mode == "next_preset":
            cur_id = str(disp.get("active_layout_id") or "")
            ids = [l["id"] for l in layouts]
            try:
                nxt_idx = (ids.index(cur_id) + 1) % len(ids)
            except ValueError:
                nxt_idx = 0
            disp["mode"] = "custom"
            disp["active_layout_id"] = ids[nxt_idx]
            _save_config(_config)
            return JSONResponse({
                "ok": True,
                "mode": "custom",
                "active_layout_id": ids[nxt_idx],
                "aura": _resolve_aura_cfg(_config),
            })
        if req.mode is None:
            nxt = cur if cur in ("desk", "living", "custom") else "desk"
        elif req.mode == "toggle":
            cycle = {"desk": "living", "living": "custom", "custom": "desk"}
            nxt = cycle.get(cur, "living")
        elif req.mode in ("desk", "living", "custom"):
            nxt = req.mode
        else:
            return JSONResponse({"ok": False, "error": "invalid mode"}, status_code=400)
        disp["mode"] = nxt
        if req.active_layout_id is not None:
            if any(l["id"] == req.active_layout_id for l in layouts):
                disp["active_layout_id"] = req.active_layout_id
        active_id, _ = _resolve_active_layout(_config)
        disp["active_layout_id"] = active_id
        aura_out = _resolve_aura_cfg(_config)
        disp["aura_mood"] = aura_out["mood"]
        disp["aura_surf"] = aura_out["surf"]
        disp["aura_font"] = aura_out["font"]
        _save_config(_config)
    return JSONResponse({"ok": True, "mode": nxt, "active_layout_id": active_id, "aura": aura_out})


@app.post("/api/state")
def update_state(req: StateReq) -> JSONResponse:
    with _state_lock:
        if req.state in ("idle", "listening", "thinking", "speaking", "done"):
            _state["muse_state"] = req.state
            _state["state_updated_at"] = int(time.time())
            if req.ttl and req.ttl > 0:
                _state["auto_return_at"] = time.time() + req.ttl
            elif req.state == "done":
                _state["auto_return_at"] = time.time() + 12
            elif req.state == "idle":
                _state["auto_return_at"] = 0.0
        if req.prompt is not None:
            _state["prompt"] = req.prompt
        if req.reply is not None:
            _state["reply"] = req.reply
        st = _state["muse_state"]
    if req.reminder is not None:
        with _cfg_lock:
            _config["mascot"]["reminder"] = str(req.reminder)[:120]
            _save_config(_config)
    return JSONResponse({"ok": True, "state": st})


@app.post("/api/muse/ask")
def ask_muse(req: AskReq) -> JSONResponse:
    text = req.text.strip()
    if not text:
        return JSONResponse({"ok": False, "error": "empty"}, status_code=400)
    qa = _try_quick_action(text)
    if qa is not None:
        return JSONResponse(qa, status_code=200 if qa.get("ok") else 404)
    res = _start_muse_turn(text, req.source)
    return JSONResponse(res, status_code=200 if res.get("ok") else 409)


@app.post("/api/voice/query")
def voice_query(req: VoiceQueryReq) -> JSONResponse:
    with _cfg_lock:
        triggers = list(_config["voice"].get("triggers") or [])
    if req.raw_text is not None:
        matched, cleaned = _match_and_strip_trigger(req.raw_text, triggers)
        if not matched:
            return JSONResponse({"ok": True, "matched": False})
        text = cleaned
    elif req.text is not None:
        text = req.text.strip()
    else:
        return JSONResponse({"ok": False, "error": "missing text"}, status_code=400)
    if not text:
        return JSONResponse({"ok": False, "error": "empty"}, status_code=400)
    qa = _try_quick_action(text)
    if qa is not None:
        qa["matched"] = True
        return JSONResponse(qa, status_code=200 if qa.get("ok") else 404)
    res = _start_muse_turn(text, req.source)
    res["matched"] = True
    return JSONResponse(res, status_code=200 if res.get("ok") else 409)


@app.post("/api/voice/event")
async def voice_event(request: Request) -> JSONResponse:
    client_host = request.client.host if request.client else ""
    if client_host not in ("127.0.0.1", "::1", "testclient"):
        raise HTTPException(status_code=403, detail="loopback only")
    body = await request.json()
    ev = str(body.get("event") or "")
    with _cfg_lock:
        auto_sec = int(_config["voice"].get("auto_return_sec", 18))

    if ev == "wake":
        src = str(body.get("source") or "wakeword")
        kw = str(body.get("keyword") or "").strip()
        if kw:
            prompt_text = f"已唤醒（{kw}）· 请说话"
        elif src == "wakeword":
            prompt_text = "Hey Muse 实时对话"
        else:
            prompt_text = "手动实时语音对话"
        with _state_lock:
            _voice_call_ctx["t0"] = time.monotonic()
            _voice_call_ctx["source"] = "voice-muse" if src in ("wakeword", "kws") else "voice-manual"
            _voice_call_ctx["reply_buf"] = ""
            _voice_call_ctx["last_saved_reply"] = ""
            _voice_call_ctx["speaking_started_at"] = 0.0
            _state["busy"] = True
            _state["audio_source"] = "realtime"
            _state["muse_state"] = "listening"
            _state["prompt"] = prompt_text
            _state["reply"] = ""
            _state["state_updated_at"] = int(time.time())
            _state["auto_return_at"] = 0.0
    elif ev == "thinking":
        with _state_lock:
            _state["muse_state"] = "thinking"
            _state["busy"] = True
            _state["state_updated_at"] = int(time.time())
            _state["auto_return_at"] = 0.0
    elif ev == "response_started":
        with _state_lock:
            _voice_call_ctx["reply_buf"] = ""
            _voice_call_ctx["speaking_started_at"] = time.monotonic()
            _state["muse_state"] = "speaking"
            _state["state_updated_at"] = int(time.time())
            _state["auto_return_at"] = 0.0
    elif ev == "transcript_delta":
        delta = str(body.get("text") or "")
        if delta:
            with _state_lock:
                if float(_voice_call_ctx.get("speaking_started_at") or 0.0) <= 0.0:
                    _voice_call_ctx["speaking_started_at"] = time.monotonic()
                _voice_call_ctx["reply_buf"] = (_voice_call_ctx["reply_buf"] + delta)[-4000:]
                _state["muse_state"] = "speaking"
                _state["audio_source"] = "realtime"
                _state["reply"] = _voice_call_ctx["reply_buf"]
                _state["state_updated_at"] = int(time.time())
    elif ev == "transcript_done":
        full = str(body.get("text") or "").strip()
        if full:
            save_entry = None
            with _state_lock:
                _voice_call_ctx["reply_buf"] = full
                _state["muse_state"] = "speaking"
                _state["reply"] = full
                _state["state_updated_at"] = int(time.time())
                if full != _voice_call_ctx.get("last_saved_reply"):
                    _voice_call_ctx["last_saved_reply"] = full
                    elapsed = max(0.0, time.monotonic() - float(_voice_call_ctx.get("t0") or time.monotonic()))
                    save_entry = (str(_voice_call_ctx.get("source") or "voice-muse"), elapsed)
            if save_entry is not None:
                _record_history(save_entry[0], "Hey Muse 语音对话", full, save_entry[1], True)
    elif ev == "flushed":
        with _state_lock:
            _voice_call_ctx["speaking_started_at"] = 0.0
            if _state["muse_state"] == "speaking" and _state.get("audio_source") == "realtime":
                _state["muse_state"] = "listening"
                _state["state_updated_at"] = int(time.time())
    elif ev == "call_ended":
        had_reply = bool(body.get("had_reply"))
        with _state_lock:
            _voice_call_ctx["speaking_started_at"] = 0.0
            _state["busy"] = False
            _state["state_updated_at"] = int(time.time())
            # Do NOT clobber a briefing or TTS playback that already took over from this VoiceCall.
            if _state.get("audio_source") in ("muse_tts", "edge_tts") and _state["muse_state"] == "speaking":
                pass
            elif had_reply and _state["reply"]:
                _state["muse_state"] = "done"
                _state["auto_return_at"] = time.time() + auto_sec
            else:
                _state["muse_state"] = "idle"
                _state["auto_return_at"] = 0.0
    return JSONResponse({"ok": True})


@app.post("/api/voice/trigger")
def voice_trigger() -> JSONResponse:
    ok = _send_vb_cmd("trigger_call")
    if not ok:
        return JSONResponse({"ok": False, "error": "voice_bridge_offline"}, status_code=503)
    return JSONResponse({"ok": True})


@app.post("/api/voice/barge_in")
def voice_barge_in() -> JSONResponse:
    with _vb_lock:
        calling = _vb_state.get("state") == "calling"
    if calling:
        ok = _send_vb_cmd("barge_in")
        if ok:
            with _state_lock:
                _state["muse_state"] = "listening"
                _state["audio_source"] = "realtime"
                _state["state_updated_at"] = int(time.time())
            return JSONResponse({"ok": True, "action": "barge_in"})
    # Fallback: stop any TTS playback and start a fresh voice turn if idle
    with _state_lock:
        _state["stop_seq"] += 1
    ok = _send_vb_cmd("trigger_call")
    if not ok:
        return JSONResponse({"ok": False, "error": "voice_bridge_offline"}, status_code=503)
    return JSONResponse({"ok": True, "action": "trigger_call"})


@app.post("/api/voice/replay")
def voice_replay() -> JSONResponse:
    with _state_lock:
        url = str(_state.get("audio_url") or "")
        clean_url = url.split("?", 1)[0]
        target: Path | None = None
        if clean_url.startswith("/api/audio/"):
            fname = Path(clean_url.rsplit("/", 1)[-1]).name
            target = TTS_CACHE_DIR / fname
        elif clean_url.startswith("/api/briefing/audio/"):
            slot = Path(clean_url.rsplit("/", 1)[-1]).name
            if slot in BRIEFING_SLOTS:
                target = BRIEFINGS_DIR / f"{slot}.mp3"
        if target is not None and target.exists():
            _state["audio_seq"] += 1
            _state["muse_state"] = "speaking"
            _state["auto_return_at"] = time.time() + 90
            _state["state_updated_at"] = int(time.time())
            return JSONResponse({"ok": True, "synthesized": False})
        reply_text = str(_state.get("reply") or "").strip()

    if not reply_text:
        return JSONResponse({"ok": False, "error": "no_audio"}, status_code=404)

    with _cfg_lock:
        vcfg = dict(_config["voice"])
        max_chars = int(vcfg.get("max_tts_chars", 320))
        tts_voice = str(vcfg.get("tts_voice") or "zh-CN-XiaoxiaoNeural")
        tts_rate = str(vcfg.get("tts_rate") or "+6%")
    tts_text = _strip_for_tts(reply_text, max(60, min(1200, max_chars)))
    if not tts_text:
        return JSONResponse({"ok": False, "error": "no_audio"}, status_code=404)

    out_name = f"reply_{int(time.time() * 1000)}.mp3"
    out_path = TTS_CACHE_DIR / out_name
    if not _synthesize_mp3(tts_text, tts_voice, tts_rate, out_path):
        return JSONResponse({"ok": False, "error": "tts_failed"}, status_code=503)
    _prune_tts_cache()
    with _state_lock:
        _state["audio_url"] = f"/api/audio/{out_name}"
        _state["audio_source"] = "edge_tts"
        _state["audio_notify_end"] = True
        _state["audio_seq"] += 1
        _state["muse_state"] = "speaking"
        _state["auto_return_at"] = time.time() + 90
        _state["state_updated_at"] = int(time.time())
    return JSONResponse({"ok": True, "synthesized": True})


@app.get("/api/briefings")
def get_briefings() -> JSONResponse:
    with _briefing_lock:
        data = _load_briefings()
    out = {}
    for k, v in data.items():
        if isinstance(v, dict):
            item = dict(v)
            item["audio_ready"] = (BRIEFINGS_DIR / f"{k}.mp3").exists()
            out[k] = item
    return JSONResponse({"ok": True, "items": out})


@app.get("/api/briefing/audio/{slot}")
def get_briefing_audio(slot: str) -> FileResponse:
    if slot not in BRIEFING_SLOTS:
        raise HTTPException(status_code=404, detail="invalid slot")
    p = BRIEFINGS_DIR / f"{slot}.mp3"
    if not p.exists():
        raise HTTPException(status_code=404, detail="briefing audio missing")
    return FileResponse(p, media_type="audio/mpeg", headers={"Cache-Control": "no-cache"})


@app.post("/api/briefing/save")
async def save_briefing(request: Request) -> JSONResponse:
    body = await request.json()
    res = _save_briefing_entry(
        slot=str(body.get("slot") or "morning"),
        title=str(body.get("title") or ""),
        text=str(body.get("text") or ""),
        message_id=str(body.get("message_id") or ""),
        speak=bool(body.get("speak", False)),
    )
    return JSONResponse(res, status_code=200 if res.get("ok") else 400)


@app.post("/api/briefing/play")
async def play_briefing(request: Request) -> JSONResponse:
    try:
        body = await request.json()
    except Exception:
        body = {}
    slot = str((body or {}).get("slot") or "latest")
    res = _play_briefing_slot(slot)
    return JSONResponse(res, status_code=200 if res.get("ok") else 404)


@app.delete("/api/briefing/{slot}")
def delete_briefing(slot: str) -> JSONResponse:
    if slot not in BRIEFING_SLOTS:
        raise HTTPException(status_code=404, detail="invalid slot")
    with _briefing_lock:
        data = _load_briefings()
        removed = data.pop(slot, None)
        _save_briefings(data)
        (BRIEFINGS_DIR / f"{slot}.mp3").unlink(missing_ok=True)
    return JSONResponse({"ok": True, "deleted": slot, "existed": removed is not None})


_GADGET_TOKEN_FILE = Path(
    os.environ.get("LX04_GADGET_TOKEN_FILE", "/etc/musegadget/lx04-gadget.token")
)


def _load_gadget_token() -> str:
    env_tok = os.environ.get("LX04_GADGET_TOKEN", "").strip()
    if env_tok:
        return env_tok
    try:
        if _GADGET_TOKEN_FILE.is_file():
            return _GADGET_TOKEN_FILE.read_text(encoding="utf-8").strip()
    except OSError:
        return ""
    return ""


def _require_loopback(request: Request) -> None:
    client_host = request.client.host if request.client else ""
    if client_host not in ("127.0.0.1", "::1", "testclient"):
        raise HTTPException(status_code=403, detail="loopback only")


def _require_gadget_auth(request: Request) -> None:
    _require_loopback(request)
    expected = _load_gadget_token()
    if expected:
        provided = request.headers.get("x-lx04-gadget-token", "")
        if not hmac.compare_digest(provided, expected):
            raise HTTPException(status_code=403, detail="invalid gadget token")


@app.post("/api/gadget/briefing")
async def gadget_briefing(request: Request) -> JSONResponse:
    _require_gadget_auth(request)
    body = await request.json()
    action = str(body.get("action") or "").strip().lower()
    if action == "save":
        res = _save_briefing_entry(
            slot=str(body.get("slot") or "morning"),
            title=str(body.get("title") or ""),
            text=str(body.get("text") or ""),
            message_id=str(body.get("message_id") or ""),
            speak=bool(body.get("speak", False)),
        )
        return JSONResponse(res, status_code=200 if res.get("ok") else 400)
    if action == "play":
        res = _play_briefing_slot(str(body.get("slot") or "latest"), from_gadget=True)
        return JSONResponse(res, status_code=200 if res.get("ok") else 404)
    if action == "latest":
        with _briefing_lock:
            data = _load_briefings()
        summary = {
            k: {
                "title": v.get("title", ""),
                "saved_at_str": v.get("saved_at_str", ""),
                "audio_ready": (BRIEFINGS_DIR / f"{k}.mp3").exists(),
                "audio_source": v.get("audio_source", ""),
                "length": len(str(v.get("text") or "")),
            }
            for k, v in data.items()
            if isinstance(v, dict)
        }
        return JSONResponse({"ok": True, "briefings": summary})
    return JSONResponse({"ok": False, "error": "invalid action (expected save|play|latest)"}, status_code=400)


@app.post("/api/quick_actions/run")
async def run_quick_action(request: Request) -> JSONResponse:
    body = await request.json()
    action = str((body or {}).get("action") or "").strip().lower()
    value = str((body or {}).get("value") or "").strip()
    if action not in ALLOWED_QUICK_ACTIONS:
        return JSONResponse({"ok": False, "error": "invalid action"}, status_code=400)
    res, code = _execute_panel_action(action, value)
    return JSONResponse(res, status_code=code)


@app.post("/api/gadget/panel")
async def gadget_panel(request: Request) -> JSONResponse:
    _require_gadget_auth(request)
    body = await request.json()
    action = str(body.get("action") or "").strip().lower()
    val = str(body.get("value") or "").strip()
    res, code = _execute_panel_action(action, val)
    return JSONResponse(res, status_code=code)


@app.websocket("/ws/voice")
async def ws_voice(ws: WebSocket) -> None:
    global _vb_loop, _vb_writer
    if _OPTIONAL_API_TOKEN:
        provided = ws.query_params.get("token") or ws.headers.get("x-lx04-token") or ""
        if not hmac.compare_digest(provided.encode("utf-8"), _OPTIONAL_API_TOKEN.encode("utf-8")):
            await ws.close(code=1008, reason="unauthorized")
            return
    await ws.accept()
    reader = None
    writer = None
    try:
        reader, writer = await asyncio.open_connection(VOICE_BRIDGE_HOST, VOICE_BRIDGE_PORT)
    except Exception:
        await ws.close(code=1011, reason="voice bridge unavailable")
        return

    loop = asyncio.get_running_loop()
    with _vb_lock:
        _vb_loop = loop
        _vb_writer = writer
        _vb_state["connected"] = True
        _vb_state["last_seen"] = time.time()

    async def ws_to_tcp() -> None:
        while True:
            msg = await ws.receive()
            if msg.get("type") == "websocket.disconnect":
                break
            data = msg.get("bytes")
            if data and len(data) >= 1:
                mtype = data[0]
                payload = data[1:]
                if mtype == 0x01:
                    with _cfg_lock:
                        gain = float(_config["voice"].get("mic_gain", 6.0))
                    kws_engine.feed_pcm(payload, gain)
                writer.write(struct.pack(">BI", mtype, len(payload)) + payload)
                await writer.drain()

    async def tcp_to_ws() -> None:
        while True:
            header = await reader.readexactly(5)
            mtype, length = struct.unpack(">BI", header)
            if length > MAX_VOICE_FRAME_PAYLOAD:
                raise ValueError(f"voice frame too large: {length}")
            payload = await reader.readexactly(length) if length > 0 else b""
            if mtype == MSG_JSON:
                try:
                    obj = json.loads(payload.decode("utf-8"))
                    if obj.get("type") == "voice_status":
                        st_name = str(obj.get("state") or "listening_wake")
                        w_en = bool(obj.get("wake_enabled", True))
                        with _vb_lock:
                            _vb_state["connected"] = bool(obj.get("mic_connected", True))
                            _vb_state["state"] = st_name
                            _vb_state["raw_rms"] = float(obj.get("raw_rms") or 0.0)
                            _vb_state["boosted_rms"] = float(obj.get("boosted_rms") or 0.0)
                            _vb_state["meta_peak_score"] = float(obj.get("meta_peak_score") or 0.0)
                            _vb_state["wakes"] = int(obj.get("wakes") or 0)
                            _vb_state["last_seen"] = time.time()
                        kws_engine.set_paused(not (w_en and st_name == "listening_wake"))
                        continue
                except Exception:
                    pass
            await ws.send_bytes(bytes([mtype]) + payload)

    t1 = asyncio.create_task(ws_to_tcp())
    t2 = asyncio.create_task(tcp_to_ws())
    try:
        done, pending = await asyncio.wait({t1, t2}, return_when=asyncio.FIRST_COMPLETED)
        for p in pending:
            p.cancel()
        await asyncio.gather(*pending, return_exceptions=True)
        for d in done:
            try:
                d.result()
            except (WebSocketDisconnect, asyncio.IncompleteReadError, ConnectionResetError, BrokenPipeError):
                pass
            except Exception:
                pass
    finally:
        with _vb_lock:
            is_owner = (_vb_writer is writer)
            if is_owner:
                _vb_writer = None
                _vb_state["connected"] = False
                _vb_state["state"] = "disconnected"
        if is_owner:
            kws_engine.set_paused(True)
            with _state_lock:
                if _state["busy"] and _state["muse_state"] in ("listening", "thinking", "speaking"):
                    if str(_voice_call_ctx.get("source") or "").startswith("voice-"):
                        _state["busy"] = False
                        _state["muse_state"] = "idle"
                        _state["auto_return_at"] = 0.0
        try:
            writer.close()
            await writer.wait_closed()
        except Exception:
            pass
        try:
            await ws.close()
        except Exception:
            pass


@app.post("/api/audio/ended")
def audio_ended() -> JSONResponse:
    with _cfg_lock:
        auto_sec = int(_config["voice"].get("auto_return_sec", 18))
    with _state_lock:
        if _state["muse_state"] == "speaking" and not _state["busy"]:
            _state["muse_state"] = "done"
            _state["state_updated_at"] = int(time.time())
            _state["auto_return_at"] = time.time() + auto_sec
    return JSONResponse({"ok": True})


@app.post("/api/audio/stop")
def audio_stop() -> JSONResponse:
    _send_vb_cmd("stop_call")
    with _state_lock:
        _state["stop_seq"] += 1
        _state["muse_state"] = "idle"
        _state["busy"] = False
        _state["auto_return_at"] = 0.0
    return JSONResponse({"ok": True})


@app.get("/api/backgrounds")
def list_backgrounds() -> JSONResponse:
    items: list[dict[str, str]] = []
    if BACKGROUNDS_DIR.exists():
        files = sorted(
            [p for p in BACKGROUNDS_DIR.iterdir() if p.is_file() and p.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp")],
            key=lambda p: p.stat().st_mtime,
            reverse=True,
        )
        for p in files:
            items.append({"name": p.name, "url": f"/static/assets/backgrounds/{p.name}"})
    return JSONResponse({"items": items})


@app.post("/api/backgrounds/upload")
async def upload_background(request: Request) -> JSONResponse:
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"ok": False, "error": "invalid json"}, status_code=400)
    data_url = str((body or {}).get("data_url") or "")
    m = re.match(r"^data:image/(jpeg|jpg|png|webp);base64,(.+)$", data_url, flags=re.S)
    if not m:
        return JSONResponse({"ok": False, "error": "unsupported format"}, status_code=400)
    fmt = m.group(1).lower()
    raw_b64 = m.group(2).strip()
    try:
        raw = await asyncio.to_thread(base64.b64decode, raw_b64, validate=True)
    except Exception:
        return JSONResponse({"ok": False, "error": "invalid base64"}, status_code=400)
    if len(raw) == 0 or len(raw) > 2_500_000:
        return JSONResponse({"ok": False, "error": "image too large (max 2.5MB)"}, status_code=400)
    # Validate magic bytes
    if fmt in ("jpeg", "jpg"):
        if not raw.startswith(b"\xff\xd8\xff"):
            return JSONResponse({"ok": False, "error": "invalid jpeg"}, status_code=400)
        ext = "jpg"
    elif fmt == "png":
        if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
            return JSONResponse({"ok": False, "error": "invalid png"}, status_code=400)
        ext = "png"
    else:
        if len(raw) < 12 or not (raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"):
            return JSONResponse({"ok": False, "error": "invalid webp"}, status_code=400)
        ext = "webp"
    digest = hashlib.sha1(raw).hexdigest()[:12]
    fname = f"bg_{digest}.{ext}"
    out_path = BACKGROUNDS_DIR / fname
    await asyncio.to_thread(out_path.write_bytes, raw)
    return JSONResponse({
        "ok": True,
        "name": fname,
        "url": f"/static/assets/backgrounds/{fname}",
    })


@app.delete("/api/backgrounds/{filename}")
def delete_background(filename: str) -> JSONResponse:
    safe = Path(filename).name
    if safe != filename or not re.fullmatch(r"bg_[a-f0-9]{12}\.(jpg|jpeg|png|webp)", safe):
        raise HTTPException(status_code=400, detail="invalid filename")
    path = BACKGROUNDS_DIR / safe
    if path.exists():
        try:
            path.unlink()
        except Exception as exc:
            return JSONResponse({"ok": False, "error": str(exc)}, status_code=500)
    return JSONResponse({"ok": True})


def _prune_preview_cache() -> None:
    files = sorted(
        [p for p in TTS_CACHE_DIR.glob("preview_*.mp3")],
        key=lambda p: p.stat().st_mtime,
    )
    for old in files[:-20]:
        try:
            old.unlink()
        except Exception:
            pass


@app.post("/api/tts/preview")
async def tts_preview(req: TtsPreviewReq) -> JSONResponse:
    voice = str(req.voice or "").strip()
    if not re.fullmatch(r"[a-z]{2}-[A-Z]{2}-[A-Za-z0-9-]+Neural", voice):
        voice = "zh-CN-XiaoxiaoNeural"
    rate = str(req.rate or "").strip()
    if not re.fullmatch(r"[+-]?\d{1,2}%", rate):
        rate = "+6%"
    with _cfg_lock:
        mascot_name = str((_config.get("mascot") or {}).get("name") or "Muse").strip() or "Muse"
    default_txt = f"你好，我是{mascot_name}，这是当前音色的试听效果。"
    text = str(req.text or default_txt).strip()[:60]
    if not text:
        text = default_txt
    key = hashlib.sha1(f"{voice}|{rate}|{text}".encode("utf-8")).hexdigest()[:10]
    fname = f"preview_{key}.mp3"
    out_path = TTS_CACHE_DIR / fname
    if not out_path.exists() or out_path.stat().st_size < 200:
        ok = await asyncio.to_thread(_synthesize_mp3, text, voice, rate, out_path)
        if not ok:
            return JSONResponse({"ok": False, "error": "tts_failed"}, status_code=500)
        _prune_preview_cache()
    return JSONResponse({"ok": True, "url": f"/api/audio/{fname}"})


@app.post("/api/lx04/action")
def lx04_action(req: ActionReq) -> JSONResponse:
    act = req.action
    if act == "show_panel":
        ok = _show_panel_if_adb()
        return JSONResponse({"ok": ok, "action": act})
    if act == "stop_audio":
        return audio_stop()
    if act == "test_tts":
        fname = _ensure_thinking_chime()
        if not fname:
            return JSONResponse({"ok": False, "error": "tts failed"}, status_code=500)
        with _state_lock:
            _state["audio_url"] = f"/api/audio/{fname}"
            _state["audio_notify_end"] = False
            _state["audio_seq"] += 1
        return JSONResponse({"ok": True, "action": act})
    if act in ("open_clock", "reload"):
        with _state_lock:
            _state["cmd_seq"] += 1
            _state["cmd_action"] = act
        return JSONResponse({"ok": True, "action": act})
    return JSONResponse({"ok": False, "error": "unknown action"}, status_code=400)


@app.get("/api/mascot/assets")
def get_mascot_assets() -> JSONResponse:
    with _cfg_lock:
        info = _mascot_media_status(_config)
    return JSONResponse(info)


@app.post("/api/mascot/upload")
async def upload_mascot_asset(request: Request) -> JSONResponse:
    global _media_version
    try:
        body = await request.json()
    except Exception:
        return JSONResponse({"ok": False, "error": "invalid json"}, status_code=400)
    slot = str((body or {}).get("slot") or "").strip()
    data_url = str((body or {}).get("data_url") or "")
    if slot not in MASCOT_IMAGE_SLOTS and slot not in MASCOT_VIDEO_SLOTS:
        return JSONResponse({"ok": False, "error": "invalid slot"}, status_code=400)

    if slot in MASCOT_IMAGE_SLOTS:
        m = re.match(r"^data:image/(jpeg|jpg|png|webp);base64,(.+)$", data_url, flags=re.S)
        if not m:
            return JSONResponse({"ok": False, "error": "unsupported image format"}, status_code=400)
        fmt = m.group(1).lower()
        try:
            raw = await asyncio.to_thread(base64.b64decode, m.group(2).strip(), validate=True)
        except Exception:
            return JSONResponse({"ok": False, "error": "invalid base64"}, status_code=400)
        if len(raw) == 0 or len(raw) > 4_000_000:
            return JSONResponse({"ok": False, "error": "image too large (max 4MB)"}, status_code=400)
        if fmt in ("jpeg", "jpg"):
            if not raw.startswith(b"\xff\xd8\xff"):
                return JSONResponse({"ok": False, "error": "invalid jpeg"}, status_code=400)
        elif fmt == "png":
            if not raw.startswith(b"\x89PNG\r\n\x1a\n"):
                return JSONResponse({"ok": False, "error": "invalid png"}, status_code=400)
        else:
            if len(raw) < 12 or not (raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"):
                return JSONResponse({"ok": False, "error": "invalid webp"}, status_code=400)
        out_path = MASCOT_DIR / f"{slot}.jpg"
        tmp = out_path.with_suffix(".tmp")
        await asyncio.to_thread(tmp.write_bytes, raw)
        await asyncio.to_thread(tmp.replace, out_path)
        if slot == "idle":
            with _cfg_lock:
                _config.setdefault("mascot", {})["preset"] = "custom"
                _save_config(_config)
    else:
        m = re.match(r"^data:video/mp4;base64,(.+)$", data_url, flags=re.S)
        if not m:
            return JSONResponse({"ok": False, "error": "only mp4 video supported"}, status_code=400)
        try:
            raw = await asyncio.to_thread(base64.b64decode, m.group(1).strip(), validate=True)
        except Exception:
            return JSONResponse({"ok": False, "error": "invalid base64"}, status_code=400)
        if len(raw) < 16 or len(raw) > 8_000_000:
            return JSONResponse({"ok": False, "error": "video too large (max 8MB)"}, status_code=400)
        if raw[4:8] != b"ftyp":
            return JSONResponse({"ok": False, "error": "invalid mp4 header"}, status_code=400)
        out_path = MASCOT_DIR / f"{slot}.mp4"
        tmp = out_path.with_suffix(".tmp")
        await asyncio.to_thread(tmp.write_bytes, raw)
        await asyncio.to_thread(tmp.replace, out_path)

    _media_version = int(time.time() * 1000)
    with _cfg_lock:
        info = _mascot_media_status(_config)
    return JSONResponse({"ok": True, "slot": slot, **info})


@app.delete("/api/mascot/{slot}")
def delete_mascot_asset(slot: str) -> JSONResponse:
    global _media_version
    if slot not in MASCOT_IMAGE_SLOTS and slot not in MASCOT_VIDEO_SLOTS:
        raise HTTPException(status_code=400, detail="invalid slot")
    target = MASCOT_DIR / (f"{slot}.jpg" if slot in MASCOT_IMAGE_SLOTS else f"{slot}.mp4")
    if target.exists():
        try:
            target.unlink()
        except Exception as exc:
            return JSONResponse({"ok": False, "error": str(exc)}, status_code=500)
    if slot == "idle":
        with _cfg_lock:
            if (_config.get("mascot") or {}).get("preset") == "custom":
                _config["mascot"]["preset"] = "orb"
                _save_config(_config)
    _media_version = int(time.time() * 1000)
    with _cfg_lock:
        info = _mascot_media_status(_config)
    return JSONResponse({"ok": True, "slot": slot, **info})


@app.get("/media/mascot/idle")
@app.get("/static/assets/mascot/idle.jpg")
def serve_mascot_idle() -> FileResponse:
    with _cfg_lock:
        preset = str((_config.get("mascot") or {}).get("preset") or "orb")
    p = _resolve_idle_mascot_file(preset)
    if not p.exists():
        raise HTTPException(status_code=404, detail="mascot image missing")
    return FileResponse(p, headers={"Cache-Control": "no-cache"})


@app.get("/media/mascot/idle_night")
def serve_mascot_idle_night() -> FileResponse:
    night_p = MASCOT_DIR / "idle_night.jpg"
    if night_p.exists():
        return FileResponse(night_p, headers={"Cache-Control": "no-cache"})
    return serve_mascot_idle()


@app.get("/media/mascot/preset/{preset_name}")
def serve_mascot_preset(preset_name: str) -> FileResponse:
    if preset_name not in ("orb", "bot"):
        raise HTTPException(status_code=404, detail="unknown preset")
    p = DEFAULT_MASCOT_DIR / f"{preset_name}.jpg"
    if not p.exists():
        raise HTTPException(status_code=404, detail="preset missing")
    return FileResponse(p)


@app.get("/media/mascot/video/{slot}")
def serve_mascot_video(slot: str) -> FileResponse:
    if slot not in MASCOT_VIDEO_SLOTS:
        raise HTTPException(status_code=404, detail="unknown slot")
    p = MASCOT_DIR / f"{slot}.mp4"
    if not p.exists():
        raise HTTPException(status_code=404, detail="video not uploaded")
    return FileResponse(p, media_type="video/mp4", headers={"Cache-Control": "no-cache"})


@app.get("/static/assets/mascot/{fname}")
def serve_mascot_video_compat(fname: str) -> FileResponse:
    if fname.endswith(".mp4") and fname[:-4] in MASCOT_VIDEO_SLOTS:
        return serve_mascot_video(fname[:-4])
    raise HTTPException(status_code=404, detail="not found")


@app.get("/media/backgrounds/{fname}")
@app.get("/static/assets/backgrounds/{fname}")
def serve_background_compat(fname: str) -> FileResponse:
    safe = Path(fname).name
    if safe != fname or ".." in fname or "\\" in fname:
        raise HTTPException(status_code=400, detail="invalid filename")
    p = BACKGROUNDS_DIR / safe
    if not p.exists():
        raise HTTPException(status_code=404, detail="not found")
    return FileResponse(p)


app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
