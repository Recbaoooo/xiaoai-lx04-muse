# 02 · 服务端部署与后台个性化指南

## 方式 A：Linux / Ubuntu Homelab 一键安装（推荐）

支持完整功能（12×6 自由布局、自定义形象/背景、本地 `sherpa-onnx` 唤醒词、Meta Muse 语音、宿主机 systemd 服务监控、可选路由器 SSH 遥测）：

```bash
# 仅信息面板（后续可随时加装模型）
./scripts/install-server.sh

# 同时下载中英文离线唤醒词模型
./scripts/install-server.sh --with-models
```

> **运行前提**：需要 **Python ≥ 3.10**；本服务状态保存在进程内存中，**必须以单 worker 运行**（禁止给 `uvicorn` 加 `--workers`）。

默认监听 `0.0.0.0:8088`，**Homelab 裸机/systemd 模式**请通过防火墙限制仅局域网访问（例如 `sudo ufw allow from 192.168.1.0/24 to any port 8088 proto tcp`）。

---

## 方式 B：Docker 一键部署（纯信息面板模式）

> **⚠️ 重要安全提示**：Linux 下 Docker 发布的端口（`-p 8088:8088`）**不受 `ufw` `INPUT` 规则管辖**！部署前请复制 `.env.example` 为 `.env` 并将 `LX04_PUBLISH` 绑定到你的局域网网卡 IP（例如 `LX04_PUBLISH=192.168.1.10:8088:8088`），或使用 `DOCKER-USER` iptables 规则限制来源网段。如需保护 `/ws/voice`，可在 `.env` 中设置 `LX04_API_TOKEN` 并用 `deploy-lx04.sh --voice-token <TOKEN>` 下发到音箱。

适合群晖 / 飞牛 / NAS 等仅运行 Docker 的环境：

```bash
cp .env.example .env   # 推荐：修改 LX04_PUBLISH 为宿主机局域网 IP
docker compose up -d
```

容器自动把所有个人配置、上传头像、状态视频和背景持久化挂载到 `./data/`。
> 如需接入 Meta Muse 实时语音或宿主机 systemd 服务监控，请使用方式 A。

### 依赖清单对照

| 部署模式 | 使用的依赖文件 | 是否含 `sherpa-onnx` |
|---|---|---|
| Linux 裸机纯面板（`install-server.sh`） | `homelab-panel/requirements.txt` | 否 |
| Linux 裸机含离线唤醒（`install-server.sh --with-models`） | `requirements.txt` + `requirements-kws.txt` | 是 |
| Docker 纯面板（`Dockerfile`） | `homelab-panel/requirements-docker.txt` | 否（KWS 自动停用并显示 `sherpa_onnx_not_installed`） |

---

## 管理后台 `/admin` 核心功能

浏览器访问 `http://<服务器IP>:8088/admin`（支持桌面与手机响应式，Apple Liquid Glass 浅/深双主题）：

1. **总览**：实时状态监控、切换模式/主题、动效预览、文字向助手提问。
2. **布局（12×6 自由网格）**：
   - 11 种小组件（时钟、纯时钟、纯日期、天气、助手形象、网络、Homelab、服务墙、极简状态条、自由放置快捷按钮栏、自定义文字）；
   - 拖拽移动、右下角缩放、字体缩放、多预设一键切换；
   - 每个预设独立支持自定义背景（纯色 / 渐变 / 上传图片：浏览器端裁切为 `800×480` JPEG，服务端大小上限 2.5 MB）；
3. **语音**：切换「Meta Muse 实时语音 / 仅信息面板」、调节灵敏度与增益、增删自定义中文唤醒词（声韵拼音 + 名称）、TTS 音色试听、固定旁聊 UUID。
4. **面板**：
   - 自定义助手名称（全站实时同步）；
   - 切换内置预设（「极光灵球」「桌面小机器人」）或上传自定义头像（浏览器端裁切为 `512×512`，服务端上限 4 MB 图片）与可选 3 个 MP4 状态视频（服务端上限 8 MB，不传视频时自动降级为静态图 + 呼吸光晕）；
   - 配置天气城市与经纬度；
   - **可选路由器 SSH 采集**：`router_ssh_host` 留空即自动关闭 SSH 遥测，仅显示公网延迟与本机 CPU/内存；
   - **自定义 systemd 服务监控列表**：可自由增删 `system` 或 `user` 级服务。
5. **记录**：查看最近 25 条问答记录与耗时。

---

## 部署 APK 到音箱

> **普通用户推荐直接从 GitHub Releases 下载预编译的通用 `lx04-panel.apk`**（无需安装任何 Android 编译工具）。

如需在 Ubuntu / Debian 上自行从源码编译（源码不含任何 IP）：
```bash
sudo apt-get install -y openjdk-17-jdk aapt zipalign apksigner dalvik-exchange android-sdk-platform-23
./lx04-shell/build.sh
```

安装并配置服务器地址：
```bash
# 一键安装、授权悬浮窗/白名单、推送守护脚本并注入服务器地址
./scripts/deploy-lx04.sh --server http://<服务器IP>:8088 --wifi-adb
```

> **安全说明**：`deploy-lx04.sh` 会自动通过 root ADB 写入 `server.conf` 并授予 `RECORD_AUDIO` 麦克风权限。`--wifi-adb` 会在局域网开启**免认证 root ADB（TCP:5555）**，仅在可信局域网显式开启。

如果直接安装预编译的通用 APK，首次打开会在音箱屏幕上显示服务器地址输入框（仅接受局域网 / Tailscale 地址），也可用一条 ADB 命令在首次配置前注入：
```bash
adb shell am start -n com.lx04.homelabpanel/.MainActivity --es server_url http://<服务器IP>:8088
```
