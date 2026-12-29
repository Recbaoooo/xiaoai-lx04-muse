# Changelog

All notable changes to **xiaoai-lx04-muse** are documented in this file.
Versioning follows **Semantic Versioning (`vMAJOR.MINOR.PATCH`)** — see the rules in [README.md](README.md#版本号规范versioning-rules).

## [0.2.0] - 2026-12-29

### Added
- **Muse native original voice (`stream_tts`)**: `muse_voice_bridge.py` exposes loopback-only `127.0.0.1:18091` internal HTTP API calling `LinkSession.stream_tts(message_id)` (with `wake_vm()` when suspended and `edge-tts` fallback).
- **On-demand morning/evening briefings & reverse panel control**: Added `musegadget` Drop-in Commands (`homelab-panel/muse-commands/lx04-cmd`, `lx04.briefing.json`, `lx04.panel.json`), loopback `/api/gadget/{briefing,panel}`, silent caching (`speak=false`) with instant on-demand playback (`POST /api/briefing/play`), prominent briefing quick card in `/admin → 总览` alongside the full 3-slot editor in `/admin → 语音`, custom-layout `briefing` button, and hardware volume (`volume_up`, `volume_down`, `volume_set`, `volume_get`) plus Aura style (`aura_mood`, `aura_surf`, `aura_font`) control in `lx04.panel` via shared `_execute_panel_action`.
- **Configurable Quick Actions**: Handles short local commands (`念一下今早的晨报`, `调大/调小音量`, `音量调到50%`, `切换客厅模式`, `深色模式`, Aura moods/surfaces, `停止播报`, `刷新面板`) without round-tripping to Muse cloud. Managed in `/admin → 语音` (`quick_actions_enabled`, custom phrase→action rules, and 1-click live test via `POST /api/quick_actions/run`).
- **Redesigned scrollable 800×480 voice/briefing overlay (`#view-voice`)**: Inherits custom desktop backgrounds & glass card tones (strict ES5 + Chrome 61 safe), touch scrolling with auto-locking countdown, font-size toggle, replay button, live `VoiceCall.barge_in()` button, and 4000-char reply buffer.
- **Day/night mascot media slots**: Added optional `idle_night` portrait and `orb_night` / `working_night` / `done_night` MP4 video slots with automatic dark-theme switching and collapsible anti-drift prompt guide in `/admin → 面板`.
- **DUMP-protected `AdminCommandReceiver` (`versionCode=10`)**: Handles `ADMIN_SET_SERVER`, `ADMIN_SET_TOKEN`, `ADMIN_SET_VOLUME`, and `ADMIN_RELOAD` guarded by `android.permission.DUMP`.
- **Unified Systemless Magisk module builder**: `magisk-module/lx04-muse-os/` + `scripts/build-magisk-module.sh` (`--apk` support) + `scripts/install-magisk-module.sh` packs `LX04Panel` as `/system/app/LX04Panel` with Systemless `.replace` masks for 10 bloatware dirs, disables legacy `lx04_debloat` / deduplicates `99z_lx04_services.sh`, and preserves XiaoAi, MiHome, Bluetooth, and `MiVpmService`.
- **Contract, fake-ADB & v0.2.0 regression tests**: Added `tests/check_contracts.py` (version/ES5/CSS/route/AGENTS/privacy assertions), `tests/fake_adb.py` + `tests/test_deploy_scripts.py` (6 pre-flight & zero-mutation scenarios), and `tests/test_v020_regressions.py` (briefing race, stale MP3, gadget token auth, replay fallback, security status, dead properties, restricted executor).
- **Aura Canvas borderless speaker UI, bundled OFL numeral fonts & bidirectional `/admin` sync**: Redesigned all 5 LX04 Chrome 61 views (`Desk`, `Living`, `Custom 12×6`, `Voice/Briefing`, `Control Center`) with zero card borders (`surf-pure` default, `surf-veil` optional), 22 KB total offline SIL OFL 1.1 display numeral WOFF2 subsets (`Outfit` 200/400 + `JetBrains Mono` 300), zero-emoji 1.8px linear SVG icons, seamless feathered halo mascot stage, daily temperature range bar, 3px hairline telemetry gauges, sculpted horizontal clock with breathing colon, and bidirectional `/admin` ↔ speaker sync (`aura_mood` / `aura_surf` / `aura_font` in `server.py` + `POST /api/display`) with a 1:1 WYSIWYG reactive 12×6 canvas in `/admin → 布局`. Default mood pairs day `porcelain` with night `aurora` (plus `nebula` and `dusk`).

### Security
- **Restricted `musegadget` runner (`musegadget-restricted.py`)**: Disables built-in arbitrary shell/filesystem commands (`system.run`, `file.read`, `file.write`, `device.health`) by default without modifying Meta SDK package files; registers only explicit drop-in commands (`lx04.briefing`, `lx04.panel`) and a restricted `device.guide`.
- **Loopback shared-token auth (`X-LX04-Gadget-Token`)**: Constant-time `hmac.compare_digest` verification protects both `/api/gadget/*` and voice bridge internal HTTP (`127.0.0.1:18091`), paired with `lx04-cmd` and `/etc/musegadget/lx04-gadget.token`.
- **Systemd sandboxing & `/admin` security baseline**: Documented drop-in hardening (`ProtectSystem=strict`, `InaccessiblePaths`, minimal capabilities, `nologin` service account) in `docs/03-voice-muse.md`, and exposed live `security` status badges in `/admin → 语音`.

### Fixed
- **Far-field wake accuracy & ghost wake elimination**: Disabled Meta experimental synthetic `Hey Muse` detector by default (`meta_wake_enabled: false`), added `kws_use_default_zh` toggle to trim unused default keywords, tuned far-field AGC + 1s speech energy gate in `kws_engine.py`, passed dynamic `mic_threshold` to `VoiceCall`, and switched `VoiceBridgeClient.java` from `(ch0+ch1)/2` averaging to dual-mic hysteresis selection (prevents side-angle comb filtering).
- **Briefing playback race & stale audio prevention**: Ignored late `call_ended` / `flushed` events once `muse_tts`/`edge_tts` playback has taken over; unlinked stale `{slot}.mp3` immediately on overwrite and validated `saved_at` before committing background TTS caches; logged briefing playbacks to history.
- **Realtime voice replay fallback & Admin briefing management**: `POST /api/voice/replay` now synthesizes the latest reply text when no cached MP3 exists (e.g. after a realtime `VoiceCall`); `/admin → 语音` manages all 3 briefing slots (`morning`, `evening`, `custom`) with auto-refresh, full-text expand, delete (`DELETE /api/briefing/{slot}`), and manual save/test.
- **Touchscreen button hardening (Chrome 61 ES5)**: Rebuilt `bindFastTap` with touch-identifier tracking, padded hit-test bounds, double-bind/cooldown/ghost-click guards, view-transition tap-through suppression, momentum-safe scroll auto-lock, and explicit loading/empty states for `briefing`, `voice_live`, and `↻ 重播`.
- **Voice screen mascot video visibility & WebView cache reload**: Fixed `.mascot-vid { opacity: 0 }` hiding playing state videos on `#view-voice`, kept static `<img>` underneath with error fallback, aligned `time_only` centering and dark custom-background primary button contrast, added `Cache-Control: no-store` on `/` and `/admin`, and initialized `cmd_seq`/`audio_seq` monotonically across server restarts (with client seq-reset guard).
- **Long-briefing Muse voice caching & double-read prevention**: Raised `stream_tts` timeout (`35s` → `150s`, configurable via `tts_timeout_s`) so 3–5 min briefings preserve original Muse voice (`muse_tts`), tightened `lx04.briefing.json` / `RESTRICTED_GUIDE`, and added a server-side anti-interrupt guard preventing belated gadget `play` calls from cutting off an active realtime `VoiceCall`.
- **Minor cleanup**: Removed dead `noise_floor`/`last_gain` properties from `Pcm16To24` in `muse_voice_bridge.py`.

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
