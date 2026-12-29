#!/system/bin/sh
MODDIR="${0%/*}"
LOG="/data/local/tmp/lx04_muse_os.log"
echo "[$(date)] lx04_muse_os service starting" >> "$LOG"

# Wait for Android framework boot completion
i=0
while [ "$(getprop sys.boot_completed)" != "1" ] && [ "$i" -lt 60 ]; do
  sleep 2
  i=$((i + 1))
done
sleep 5

# Disable DuraSpeed, auto-grant permissions, overlay, battery whitelist, and default HOME
setprop persist.duraspeed.app.on 0 >/dev/null 2>&1 || true
pm grant com.lx04.homelabpanel android.permission.RECORD_AUDIO 2>/dev/null || true
appops set com.lx04.homelabpanel SYSTEM_ALERT_WINDOW allow 2>/dev/null || true
dumpsys deviceidle whitelist +com.lx04.homelabpanel 2>/dev/null || true
# Initialize XiaoAi / MiHome daemon in background once if not running yet
if ! ps -ef | grep "com.xiaomi.micolauncher" | grep -v grep >/dev/null 2>&1; then
  am start -n com.xiaomi.micolauncher/.Launcher >/dev/null 2>&1 || true
  sleep 4
  echo "[$(date)] initialized com.xiaomi.micolauncher in background" >> "$LOG"
fi
cmd package set-home-activity com.lx04.homelabpanel/.MainActivity 2>/dev/null || true

# Opt-in Wi-Fi ADB only (NEVER enabled unless flag file explicitly exists and USB is disconnected)
USB_STATE="$(cat /sys/class/android_usb/android0/state 2>/dev/null || echo CONNECTED)"
WLAN_IP="$(ip -4 addr show wlan0 2>/dev/null | awk '/inet /{print $2}' | cut -d/ -f1 | head -n 1)"
if [ -f /data/adb/lx04/wifi_adb.enable ] && [ "$USB_STATE" = "DISCONNECTED" ] && [ -n "$WLAN_IP" ]; then
  setprop service.adb.tcp.port 5555
  stop adbd
  start adbd
  echo "[$(date)] Wi-Fi ADB opt-in active on ${WLAN_IP}:5555" >> "$LOG"
fi

# Start persistent :bridge foreground service
am start-foreground-service -n com.lx04.homelabpanel/.PanelBridgeService -a com.lx04.homelabpanel.ACTION_START >/dev/null 2>&1 || true

# Lightweight watchdog: keep PanelBridgeService alive without disturbing XiaoAi/MiHome/Bluetooth/MiVpmService
(
  while true; do
    sleep 30
    if ! pidof com.lx04.homelabpanel:bridge >/dev/null 2>&1; then
      am start-foreground-service -n com.lx04.homelabpanel/.PanelBridgeService -a com.lx04.homelabpanel.ACTION_START >/dev/null 2>&1 || true
    fi
  done
) &
