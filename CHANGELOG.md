# Changelog

All notable changes to **xiaoai-lx04-muse** are documented in this file.
Versioning follows **Semantic Versioning (`vMAJOR.MINOR.PATCH`)** — see the rules in [README.md](README.md#版本号规范versioning-rules).

## [0.1.2] - 2026-12-28

### Security
- **Opt-in Wi-Fi ADB**: `device-scripts/99z_lx04_services.sh` now only enables TCP:5555 when `/data/adb/lx04/wifi_adb.enable` exists (via `deploy-lx04.sh --wifi-adb`) AND USB state is strictly `DISCONNECTED`.
- **Android APK hardening (`versionCode=8`)**: `ServerConfig` accepts only local/LAN/Tailscale hosts and writes atomically with `fsync` + `.bak`; `MainActivity` disables `allowFileAccess`/`allowContentAccess`, adds same-origin navigation and JS Bridge origin checks, and restricts exported `server_url` Intent to first-time setup only; `PanelBridgeService` enforces 512 KB cap and atomic writes on floating avatar cache.
- **Voice WebSocket hardening (end-to-end)**: Added `MAX_VOICE_FRAME_PAYLOAD` (256 KB) check and optional `LX04_API_TOKEN` auth on `/ws/voice` using `hmac.compare_digest`, paired end-to-end with `ServerConfig` (`voice_token.conf`), `VoiceBridgeClient` (`X-LX04-Token` header), `PanelBridgeService`, and `deploy-lx04.sh --voice-token|--clear-voice-token`. Server startup logs a `SECURITY:` warning and `/api/dashboard` exposes `auth_warning` shown in `/admin`. Sanitized `max_tts_chars`/`tts_voice`/`tts_rate` and `reminder` length; UUID-validated `thread_id` on config load and quoted with `shlex.quote` for `sg`.
- **Docker hardening**: Non-root `app` user, `HEALTHCHECK`, `init: true`, `no-new-privileges`, `cap_drop: [ALL]` + `cap_add: [NET_RAW]`, log rotation, parameterized `LX04_PUBLISH` / `LX04_API_TOKEN` with `.env.example`, and explicit warning that Docker published ports bypass `ufw`.

### Fixed
- **Config & default alignment**: `server.py` defaults `voice.provider` to `"none"` matching `homelab-panel/config.example.json`; no longer silently overwrites corrupted `config.json` — preserves `config.broken-<ts>.json`, leaves `.bak`, and uses `fsync` on writes; snapshot copy on `GET /api/config`; chime generation lock + 20s TTS timeout; async offloading for media uploads.
- **Collector & KWS resilience**: Replaced concurrent refresh threads with worker `Event` wakeups and added exception logging in `collectors.py`; `kws_engine.py` retries transient I/O errors while stopping immediately on permanent failures (`ImportError`, missing/incomplete models) and exposes `kws_reason` in `/api/dashboard` and `/admin`.
- **Deployment scripts**: `install-server.sh` checks Python >= 3.10, splits `requirements-kws.txt` out of pure-panel mode, validates port, enables `loginctl enable-linger`, adds systemd `StartLimit*`, and runs HTTP health check. `deploy-lx04.sh` grants `RECORD_AUDIO`, validates `$SERVER_URL`, checks single-device ADB target, supports `--voice-token`/`--clear-voice-token`, and writes `server.conf` directly via root ADB. `download-models.sh` verifies required `.onnx` files.
- **Flashing safety gates (`unlock-adb/`)**: Made `--slot` explicitly `required=True` across `03_patch_boot.py`, `04_flash_unlock.py`, `restore_stock.py`, and `run_wizard.py` (no silent default to `a`). `02_backup_brom.py` verifies all 6 critical partitions and writes SHA256 `manifest.json` (plus `--force` overwrite guard); `03_patch_boot.py` checks source LF before patching, detects `AVB0` footer, re-unpacks final image to verify kernel + cpio, and writes `boot_magisk_adb_v4.json` manifest; `04_flash_unlock.py` hard-verifies both manifests and matching `--slot`; `05_debloat_and_magisk.ps1` aligned with `.sh` (root check, boot wait, service verification).
- **Docs alignment**: Updated `AGENTS.md`, `README.md`, and `docs/01~04` (Docker/ufw + `.env.example`, dependency matrix, image crop/limit specs, removed no-op `MUSE_WAKEWORD_LIBRARY`, `--voice-token` pairing, Windows `.ps1` guide, `docs/04` links, and cleaned `.gitignore` rules).

## [0.1.1] - 2026-12-28

### Added
- `AGENTS.md` and `CLAUDE.md` dedicated deployment & engineering guide for AI agents (Claude Code, Antigravity, Codex, Cursor, Gemini CLI).
- README quick-start section with copy-paste prompt for AI-agent-assisted deployment.
- Note: No APK source changes in this release; `lx04-panel-v0.1.0.apk` remains current.

## [0.1.0] - 2026-12-28

Initial public early release.

### Added
- **`unlock-adb/` toolkit**: Step-by-step BROM stock backup (`--noreconnect` workaround), offline `boot` Magisk v27 + promptless root ADB (v4) patcher with 5 mandatory pre-flash checks, unlock/flash script, stock rollback script, and reversible Magisk debloat module.
- **Zero-code `/admin` console (Apple Liquid Glass)**: 12×6 drag-and-drop custom layout editor (11 widgets, multi-preset backgrounds, free-dockable quick actions), custom assistant name/avatar/optional MP4 state videos, neutral weather city presets, configurable systemd service monitor, optional OpenWrt router SSH telemetry, custom Chinese KWS wake-word editor, and Muse playback gain slider.
- **Generic runtime-configurable APK (`lx04-panel.apk`)**: Zero hardcoded server IP; supports inline setup page and `am start --es server_url`, cross-process file config, async cached floating return avatar, and boosted wake chime.
- **Audio DSP improvements**: Adaptive noise-floor far-field AGC with instant onset attack in both `kws_engine.py` and `muse_voice_bridge.py`, plus soft-knee `tanh` playback loudness boost (`playback_gain`, default `2.6×`).
- **Deployment & docs**: `scripts/install-server.sh`, `scripts/download-models.sh`, `scripts/deploy-lx04.sh`, slim panel-only `Dockerfile` + `docker-compose.yml` + `.dockerignore`, and complete guides (`docs/01` ~ `docs/04`).

### Security
- Leading-alphanumeric regex validation + `--` option terminators for `systemctl`, `ping`, `ssh`, and `sg`.
- Strict ES5 `textContent` / `escapeHtml()` XSS hardening across Chrome 61 speaker WebView UI.
- Complete desensitization with strict code vs. gitignored `data/` separation.
