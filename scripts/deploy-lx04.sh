#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
ADB_SERIAL=""
SERVER_URL=""
APK_PATH="$REPO_DIR/lx04-shell/build/lx04-panel.apk"
ENABLE_WIFI_ADB=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --adb) ADB_SERIAL="$2"; shift 2 ;;
    --server) SERVER_URL="$2"; shift 2 ;;
    --apk) APK_PATH="$2"; shift 2 ;;
    --wifi-adb) ENABLE_WIFI_ADB=1; shift ;;
    *)
      echo "Usage: $0 --server http://LAN_IP:8088 [--adb SERIAL_OR_IP] [--apk PATH] [--wifi-adb]" >&2
      exit 1
      ;;
  esac
done

if [ -z "$SERVER_URL" ]; then
  echo "[错误] 必须指定 --server http://<服务器IP>:8088" >&2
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
fi

echo "=== [1/4] 安装 LX04 Muse Panel APK ==="
"${ADB[@]}" install -r "$APK_PATH"

echo "=== [2/4] 授权悬浮窗与后台保活白名单 ==="
"${ADB[@]}" shell "appops set com.lx04.homelabpanel SYSTEM_ALERT_WINDOW allow"
"${ADB[@]}" shell "dumpsys deviceidle whitelist +com.lx04.homelabpanel" || true
"${ADB[@]}" shell "cmd package set-home-activity com.lx04.homelabpanel/.MainActivity" || true

echo "=== [3/4] 推送开机守护脚本到 /data/adb/ ==="
"${ADB[@]}" shell "mkdir -p /data/adb/lx04 /data/adb/service.d"
"${ADB[@]}" push "$REPO_DIR/device-scripts/lx04_watchdog.sh" /data/adb/lx04/lx04_watchdog.sh >/dev/null
"${ADB[@]}" push "$REPO_DIR/device-scripts/lx04_debloat_extra.sh" /data/adb/lx04/lx04_debloat_extra.sh >/dev/null
"${ADB[@]}" push "$REPO_DIR/device-scripts/lx04_restore_extra.sh" /data/adb/lx04/lx04_restore_extra.sh >/dev/null
"${ADB[@]}" push "$REPO_DIR/device-scripts/99z_lx04_services.sh" /data/adb/service.d/99z_lx04_services.sh >/dev/null
"${ADB[@]}" shell "chmod 0755 /data/adb/lx04/*.sh /data/adb/service.d/99z_lx04_services.sh"

echo "=== [4/4] 注入服务器地址并启动 ==="
"${ADB[@]}" shell "am start -n com.lx04.homelabpanel/.MainActivity --es server_url '$SERVER_URL'"

if [ "$ENABLE_WIFI_ADB" -eq 1 ]; then
  echo "=== 开启 Wi-Fi ADB (TCP 5555) ==="
  "${ADB[@]}" tcpip 5555
  IP="$("${ADB[@]}" shell "ip -4 addr show wlan0 | awk '/inet /{print \$2}' | cut -d/ -f1" | tr -d '\r' | head -n 1)"
  echo "Wi-Fi ADB 已开启，可连接: adb connect ${IP:-<LX04_IP>}:5555"
fi

echo "部署完成！"
