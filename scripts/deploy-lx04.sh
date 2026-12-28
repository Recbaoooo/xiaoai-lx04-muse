#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ADB_SERIAL=""
SERVER_URL=""
APK_PATH="$REPO_DIR/lx04-shell/build/lx04-panel.apk"
WIFI_ADB_MODE="keep"
VOICE_TOKEN=""
VOICE_TOKEN_MODE="keep"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --adb) ADB_SERIAL="$2"; shift 2 ;;
    --server) SERVER_URL="$2"; shift 2 ;;
    --apk) APK_PATH="$2"; shift 2 ;;
    --wifi-adb) WIFI_ADB_MODE="enable"; shift ;;
    --no-wifi-adb) WIFI_ADB_MODE="disable"; shift ;;
    --voice-token) VOICE_TOKEN="$2"; VOICE_TOKEN_MODE="set"; shift 2 ;;
    --clear-voice-token) VOICE_TOKEN=""; VOICE_TOKEN_MODE="clear"; shift ;;
    *)
      echo "Usage: $0 --server http://LAN_IP:8088 [--adb SERIAL_OR_IP] [--apk PATH] [--wifi-adb|--no-wifi-adb] [--voice-token TOKEN|--clear-voice-token]" >&2
      exit 1
      ;;
  esac
done

if [ "$VOICE_TOKEN_MODE" = "set" ]; then
  if [ -z "$VOICE_TOKEN" ] || ! [[ "$VOICE_TOKEN" =~ ^[A-Za-z0-9._~-]+$ ]]; then
    echo "[错误] --voice-token 仅支持 ASCII 安全字符 [A-Za-z0-9._~-]（不可含空白或非 ASCII 字符）。" >&2
    exit 1
  fi
fi

if [ -z "$SERVER_URL" ]; then
  echo "[错误] 必须指定 --server http://<服务器IP>:8088" >&2
  exit 1
fi
if ! [[ "$SERVER_URL" =~ ^https?://[A-Za-z0-9._:-]+(:[0-9]+)?/?$ ]]; then
  echo "[错误] 无效的 --server 地址: $SERVER_URL（示例: http://192.168.1.10:8088）" >&2
  exit 1
fi
if [ ! -f "$APK_PATH" ]; then
  echo "[错误] 找不到 APK: $APK_PATH" >&2
  echo "可先运行 ./lx04-shell/build.sh 编译通用 APK，或从 GitHub Releases 下载。" >&2
  exit 1
fi

ADB=(adb)
if [ -n "$ADB_SERIAL" ]; then
  ADB=(adb -s "$ADB_SERIAL")
else
  DEV_CNT="$(adb devices | awk 'NR>1 && $2=="device"{c++} END{print c+0}')"
  if [ "$DEV_CNT" -ne 1 ]; then
    echo "[错误] 检测到 $DEV_CNT 台已连接 ADB 设备，请使用 --adb <SERIAL_OR_IP> 明确指定目标。" >&2
    adb devices
    exit 1
  fi
fi

NORMALIZED_URL="${SERVER_URL%/}/"

echo "=== [1/4] 安装 LX04 Muse Panel APK ==="
"${ADB[@]}" install -r "$APK_PATH"

echo "=== [2/4] 授权麦克风、悬浮窗与后台保活白名单 ==="
"${ADB[@]}" shell "pm grant com.lx04.homelabpanel android.permission.RECORD_AUDIO"
"${ADB[@]}" shell "appops set com.lx04.homelabpanel SYSTEM_ALERT_WINDOW allow"
"${ADB[@]}" shell "dumpsys deviceidle whitelist +com.lx04.homelabpanel" || echo "[警告] deviceidle 白名单设置失败"
"${ADB[@]}" shell "cmd package set-home-activity com.lx04.homelabpanel/.MainActivity" || echo "[警告] 默认 HOME 设置失败"

echo "=== [3/4] 推送开机守护脚本到 /data/adb/ ==="
"${ADB[@]}" shell "mkdir -p /data/adb/lx04 /data/adb/service.d"
"${ADB[@]}" push "$REPO_DIR/device-scripts/lx04_watchdog.sh" /data/adb/lx04/lx04_watchdog.sh >/dev/null
"${ADB[@]}" push "$REPO_DIR/device-scripts/lx04_debloat_extra.sh" /data/adb/lx04/lx04_debloat_extra.sh >/dev/null
"${ADB[@]}" push "$REPO_DIR/device-scripts/lx04_restore_extra.sh" /data/adb/lx04/lx04_restore_extra.sh >/dev/null
"${ADB[@]}" push "$REPO_DIR/device-scripts/99z_lx04_services.sh" /data/adb/service.d/99z_lx04_services.sh >/dev/null
"${ADB[@]}" shell "chmod 0755 /data/adb/lx04/*.sh /data/adb/service.d/99z_lx04_services.sh"

if [ "$WIFI_ADB_MODE" = "enable" ]; then
  echo "=== 开启 opt-in Wi-Fi ADB (警告：局域网免认证 root shell) ==="
  "${ADB[@]}" shell "touch /data/adb/lx04/wifi_adb.enable"
elif [ "$WIFI_ADB_MODE" = "disable" ]; then
  echo "=== 关闭 opt-in Wi-Fi ADB ==="
  "${ADB[@]}" shell "rm -f /data/adb/lx04/wifi_adb.enable"
fi

echo "=== [4/4] 写入 server.conf（root 权威写入）并重启面板 ==="
APP_UID="$("${ADB[@]}" shell "stat -c %u /data/data/com.lx04.homelabpanel" | tr -d '\r' | head -n 1)"
if [[ "$APP_UID" =~ ^[0-9]+$ ]]; then
  "${ADB[@]}" shell "mkdir -p /data/data/com.lx04.homelabpanel/files && printf '%s' '$NORMALIZED_URL' > /data/data/com.lx04.homelabpanel/files/server.conf && chown $APP_UID:$APP_UID /data/data/com.lx04.homelabpanel/files /data/data/com.lx04.homelabpanel/files/server.conf && chmod 0600 /data/data/com.lx04.homelabpanel/files/server.conf"
  if [ "$VOICE_TOKEN_MODE" = "set" ]; then
    echo "=== 写入 /ws/voice 访问令牌到 voice_token.conf（不回显内容）==="
    printf '%s' "$VOICE_TOKEN" | "${ADB[@]}" shell "cat > /data/data/com.lx04.homelabpanel/files/voice_token.conf && chown $APP_UID:$APP_UID /data/data/com.lx04.homelabpanel/files/voice_token.conf && chmod 0600 /data/data/com.lx04.homelabpanel/files/voice_token.conf"
  elif [ "$VOICE_TOKEN_MODE" = "clear" ]; then
    echo "=== 清除 voice_token.conf ==="
    "${ADB[@]}" shell "rm -f /data/data/com.lx04.homelabpanel/files/voice_token.conf /data/data/com.lx04.homelabpanel/files/voice_token.conf.bak"
  fi
fi
"${ADB[@]}" shell "am start-foreground-service -n com.lx04.homelabpanel/.PanelBridgeService -a com.lx04.homelabpanel.ACTION_RELOAD_CONFIG" >/dev/null 2>&1 || true
"${ADB[@]}" shell "am force-stop com.lx04.homelabpanel && am start -n com.lx04.homelabpanel/.MainActivity --es server_url '$NORMALIZED_URL'"

if [ "$WIFI_ADB_MODE" = "enable" ]; then
  "${ADB[@]}" tcpip 5555 || echo "[警告] tcpip 5555 切换失败"
  IP="$("${ADB[@]}" shell "ip -4 addr show wlan0 | awk '/inet /{print \$2}' | cut -d/ -f1" | tr -d '\r' | head -n 1)"
  echo "Wi-Fi ADB 已开启（请确保路由器隔离或仅在可信局域网使用）: adb connect ${IP:-<LX04_IP>}:5555"
fi

echo "部署完成！请执行以下命令核对运行日志："
echo "  adb ${ADB_SERIAL:+-s $ADB_SERIAL }logcat -d -s LX04Panel LX04Service LX04Voice LX04Config"
