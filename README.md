# xiaoai-lx04-muse

将一台小米小爱触屏音箱 **LX04 (`mi_lx04`)** 改造成 **24/7 Homelab 智能桌面副屏 + Meta Muse 实时语音助手** —— 完整保留原生小爱远场唤醒、米家智能家居与蓝牙音箱。

> **English Overview:** Turn a Xiaomi XiaoAI Touchscreen Speaker **LX04 (`mi_lx04`, MT8167S, Android 8.1)** into a 24/7 Homelab smart display & optional **Meta Muse** realtime voice assistant while keeping native XiaoAi, MiHome, Bluetooth Mesh, and Bluetooth speaker features intact. Includes a step-by-step **BROM backup → Magisk v27 offline patch → promptless root ADB** toolkit (`unlock-adb/`), a **zero-code Apple Liquid Glass `/admin` console** with a 12×6 drag-and-drop layout editor and custom mascot/background uploads, **Chrome 61 ES5 speaker UI**, a **generic runtime-configurable APK**, Docker support for panel-only mode, and bilingual local `sherpa-onnx` wake words.

> **⚠️ 安全提示（LAN Only）**：
> - 管理后台 `/admin` 与 API **默认无密码鉴权**（可选通过 `LX04_API_TOKEN` 环境变量保护 `/ws/voice`）。**切勿将 `8088` 端口直接暴露到公网！**
> - **Docker 部署注意**：Linux 下 Docker 发布端口（`-p 8088:8088`）会**绕过 `ufw` 的 `INPUT` 规则**！请将 `docker-compose.yml` 改为绑定局域网网卡 IP（例如 `"192.168.1.10:8088:8088"`）或在 `DOCKER-USER` 链过滤。
> - **Wi-Fi ADB 风险**：`--wifi-adb` 会在局域网 `TCP:5555` 开启**免认证 root shell**，默认改为显式 opt-in，仅限可信内网使用。
> - **常见问题与救砖说明**：见 [docs/04-troubleshooting.md](docs/04-troubleshooting.md)。

---

## 效果预览

| 音箱端面板（`800×480` · 原生适配 Chrome 61） | Liquid Glass 管理后台（`/admin`） |
| --- | --- |
| ![LX04 Panel Preview](docs/images/panel-preview.png) | ![Admin Console Preview](docs/images/admin-preview.png) |

---

## 核心特性

- **完整闭环**：内置从零开始的 **BROM 原厂备份 → Magisk v27 离线修补 → 免弹窗 Root ADB → 无侵入精简防 OTA** 分步工具箱（`unlock-adb/`）。
- **零改代码个性化**：Apple Liquid Glass 风格 `/admin` 控制台支持：
  - **Aura Canvas 无界融底视觉语言与 12×6 实时画布**：内置 22 KB 离线 SIL OFL 1.1 数字字体（`Outfit` 200/400 + `JetBrains Mono` 300）、4 套径向光场氛围（默认昼瓷白 / 夜极光）与 `纯无界 / 极淡雾面` 质感，11 种小组件自由拖拽缩放，`/admin` 与音箱端双向实时同步；
  - **助手昵称、形象与昼夜状态动画自定义**（内置「极光灵球」与「桌面小机器人」开源预设，支持上传日间/夜间头像与可选 MP4 状态视频，深色主题自动切换）；
  - **自定义中英文唤醒词、Quick Actions 与简报管理**：在 `/admin → 总览` 与 `语音` 页管理 **晨报/晚报/自定义简报缓存**（静默预缓存 + 呼叫按需点播，优先 Muse 原声），支持 **Quick Actions 开关、自定义短语规则与一键真机测试**（含硬件音量 `volume_up/down/set/get` 与 Aura 切换）；
  - **可选软路由 SSH 遥测、自定义 systemd 服务监控与安全收紧状态灯**（没有 OpenWrt 也能零报错使用）。
- **纯面板 / Muse 实时语音双模式**：没有 Meta Muse 账号也能直接跑时钟 + 天气 + Homelab 监控 + 米家入口；配置 Muse 后即可开启双语本地唤醒（`sherpa-onnx`）、低延迟实时语音对话、**Muse 原声 `stream_tts`**、可滑动长文本语音页（支持打断、字号切换与重播）及受限命令模式（`musegadget-restricted.py` 禁用默认 Shell/文件命令，仅开放 `lx04.*`）。
- **免编译通用 APK + Systemless Magisk 模块**：通用壳 `lx04-panel.apk` 支持运行时配置服务器地址与 `DUMP` 权限 `AdminCommandReceiver`，悬浮返回球自动同步自定义头像；另提供 `scripts/build-magisk-module.sh` 一键打包一体化 Systemless 模块（`/system/app/LX04Panel` + 精简屏蔽）。
- **专为老 WebView 优化**：前端采用严格 ES5，原生适配 LX04 Chrome 61 `800×480` 触控屏（防连击、防穿透、防漂移触摸逻辑 + 滑动自动锁定阅读）。

---

## 目录结构

```text
xiaoai-lx04-muse/
├── unlock-adb/        # 前期解锁拿 Root ADB 工具箱（BROM 备份/修补/刷入/回滚/Magisk 精简）
├── homelab-panel/     # FastAPI 后端 + ES5 音箱前端 + React Liquid Glass 管理台 + muse-commands/
├── lx04-shell/        # 音箱端轻量 APK 壳（含 DUMP 权限 AdminCommandReceiver + build.sh）
├── magisk-module/     # 一体化 Systemless Magisk 模块（LX04Panel + 10 个预装屏蔽）
├── device-scripts/    # 音箱端开机守护、精简恢复与智能 Wi-Fi ADB 脚本
├── scripts/           # 服务端安装、模型下载、音箱部署与 Magisk 模块打包脚本
├── tests/             # 契约/隐私检查、fake_adb 部署脚本测试与 v0.2.0 回归测试
├── docs/              # 分阶段详细图文教程、预览图与故障排查
├── Dockerfile         # 纯面板模式 Docker 镜像（轻量依赖，不含 sherpa-onnx）
├── docker-compose.yml # 30 秒拉起纯信息面板
└── data/              # [.gitignore] 运行时个人数据：config.json、mascot/、backgrounds/、history.json
```

---

## 🤖 使用 AI Agent 一键部署（推荐）

本仓库内置专为 AI Agent 编写的部署与安全规范文档 [AGENTS.md](AGENTS.md)（以及 Claude Code 入口 [CLAUDE.md](CLAUDE.md)）。用 **Claude Code / Antigravity / Codex / Cursor / Gemini CLI** 打开仓库目录后，直接发送：

> 请阅读 `AGENTS.md`，先问我必要的部署参数，再一步步帮我把 xiaoai-lx04-muse 部署到我的环境和 LX04 音箱上。

Agent 会自动区分「可自动执行的命令」与「需要你动手的物理步骤（按住音量+插 USB 等）」，并强制执行刷前 5 项安全校验。

---

## 快速开始（3 步闭环）

### 第 1 步：获取 LX04 Root ADB 与精简防 OTA

> **⚠️ 风险提示**：刷机涉及引导分区操作。请务必在步骤 2 中完整备份原厂关键分区并离线保存（尤其是 `nvram`、`proinfo`、`seccfg`、`boot_a/b`）。详细踩坑与原理见 [docs/01-unlock-and-adb.md](docs/01-unlock-and-adb.md)。

```bash
cd unlock-adb
python3 run_wizard.py
```

向导将引导你依次完成：
1. 环境准备（`01_setup_env.sh` / `01_setup_env.ps1`）
2. BROM 备份原厂关键分区（`02_backup_brom.py`，自动规避 `--noreconnect` 坑）
3. 离线修补 `boot` + **5 项刷前强制校验**（`03_patch_boot.py`）
4. 解锁 `seccfg` 并刷入修补镜像（`04_flash_unlock.py`；附 `restore_stock.py` 紧急回滚）
5. 补齐 Magisk 运行环境并无侵入屏蔽常驻 `MicoVoip` / `MicoRomUpdate`（`05_debloat_and_magisk.sh`）

### 第 2 步：部署服务端

#### 方式 A：Linux / Ubuntu Homelab 一键安装（推荐，支持完整 Muse 语音与 systemd 监控）
```bash
# 纯面板模式
./scripts/install-server.sh

# 启用本地双语唤醒词（自动下载 sherpa-onnx 3.3M int8 模型）
./scripts/install-server.sh --with-models
```

#### 方式 B：Docker 一键体验（纯信息面板模式）
```bash
docker compose up -d
```

启动后访问 `http://<服务器IP>:8088/admin` 即可自定义布局、上传形象与背景、设置天气城市和监控服务。详见 [docs/02-server-deploy.md](docs/02-server-deploy.md)。

### 第 3 步：一键部署到 LX04 音箱

```bash
# 可直接从 GitHub Releases 下载预编译通用 APK，或自行编译（无需写死服务器 IP）：
./lx04-shell/build.sh

# 一键安装 APK、授权悬浮窗/保活、推送守护脚本并注入服务器地址（可选加 --wifi-adb 开启无线调试）：
./scripts/deploy-lx04.sh --server http://<服务器IP>:8088 --wifi-adb
```

---

## 接入 Meta Muse 实时语音（可选）

详见 [docs/03-voice-muse.md](docs/03-voice-muse.md)。核心安全原则：
- 建议为 `musegadget` 创建低权限专用系统账户；
- `lx04-muse-voice.service` 仅监听 `127.0.0.1:18089`（loopback-only），由面板服务代理 WebSocket；
- 支持后台自由增删自定义中文唤醒词并热重载。

---

## 数据流向说明（Privacy / Egress）

服务端仅在启用对应功能时访问以下外部服务：
- **Open-Meteo API**：发送配置的天气城市经纬度（`lat`/`lon`），获取实时天气与空气质量；
- **微软 `edge-tts`**：仅在后台文字提问/试听/思考过渡语时发送对应文本进行语音合成；
- **公网连通性 Ping**：默认探测 `223.5.5.5` / `114.114.114.114`（可在后台或 `config.json` 自定义）；
- **Meta Muse**（仅开启 `voice.provider = "muse"` 时）：通过官方 `musegadget` SDK 发送语音/文本；
- **本地双语唤醒（`sherpa-onnx`）**：完全在你的 Homelab 本机离线运行，**待机音频不出局域网**。

---

## 版本号规范（Versioning Rules）

本项目以根目录 [VERSION](VERSION) 为单一版本真源，遵循 **Semantic Versioning (`vMAJOR.MINOR.PATCH`)**，变更历史见 [CHANGELOG.md](CHANGELOG.md)：

- **早期迭代期（`0.y.z`，当前 `v0.2.0`）**：
  - **`PATCH`（`0.1.x`）**：Bug 修复、安全加固、文档完善、音频 DSP 或 UI 微调（完全向后兼容 `data/config.json` 与现有 APK）。
  - **`MINOR`（`0.x.0`）**：新增小组件、后台新功能、脚本扩展、或新增 APK / API 能力（配置字段自动向后兼容迁移）。
  - **`MAJOR`（`1.0.0` 及以后）**：经多设备长期验证稳定后升为 `v1.0.0`；此后仅在破坏性协议/配置架构变更时递增主版本号。
- **发版同步约定**：每次发版同步更新 `VERSION`、`CHANGELOG.md`、`homelab-panel/server.py`、`homelab-panel/admin-web/package.json`；当 `lx04-shell/` 有改动时同步更新 `AndroidManifest.xml`（`versionName` 与 Tag 一致，`versionCode` 严格单调递增，当前为 `10`）。

---

## 开源许可与合规声明

- 本项目代码采用 [MIT License](LICENSE) 开源。
- 仓库**不包含**任何小米原厂固件分区、`Magisk.apk`、`adbkey` 或第三方闭源二进制；所有工具与固件均由用户在本机从官方渠道获取并离线处理。
- 默认形象（「极光灵球」「桌面小机器人」）均为本项目原创生成，欢迎替换为你自己的形象或宠物照片。
