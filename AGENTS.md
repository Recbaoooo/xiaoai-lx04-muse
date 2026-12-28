# AGENTS.md — AI Agent Deployment & Engineering Guide

> This document is written specifically for AI coding agents (**Claude Code, Antigravity, Codex, Cursor, Gemini CLI**, etc.) helping a user deploy, customize, or maintain **xiaoai-lx04-muse** on a Xiaomi XiaoAI Touchscreen Speaker **LX04 (`mi_lx04`, MT8167S, Android 8.1)**.

---

## 1. Safety Guardrails (Hard Rules — Always Follow)

1. **NEVER flash without a verified stock backup**:
   - Before running `unlock-adb/04_flash_unlock.py`, verify `unlock-adb/backups/stock_critical/manifest.json` exists and passes verification for ALL 5+ critical partitions (`boot_<slot>` == `16,777,216` bytes, `seccfg`, `nvram`, `proinfo`, `para` all non-empty).
   - Before flashing, verify `unlock-adb/03_patch_boot.py` printed **`ALL SAFETY CHECKS PASSED`** and generated `build/boot_magisk_adb_v4.json` matching the target `--slot` and image SHA256. (`04_flash_unlock.py` now hard-enforces both manifests unless `--force` is passed.)
   - Warn the user: **LX04 has no battery — never unplug power or USB during flashing.**
2. **Clearly hand off physical steps to the human user** — never pretend you performed them:
   - Unplugging power adapter, holding **Volume +** while plugging USB to enter BROM (`0E8D:0003`);
   - Unplugging USB for 3 seconds to clear stale `PID_2001` handles;
   - Setting a static DHCP IP lease for LX04 on the user's router;
   - Meta Muse account login / OAuth / SDK pairing (optional).
3. **Never commit or leak private data**:
   - Keep `data/`, `unlock-adb/backups/`, `unlock-adb/build/`, `*.tar.gz`, `*.bin`, `*.img`, `*.keystore`, `*adbkey*`, and `.env*` gitignored.
   - Never print tokens, private keys, Wi-Fi passwords, or real WAN IPs.
4. **Security — LAN Only & Wi-Fi ADB Opt-In**:
   - `/admin` and `/api/*` have **no authentication by default** (optional `LX04_API_TOKEN` protects `/ws/voice`, paired with `deploy-lx04.sh --voice-token <TOKEN>`). Never expose port `8088` directly to the public internet.
   - **IMPORTANT (Docker bypasses `ufw`)**: On Linux, Docker published ports (`-p 8088:8088`) bypass `ufw` `INPUT` rules. Bind explicitly to your LAN IP (`192.168.1.10:8088:8088`) or filter in `DOCKER-USER` iptables chain.
   - **Wi-Fi ADB is opt-in only** (`--wifi-adb` creates `/data/adb/lx04/wifi_adb.enable`). It exposes an **unauthenticated root shell on TCP:5555** on the LAN — only enable it on trusted networks.
   - Keep `lx04-muse-voice.service` strictly loopback-only (`127.0.0.1:18089`).

---

## 2. Pre-Flight User Intake (Ask First Before Running Commands)

Ask the user these **5 quick questions** before executing any deployment track:

1. **LX04 current state**: Unmodified stock (`locked`) / already has USB root ADB / already on Wi-Fi ADB?
2. **Server host**: Linux Homelab (recommended — supports Meta Muse voice + systemd monitoring + KWS) **or** Docker / NAS (panel-only mode)?
3. **Voice assistant**: Enable **Meta Muse realtime voice** (`voice.provider = "muse"`) **or** pure smart display only (`"none"`)?
4. **Personalization**:
   - Weather city & coordinates (`lat`, `lon`);
   - Assistant display name (default `"Muse"`) & avatar (built-in `orb` / `bot` or custom upload);
   - Optional OpenWrt router SSH host alias (leave blank to disable SSH telemetry);
   - Optional `systemd` services to monitor on the Homelab host.
5. **Unlock PC OS** (only if LX04 is still locked): Linux / Ubuntu **or** Windows 11?

---

## 3. Automated Deployment Playbooks

### Track A: Unlock Stock LX04 & Get Root ADB (`unlock-adb/`)

Only run if LX04 is still stock (no root ADB). Reference: `docs/01-unlock-and-adb.md`.

1. **Setup environment**:
   - Linux: `./unlock-adb/01_setup_env.sh`
   - Windows: `.\unlock-adb\01_setup_env.ps1` (guide user to install **UsbDk v1.0.22 x64** and `magiskboot.exe`)
   - Ask the user to place official `Magisk-v27.0.apk` into `unlock-adb/tools/`.
2. **Backup critical stock partitions** (tell user to unplug power, hold **Vol +**, plug USB):
   ```bash
   ./unlock-adb/.venv-mtk/bin/python unlock-adb/02_backup_brom.py
   ```
   - **Critical `mtkclient` pitfalls already handled by the script**:
     - For single subcommands (`rl`, `w`, `printgpt`), `--noreconnect` MUST go **after** the subcommand.
     - For `multi`, `--noreconnect` MUST go **before** `multi`.
     - If `Handshake failed` loops, a stale `PID_2001` handle is active — tell the user to unplug USB for 3 seconds before restarting.
   - Check the detected active A/B slot (`_a` or `_b`) and remind the user to copy `unlock-adb/backups/stock_critical/` offline.
3. **Offline patch `boot_<slot>` (Magisk v27.0 + promptless root ADB v4)**:
   ```bash
   python3 unlock-adb/03_patch_boot.py --slot <a|b> --magisk-apk unlock-adb/tools/Magisk-v27.0.apk
   ```
   - Stop immediately if `03_patch_boot.py` fails any safety check or does not print `ALL SAFETY CHECKS PASSED`.
4. **Unlock `seccfg` & flash**:
   ```bash
   ./unlock-adb/.venv-mtk/bin/python unlock-adb/04_flash_unlock.py --slot <a|b>
   ```
   - Tell user: ~5 seconds of `Orange State` on first boot is normal. If the screen stays black after flashing, unplug and replug USB (without holding buttons).
   - Verify root ADB: `adb shell id` must contain `uid=0(root)`.
   - Emergency rollback: `./unlock-adb/.venv-mtk/bin/python unlock-adb/restore_stock.py --slot <a|b>`.
5. **Initialize Magisk runtime & reversible debloat (blocks OTA)**:
   - Linux: `./unlock-adb/05_debloat_and_magisk.sh unlock-adb/tools/Magisk-v27.0.apk`
   - Windows: `.\unlock-adb\05_debloat_and_magisk.ps1 -MagiskApk .\unlock-adb\tools\Magisk-v27.0.apk`
   - Both scripts verify `uid=0(root)`, validate all 13 Magisk APK components, confirm `com.xiaomi.micovoip` & `com.xiaomi.mico.romupdate` are gone, and verify `com.xiaomi.micolauncher`, `com.xiaomi.smarthome`, `com.xiaomi.mico.mqtt.service.application`, `com.android.bluetooth`, and `MiVpmService` remain running.
   - Rollback: `./unlock-adb/restore_debloat.sh [--remove-module]` (Windows: `.\unlock-adb\restore_debloat.ps1 [-RemoveModule]`).

---

### Track B: Deploy the Server

- **Option 1 — Linux / Ubuntu Homelab (Recommended, full features)**:
  ```bash
  # Pure panel:
  ./scripts/install-server.sh
  # Or with local bilingual sherpa-onnx KWS wake-word models:
  ./scripts/install-server.sh --with-models
  ```
- **Option 2 — Docker (Panel-only mode, NAS-friendly)**:
  ```bash
  docker compose up -d
  ```
  *(Bind `ports:` to your LAN IP like `"192.168.1.10:8088:8088"` — Docker bypasses `ufw`!)*
- **Verify server health**:
  ```bash
  curl -s http://127.0.0.1:8088/api/dashboard | python3 -m json.tool | head -n 40
  curl -I http://127.0.0.1:8088/admin
  ```
- **Recommend LAN-only firewall** (replace subnet with user's actual LAN):
  ```bash
  sudo ufw allow from <LAN_CIDR> to any port 8088 proto tcp
  ```
- **Personalize**: Update `data/config.json` (or guide the user to `http://<SERVER_IP>:8088/admin`) with weather city/coordinates, assistant `mascot.name`, avatar/videos, `network.router_ssh_host` (optional), and `homelab.services`.

---

### Track C: Optional Meta Muse Realtime Voice

Skip this track if the user chose pure panel mode (`voice.provider = "none"`). Reference: `docs/03-voice-muse.md`.

1. Have the user install and pair the official **Meta Muse Linux Device SDK (`musegadget`)** into `/opt/musegadget/venv/` under a **dedicated least-privilege system account/group** (e.g., `muse-svc`), and start `musegadget.service`.
2. Ensure local KWS models are present: `./scripts/download-models.sh`.
3. Install the loopback-only bridge service (`127.0.0.1:18089`):
   ```bash
   sudo cp homelab-panel/muse_voice_bridge.py /opt/musegadget/lx04_voice_bridge.py
   sudo chown root:root /opt/musegadget/lx04_voice_bridge.py
   sudo chmod 0644 /opt/musegadget/lx04_voice_bridge.py
   ```
   Create `/etc/systemd/system/lx04-muse-voice.service` per `docs/03-voice-muse.md`, then run:
   ```bash
   sudo systemctl daemon-reload && sudo systemctl enable --now lx04-muse-voice.service
   ```
4. Set `voice.provider = "muse"` and (if using a dedicated group) `voice.muse_run_group = "<GROUP>"` in `data/config.json`, then run `systemctl --user restart lx04-panel.service`.
5. **Tuning tips**:
   - Far-field wake uses adaptive noise-floor AGC (`kws_engine.py` + `muse_voice_bridge.py`). Raise `mic_gain` (`6.0`–`12.0`) and set `wake_sensitivity: "high"` if far-field wakes miss.
   - If Muse replies sound quieter than native XiaoAi, adjust `voice.playback_gain` (`1.0`–`5.0`, default `2.6`, soft-knee limited) in `/admin → 语音`.
   - To add custom Chinese wake words, add `{pinyin, label}` entries to `voice.kws_zh_extra` (or via `/admin → 语音`).
   - Note: `musegadget` SDK has **no** silent/no-notify flag for side-chat messages. Tell the user to mute that single dedicated side-chat thread inside the Muse App/Web UI if they don't want duplicate notifications.

---

### Track D: Deploy APK & Watchdogs to LX04

1. **Get the APK**:
   - **Preferred (no Android SDK needed)**: Download the latest prebuilt generic `lx04-panel-v*.apk` from `https://github.com/Recbaoooo/xiaoai-lx04-muse/releases/latest`.
   - **Or build from source on Ubuntu**:
     ```bash
     sudo apt-get install -y openjdk-17-jdk aapt zipalign apksigner dalvik-exchange android-sdk-platform-23
     ./lx04-shell/build.sh
     ```
2. **Deploy in one command** (works over USB ADB or Wi-Fi ADB):
   ```bash
   ./scripts/deploy-lx04.sh --server http://<SERVER_LAN_IP>:8088 [--adb <SERIAL_OR_IP>] [--apk <PATH>] [--wifi-adb] [--voice-token <TOKEN>]
   ```
3. **Verify on real hardware**:
   ```bash
   adb -s <TARGET> logcat -d -s LX04Panel LX04Service LX04Voice LX04Config
   adb -s <TARGET> exec-out screencap -p > /tmp/lx04_verify.png
   ```
   Confirm `Saved server_url from intent`, `WebSocket connected`, `AudioRecord capture started` (3-ch), and visually inspect `/tmp/lx04_verify.png` if image viewing is available. Remind the user to bind a static DHCP IP on their router for reliable Wi-Fi ADB.

---

## 4. Codebase & Modification Constraints

If the user asks you to customize or extend the code, strictly respect these invariants:

- **Chrome 61 WebView ES5 rule**: `homelab-panel/static/app.js` MUST remain strict ES5 (`var`, `function`, no `let`/`const`, no arrow functions, no template literals, no optional chaining). Always render dynamic text via `setText()` (`textContent`) or `escapeHtml()`.
- **Cross-process APK config**: `MainActivity` and `PanelBridgeService` (`android:process=":bridge"`) MUST share settings through `ServerConfig.java` (`getFilesDir()/server.conf`) + `ACTION_RELOAD_CONFIG` Intent — never `SharedPreferences`.
- **FastAPI route precedence**: Keep `/media/*` and `/static/assets/*` compatibility routes registered **before** `app.mount("/static", StaticFiles(...))`.
- **CLI injection hardening**: Keep leading-alphanumeric regex validation and `--` option terminators on `systemctl`, `ping`, and `ssh`; keep strict UUID validation + `shlex.quote` on `sg` (`sg` itself does not accept `--`).
- **Admin UI rebuild**: After editing `homelab-panel/admin-web/src/`, run `cd homelab-panel/admin-web && npm run build` (outputs to `homelab-panel/static/admin/`).
- **Versioning**: Follow **SemVer** in `VERSION` and `CHANGELOG.md`. Only bump `android:versionCode` in `lx04-shell/AndroidManifest.xml` when `lx04-shell/` changes.
- **Before any public push**: Run a privacy scan over `git ls-files` to ensure zero personal IPs, MACs, serials, keys, paths, or custom data leaked.
