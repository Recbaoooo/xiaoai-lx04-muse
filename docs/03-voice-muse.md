# 03 · 接入 Meta Muse 实时语音（可选）

> 不使用 Meta Muse 时，只需在 `/admin → 语音` 选择「仅信息面板（关闭语音）」（或保持 `data/config.json` 中 `voice.provider = "none"`），面板所有其他功能均正常运行。

---

## 架构与安全原则

```text
LX04 (:bridge) ── ws://<SERVER_IP>:8088/ws/voice ──► lx04-panel.service (FastAPI)
                                                           │
                                                           ├── 本地 sherpa-onnx 双语 KWS（低延迟唤醒）
                                                           │
                                                           └── 127.0.0.1:18089 (loopback only)
                                                                    │
                                                          lx04-muse-voice.service
                                                                    │
                                                          musegadget.service (专用低权限账户)
```

- **最小权限账户**：强烈建议为 `musegadget` 创建独立的系统用户/组（例如 `muse-svc`），仅授权运行所需的最小权限，避免直接以高权限日常账户执行远端指令。
- **Loopback 隔离**：`lx04-muse-voice.service` 仅监听 `127.0.0.1:18089`，绝不对局域网或公网暴露。
- **固定旁聊 UUID**：所有语音对话和后台文字提问默认复用 `voice.thread_id` 指定的旁聊会话（首次启动自动生成随机 UUID，可在后台随时「新建旁聊」）。

---

## 部署步骤

1. **安装官方 Meta Muse Linux Device SDK (`musegadget`)** 到 `/opt/musegadget/venv/`，按上游文档完成设备配对并启动 `musegadget.service`。
2. **下载本地双语唤醒词模型**：
   ```bash
   ./scripts/download-models.sh
   ```
3. **部署语音桥服务**：
   ```bash
   sudo cp homelab-panel/muse_voice_bridge.py /opt/musegadget/lx04_voice_bridge.py
   sudo chown root:root /opt/musegadget/lx04_voice_bridge.py
   sudo chmod 0644 /opt/musegadget/lx04_voice_bridge.py
   ```
   创建 `/etc/systemd/system/lx04-muse-voice.service`：
   ```ini
   [Unit]
   Description=LX04 Realtime Muse Voice & Wake Word Bridge (loopback only)
   Wants=network-online.target musegadget.service
   After=network-online.target musegadget.service

   [Service]
   Environment=PYTHONUNBUFFERED=1
   ExecStart=/opt/musegadget/venv/bin/python /opt/musegadget/lx04_voice_bridge.py
   Restart=always
   RestartSec=3
   TimeoutStopSec=8

   [Install]
   WantedBy=multi-user.target
   ```
   启动并设为开机自启：
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now lx04-muse-voice.service
   ```
4. **启用 `voice.provider = "muse"`**：
   - 在 `/admin → 语音` 切换为 **Meta Muse 实时语音**；
   - 如果 `musegadget` 使用了独立用户组，请在 `data/config.json` 中设置 `voice.muse_run_group`（例如 `"muse-svc"`），或通过环境变量 `MUSE_RUN_GROUP` 传入；
   - 如需自定义中文唤醒词（例如你自己的宠物/助手名），在 `/admin → 语音` 的「自定义中文唤醒词」中按 `sherpa-onnx` 声韵拼音格式添加（如 `n ǐ h ǎo x iǎo m āo` / `你好小猫`），保存即热重载！

---

> **提示**：一台服务端默认对应一台 LX04 音箱（`lx04-muse-voice.service` 为单设备连接设计）。可选在服务端设置 `LX04_API_TOKEN` 环境变量以保护 `/ws/voice` 握手（服务端使用恒定时间比对，并在启动日志与 `/admin` 顶部展示鉴权状态）；设置后请同步执行 `./scripts/deploy-lx04.sh --server http://<服务器IP>:8088 --voice-token <TOKEN>` 将同一令牌写入音箱 `voice_token.conf`。

## 与原生小爱同学共存

本方案**不劫持** `MiVpmService`：
- 叫「小爱同学」→ 原生小爱正常作答（米家、闹钟、音乐等不受影响）；
- 叫「嘿缪斯 / Hey Muse / 你的自定义唤醒词」→ 直接进入 Meta Muse 实时语音对话。
