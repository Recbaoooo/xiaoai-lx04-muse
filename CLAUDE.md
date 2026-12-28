# CLAUDE.md

Read and follow [AGENTS.md](AGENTS.md) before running commands or editing code in this repository.

Key reminders:
- Never flash `boot` (`unlock-adb/04_flash_unlock.py`) without a verified stock backup and all 5 checks from `03_patch_boot.py` passing.
- Ask the 5 pre-flight intake questions in `AGENTS.md` before deploying.
- Keep `homelab-panel/static/app.js` strict ES5 (LX04 Chrome 61 WebView) and use `setText()` / `escapeHtml()`.
- Never commit `data/`, `backups/`, `*.bin`, `*.img`, `*.keystore`, `*adbkey*`, or credentials.
- `/admin` has no auth by default — LAN only (`8088/tcp`).
