#!/system/bin/sh
# Lightweight root watchdog ensuring com.lx04.homelabpanel:bridge stays alive 24/7.

PIDFILE="/dev/lx04_watchdog.pid"
LOG="/data/local/tmp/lx04_services.log"

if [ -f "$PIDFILE" ]; then
    OLD_PID="$(cat "$PIDFILE" 2>/dev/null)"
    if [ -n "$OLD_PID" ] && kill -0 "$OLD_PID" 2>/dev/null; then
        exit 0
    fi
fi
echo $$ > "$PIDFILE"
echo "[$(date)] lx04_watchdog.sh started (pid=$$)" >> "$LOG"

while true; do
    if ! ps -ef | grep "com.lx04.homelabpanel:bridge" | grep -v grep >/dev/null 2>&1; then
        echo "[$(date)] :bridge missing, restarting..." >> "$LOG"
        appops set com.lx04.homelabpanel SYSTEM_ALERT_WINDOW allow >/dev/null 2>&1
        dumpsys deviceidle whitelist +com.lx04.homelabpanel >/dev/null 2>&1
        am start-foreground-service -n com.lx04.homelabpanel/.PanelBridgeService >/dev/null 2>&1
    fi
    sleep 25
done
