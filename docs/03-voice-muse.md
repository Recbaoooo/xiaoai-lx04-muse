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

## 进阶：Muse 原声、晨报/晚报按需点播与反向控屏（`v0.2.0`）

`lx04_voice_bridge.py` 同时在严格回环端口 `127.0.0.1:18091` 提供内部 Muse TTS 接口（复用官方 SDK `stream_tts`，失败自动回退 `edge-tts`）。

### 1. 注册 `musegadget` 自定义命令（`lx04.briefing` / `lx04.panel`）

```bash
sudo install -d -m 0755 /opt/musegadget/bin /etc/musegadget/commands.d
sudo install -m 0755 -o root -g root homelab-panel/muse-commands/lx04-cmd /opt/musegadget/bin/lx04-cmd
sudo install -m 0755 -o root -g root homelab-panel/muse-commands/musegadget-restricted.py /opt/musegadget/bin/musegadget-restricted.py
sudo install -m 0644 -o root -g root homelab-panel/muse-commands/lx04.briefing.json /etc/musegadget/commands.d/lx04.briefing.json
sudo install -m 0644 -o root -g root homelab-panel/muse-commands/lx04.panel.json /etc/musegadget/commands.d/lx04.panel.json
sudo systemctl restart musegadget.service
```

### 2. 安全收紧（推荐）：禁用内置通用 Shell / 文件命令并加固服务

`musegadget` 默认会向云端注册 `system.run`、`file.read`、`file.write` 和 `device.health`。如果你只希望 Muse 调用白名单音箱命令（`lx04.briefing` / `lx04.panel`），可使用仓库提供的受限启动器（**不修改** Meta SDK 包内文件，升级 SDK 也不受影响）：

1. **生成回环共享令牌**（可选但推荐，`/api/gadget/*` 将要求 `X-LX04-Gadget-Token` 恒定时间校验）：
   ```bash
   sudo python3 -c 'import secrets, pathlib; pathlib.Path("/etc/musegadget/lx04-gadget.token").write_text(secrets.token_hex(32) + "\n")'
   sudo chown <panel-user>:<muse-group> /etc/musegadget/lx04-gadget.token
   sudo chmod 0640 /etc/musegadget/lx04-gadget.token
   ```
   *(若无需修改，也可改为通过环境变量 `LX04_GADGET_TOKEN` 或 `LX04_GADGET_TOKEN_FILE` 指定。)*

2. **为 `musegadget.service` 添加 drop-in 覆盖**（`/etc/systemd/system/musegadget.service.d/10-lx04-restrict.conf`）：
   ```ini
   [Service]
   ExecStart=
   ExecStart=/opt/musegadget/venv/bin/python /opt/musegadget/bin/musegadget-restricted.py
   Environment=MUSEGADGET_ALLOW_BUILTINS=
   ProtectSystem=strict
   ReadWritePaths=/var/lib/musegadget /run/musegadget
   InaccessiblePaths=/root
   PrivateTmp=yes
   ProtectKernelTunables=yes
   ProtectKernelModules=yes
   ProtectControlGroups=yes
   RestrictSUIDSGID=yes
   LockPersonality=yes
   CapabilityBoundingSet=CAP_SETUID CAP_SETGID CAP_CHOWN CAP_DAC_READ_SEARCH CAP_KILL
   ```
   *(如需额外隔离面板宿主用户的家目录，可按需在 `InaccessiblePaths=` 中加上对应路径；**不要**直接设 `ProtectHome=yes`，以免 `<muse-user>` 的家目录作为 `cwd` 无法访问。)*

3. **为 `lx04-muse-voice.service` 添加 drop-in 加固**（`/etc/systemd/system/lx04-muse-voice.service.d/10-hardening.conf`）：
   ```ini
   [Service]
   NoNewPrivileges=yes
   PrivateTmp=yes
   ProtectSystem=strict
   ReadOnlyPaths=/opt/musegadget /var/lib/musegadget
   ProtectHome=yes
   ProtectKernelTunables=yes
   ProtectKernelModules=yes
   ProtectControlGroups=yes
   RestrictSUIDSGID=yes
   LockPersonality=yes
   SupplementaryGroups=<muse-group>
   CapabilityBoundingSet=
   AmbientCapabilities=
   ```
   *(补充 `SupplementaryGroups=<muse-group>` 可在保持零 Linux Capabilities 的前提下，让语音桥以组权限只读 `/etc/musegadget/lx04-gadget.token`。)*

4. **收紧账户与本地数据目录**：
   ```bash
   sudo usermod -s /usr/sbin/nologin <muse-user>
   chmod 0750 data
   sudo systemctl daemon-reload
   sudo systemctl restart musegadget.service lx04-muse-voice.service
   systemctl --user restart lx04-panel.service
   ```

如需临时恢复某个内置命令，只需在 `MUSEGADGET_ALLOW_BUILTINS=` 中填入逗号分隔的命令名（如 `device.health`）并重启 `musegadget.service`；彻底回滚则删除 `10-lx04-restrict.conf` 后 `daemon-reload` 并重启。

### 3. 让现有定时晨报/晚报「静默缓存 + 呼叫点播」

在你现有的 Muse 定时晨报 / 晚报任务提示词末尾追加一句话：

- **晨报**：`生成完晨报后，顺手调用音箱命令 lx04.briefing（action="save", slot="morning", title="今早晨报", text=晨报全文, message_id=如可取得则填入, speak=false）静默缓存，不要自动播放。`
- **晚报**：将 `slot` 改为 `"evening"`、`title` 改为 `"今晚晚报"`。

完成后即可随时对音箱说 **`你好缪斯，念一下今早的晨报`**（或点击自定义布局中的「晨报」按钮），秒开可滑动阅读页并优先播放 **Muse 原声**。

## 与原生小爱同学共存

本方案**不劫持** `MiVpmService`：
- 叫「小爱同学」→ 原生小爱正常作答（米家、闹钟、音乐等不受影响）；
- 叫「嘿缪斯 / Hey Muse / 你的自定义唤醒词」→ 直接进入 Meta Muse 实时语音对话。
