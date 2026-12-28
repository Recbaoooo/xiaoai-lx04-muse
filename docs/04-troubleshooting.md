# 04 · 常见问题与故障排查

## 1. Wi-Fi ADB 与静态 IP

- **显式开启（Opt-in）**：Wi-Fi ADB 会在局域网 `TCP:5555` 暴露**免认证 root shell**，因此默认关闭。只有运行 `./scripts/deploy-lx04.sh --wifi-adb`（创建 `/data/adb/lx04/wifi_adb.enable`）且设备未插 PC USB（`USB_STATE=DISCONNECTED`）时才会在开机后开启。
- 如需手动关闭：
  ```bash
  adb shell "rm -f /data/adb/lx04/wifi_adb.enable; setprop service.adb.tcp.port ''; stop adbd; start adbd"
  ```
- 开启时强烈建议在路由器中给 LX04 绑定**静态 DHCP IP**：
  ```bash
  adb connect <LX04_IP>:5555
  adb -s <LX04_IP>:5555 shell id
  ```

## 2. 音箱屏幕空白 / 连不上服务端

1. 确认服务器 `8088` 端口放行局域网访问且服务处于运行状态：`systemctl --user status lx04-panel.service`；
2. 检查 APK 中配置的服务器地址是否正确，可随时重新注入：
   ```bash
   adb shell am start -n com.lx04.homelabpanel/.MainActivity --es server_url http://<服务器IP>:8088
   ```
3. 查看设备端日志：
   ```bash
   adb logcat -s LX04Panel LX04Service LX04Voice
   ```

## 3. Chrome 61 WebView 开发注意事项

LX04 原厂系统 WebView 为 **Chrome 61.0.3163.98**：
- `homelab-panel/static/app.js` 必须保持严格 **ES5**（不使用 `let`/`const`/箭头函数/模板字符串/可选链）；
- 页面使用 `<meta name="viewport" content="width=800">` 实现原生 `800×480` 映射，避免 CSS `transform: scale` 导致触控偏移。

## 4. 恢复原厂桌面或回滚系统

- 临时打开原厂桌面/时钟：在音箱「详情」页点击 **原厂桌面** 或 **原厂时钟**；
- 恢复被停用的 10 个预装包并移除防 OTA 模块：
  ```bash
  ./unlock-adb/restore_debloat.sh --remove-module
  ```
- 紧急刷回原厂 `boot`（可选同时回滚 `seccfg` 恢复上锁）：
  ```bash
  ./unlock-adb/.venv-mtk/bin/python unlock-adb/restore_stock.py --slot a [--restore-seccfg]
  ```

## 5. 没有上传动画视频怎么办？

无需准备任何视频。只使用默认「极光灵球」「桌面小机器人」或上传一张静态头像时，音箱前端会自动在聆听 / 思考 / 回答状态叠加 CSS 呼吸光晕动效。

## 6. KWS 唤醒不灵敏或误唤醒

- 优先在 `/admin → 语音` 查看实时 **原始 RMS / 增益后 RMS**；
- 适当调高 `mic_gain`（通常 `6.0 ~ 10.0`）并将灵敏度设为 `high`；
- 确认 `homelab-panel/models/` 中已完整下载 WenetSpeech 与 GigaSpeech 模型（缺失时运行 `./scripts/download-models.sh`）。
