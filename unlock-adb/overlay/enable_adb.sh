#!/system/bin/sh
MAGISK_DIR="${0%/*}"
[ ! -d "$MAGISK_DIR" ] && MAGISK_DIR="/sbin"
PHASE="$1"
[ -z "$PHASE" ] && PHASE="service_d"
LOG="/data/local/tmp/adb_init.log"
echo "[$(date)] v4 enable_adb.sh phase=$PHASE dir=$MAGISK_DIR" >> "$LOG" 2>&1

RESETPROP="$MAGISK_DIR/resetprop"
[ ! -x "$RESETPROP" ] && RESETPROP="/sbin/resetprop"
MAGISK_BIN="$MAGISK_DIR/magisk"
[ ! -x "$MAGISK_BIN" ] && MAGISK_BIN="/sbin/magisk"

do_resetprop() {
    if [ -x "$RESETPROP" ]; then
        "$RESETPROP" "$@" >> "$LOG" 2>&1
    elif [ -x "$MAGISK_BIN" ]; then
        "$MAGISK_BIN" resetprop "$@" >> "$LOG" 2>&1
    fi
}

setup_adb_keys() {
    PUB="$MAGISK_DIR/adbkey.pub"
    [ ! -f "$PUB" ] && PUB="/sbin/adbkey.pub"
    [ ! -f "$PUB" ] && return

    mkdir -p /data/misc/adb
    chown 1000:2000 /data/misc/adb 2>/dev/null
    chmod 0755 /data/misc/adb 2>/dev/null
    chcon u:object_r:adb_keys_file:s0 /data/misc/adb 2>/dev/null

    # Write clean adb_keys containing both full adbkey.pub and bare base64 key
    BARE_KEY="$(cut -d' ' -f1 "$PUB")"
    {
        cat "$PUB"
        echo ""
        echo "$BARE_KEY"
    } | grep -v '^$' > /data/misc/adb/adb_keys

    chown 1000:2000 /data/misc/adb/adb_keys 2>/dev/null
    chmod 0644 /data/misc/adb/adb_keys 2>/dev/null
    chcon u:object_r:adb_keys_file:s0 /data/misc/adb/adb_keys 2>/dev/null
    restorecon -R /data/misc/adb 2>/dev/null

    if [ -f /adb_keys ]; then
        umount /adb_keys 2>/dev/null
        mount -o bind /data/misc/adb/adb_keys /adb_keys 2>/dev/null
    fi
}

do_resetprop ro.debuggable 1
do_resetprop ro.adb.secure 0
do_resetprop ro.secure 0
do_resetprop service.adb.root 1
do_resetprop --delete service.adb.tcp.port
do_resetprop --delete persist.adb.tcp.port
setup_adb_keys

if [ "$PHASE" = "early" ]; then
    do_resetprop persist.sys.usb.config mtp,adb
    mkdir -p /data/adb/service.d
    cp "$0" /data/adb/service.d/99_enable_adb.sh 2>/dev/null
    chmod 0755 /data/adb/service.d/99_enable_adb.sh 2>/dev/null
    exit 0
fi

if [ -f /dev/.enable_adb_v4_done ]; then
    echo "[$(date)] v4 already configured this boot, skipping" >> "$LOG" 2>&1
    exit 0
fi
touch /dev/.enable_adb_v4_done

i=0
while [ $i -lt 30 ]; do
    [ "$(getprop sys.boot_completed)" = "1" ] && break
    sleep 1
    i=$((i + 1))
done
sleep 3

do_resetprop ro.debuggable 1
do_resetprop ro.adb.secure 0
do_resetprop ro.secure 0
do_resetprop service.adb.root 1
do_resetprop --delete service.adb.tcp.port
do_resetprop --delete persist.adb.tcp.port
setup_adb_keys

/system/bin/settings put global development_settings_enabled 1 >> "$LOG" 2>&1
/system/bin/settings put global adb_enabled 1 >> "$LOG" 2>&1
setprop persist.sys.usb.config mtp,adb >> "$LOG" 2>&1

# Cycle USB config and ensure adbd restarts fresh to reload /data/misc/adb/adb_keys
stop adbd >> "$LOG" 2>&1
setprop sys.usb.config none
sleep 1
setprop sys.usb.config mtp,adb
sleep 3

STATE="$(getprop sys.usb.state)"
case "$STATE" in
    *adb*) ;;
    *)
        stop adbd >> "$LOG" 2>&1
        setprop sys.usb.config none
        sleep 1
        setprop sys.usb.config adb
        sleep 3
        ;;
esac

if [ "$(getprop init.svc.adbd)" != "running" ]; then
    start adbd >> "$LOG" 2>&1
    sleep 1
fi

echo "[$(date)] v4 done: cfg=$(getprop sys.usb.config) state=$(getprop sys.usb.state) adbd=$(getprop init.svc.adbd) dir=$(ls -ldZ /data/misc/adb 2>/dev/null) file=$(ls -lZ /data/misc/adb/adb_keys 2>/dev/null)" >> "$LOG" 2>&1
cp "$LOG" /sdcard/adb_init.log 2>/dev/null
