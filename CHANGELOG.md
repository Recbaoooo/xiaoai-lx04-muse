# Changelog

All notable changes to **xiaoai-lx04-muse** are documented in this file.
Versioning follows **Semantic Versioning (`vMAJOR.MINOR.PATCH`)** — see the rules in [README.md](README.md#版本号规范versioning-rules).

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
