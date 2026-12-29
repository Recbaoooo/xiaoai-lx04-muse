#!/system/bin/sh
# Runs late after boot_a's 99_enable_adb.sh:
# 1) Disables DuraSpeed & whitelists com.lx04.homelabpanel for overlay + Doze
# 2) Ensures com.xiaomi.micolauncher starts once in background so native XiaoAi & MiHome are ready
# 3) Sets com.lx04.homelabpanel as default HOME launcher & launches :bridge watchdog + panel
# 4) Smart Wi-Fi ADB: only switches to TCP 5555 when NOT connected to a PC USB host

LOG="/data/local/tmp/lx04_services.log"
echo "[$(date)] 99z_lx04_services.sh starting" >> "$LOG"

# Skip if unified Systemless Magisk module lx04_muse_os is installed and enabled
if [ -d /data/adb/modules/lx04_muse_os ] && [ ! -f /data/adb/modules/lx04_muse_os/disable ]; then
    echo "[$(date)] lx04_muse_os Magisk module active; skipping duplicate 99z_lx04_services.sh" >> "$LOG"
    exit 0
fi

i=0
while [ $i -lt 30 ]; do
    [ "$(getprop sys.boot_completed)" = "1" ] && break
    sleep 1
    i=$((i + 1))
done
sleep 25

# 1) Persistence protections
setprop persist.duraspeed.app.on 0 >/dev/null 2>&1
appops set com.lx04.homelabpanel SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
dumpsys deviceidle whitelist +com.lx04.homelabpanel >/dev/null 2>&1

# 2) Initialize XiaoAi / MiHome daemon in background if not running yet
if ! ps -ef | grep "com.xiaomi.micolauncher" | grep -v grep >/dev/null 2>&1; then
    am start -n com.xiaomi.micolauncher/.Launcher >/dev/null 2>&1
    sleep 4
    echo "[$(date)] initialized com.xiaomi.micolauncher in background" >> "$LOG"
fi

# 3) Ensure default HOME is LX04 Muse Panel + launch watchdog & :bridge
cmd package set-home-activity com.lx04.homelabpanel/.MainActivity >/dev/null 2>&1
if [ -x /data/adb/lx04/lx04_watchdog.sh ]; then
    nohup /system/bin/sh /data/adb/lx04/lx04_watchdog.sh >/dev/null 2>&1 &
    echo "[$(date)] launched lx04_watchdog" >> "$LOG"
fi
am start-foreground-service -n com.lx04.homelabpanel/.PanelBridgeService >/dev/null 2>&1
am start -n com.lx04.homelabpanel/.MainActivity >/dev/null 2>&1
echo "[$(date)] launched PanelBridgeService and com.lx04.homelabpanel (HOME)" >> "$LOG"

# 4) Opt-in Wi-Fi ADB: only enable TCP 5555 when user explicitly opted in
#    via /data/adb/lx04/wifi_adb.enable AND USB state is strictly DISCONNECTED.
#    (Security: Wi-Fi ADB exposes an unauthenticated root shell on the LAN.)
USB_STATE="$(cat /sys/class/android_usb/android0/state 2>/dev/null)"
WLAN_IP="$(ip -4 addr show wlan0 2>/dev/null | grep 'inet ' | head -n 1)"
if [ -f /data/adb/lx04/wifi_adb.enable ] && [ "$USB_STATE" = "DISCONNECTED" ] && [ -n "$WLAN_IP" ]; then
    setprop service.adb.tcp.port 5555
    stop adbd
    start adbd
    echo "[$(date)] opt-in wifi adb enabled ($WLAN_IP)" >> "$LOG"
else
    echo "[$(date)] keeping USB adb only (opt_in=$([ -f /data/adb/lx04/wifi_adb.enable ] && echo yes || echo no), usb_state=$USB_STATE)" >> "$LOG"
fi
