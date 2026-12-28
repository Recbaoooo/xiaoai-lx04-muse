#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
MAGISK_APK="${1:-$ROOT_DIR/tools/Magisk-v27.0.apk}"
ADB_SERIAL="${ADB_SERIAL:-}"
ADB=(adb)
if [ -n "$ADB_SERIAL" ]; then
  ADB=(adb -s "$ADB_SERIAL")
fi

if [ ! -f "$MAGISK_APK" ]; then
  echo "[错误] 未找到 Magisk APK: $MAGISK_APK" >&2
  echo "用法: ADB_SERIAL=<serial> $0 /path/to/Magisk-v27.0.apk" >&2
  exit 1
fi

echo "=== [1/5] 检查已授权 ADB 设备 ==="
"${ADB[@]}" devices
"${ADB[@]}" shell id | grep -q "uid=0(root)" || {
  echo "[错误] 当前 ADB 不是 root 权限，请确认已刷入 v4 boot 镜像。" >&2
  exit 1
}

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
if command -v unzip >/dev/null 2>&1; then
  unzip -q -o "$MAGISK_APK" -d "$TMP_DIR"
else
  python3 -m zipfile -e "$MAGISK_APK" "$TMP_DIR"
fi

# Verify ALL 13 required Magisk members exist BEFORE touching /data/adb/magisk
REQUIRED_MEMBERS=(
  "lib/armeabi-v7a/libbusybox.so"
  "lib/armeabi-v7a/libmagisk32.so"
  "lib/armeabi-v7a/libmagiskboot.so"
  "lib/armeabi-v7a/libmagiskinit.so"
  "lib/armeabi-v7a/libmagiskpolicy.so"
  "assets/util_functions.sh"
  "assets/boot_patch.sh"
  "assets/addon.d.sh"
  "assets/uninstaller.sh"
  "assets/module_installer.sh"
  "assets/bootctl"
  "assets/stub.apk"
  "assets/main.jar"
)
for rel in "${REQUIRED_MEMBERS[@]}"; do
  if [ ! -f "$TMP_DIR/$rel" ]; then
    echo "[错误] Magisk APK 缺少必要组件: $rel（请确认下载的是官方 Magisk-v27.0.apk）" >&2
    exit 1
  fi
done

echo "=== [2/5] 初始化 /data/adb/magisk 运行环境 ==="
REMOTE_BIN="/data/adb/magisk"
"${ADB[@]}" shell "mkdir -p $REMOTE_BIN"

push_item() {
  local src="$1" dst="$2" mode="$3"
  "${ADB[@]}" push "$src" "$dst" >/dev/null
  "${ADB[@]}" shell "chmod $mode $dst"
}

push_item "$TMP_DIR/lib/armeabi-v7a/libbusybox.so"      "$REMOTE_BIN/busybox"             0755
push_item "$TMP_DIR/lib/armeabi-v7a/libmagisk32.so"     "$REMOTE_BIN/magisk32"            0755
push_item "$TMP_DIR/lib/armeabi-v7a/libmagiskboot.so"   "$REMOTE_BIN/magiskboot"          0755
push_item "$TMP_DIR/lib/armeabi-v7a/libmagiskinit.so"   "$REMOTE_BIN/magiskinit"          0755
push_item "$TMP_DIR/lib/armeabi-v7a/libmagiskpolicy.so" "$REMOTE_BIN/magiskpolicy"        0755
push_item "$TMP_DIR/assets/util_functions.sh"           "$REMOTE_BIN/util_functions.sh"   0755
push_item "$TMP_DIR/assets/boot_patch.sh"               "$REMOTE_BIN/boot_patch.sh"       0755
push_item "$TMP_DIR/assets/addon.d.sh"                  "$REMOTE_BIN/addon.d.sh"          0755
push_item "$TMP_DIR/assets/uninstaller.sh"              "$REMOTE_BIN/uninstaller.sh"      0755
push_item "$TMP_DIR/assets/module_installer.sh"         "$REMOTE_BIN/module_installer.sh" 0755
push_item "$TMP_DIR/assets/bootctl"                     "$REMOTE_BIN/bootctl"             0755
push_item "$TMP_DIR/assets/stub.apk"                    "$REMOTE_BIN/stub.apk"            0644
push_item "$TMP_DIR/assets/main.jar"                    "$REMOTE_BIN/main.jar"            0644

"${ADB[@]}" shell "chown -R 0:0 $REMOTE_BIN; chmod 0755 $REMOTE_BIN; chcon -R u:object_r:system_file:s0 $REMOTE_BIN"

echo "=== [3/5] 安装 lx04_debloat 无侵入模块（屏蔽常驻 MicoVoip & MicoRomUpdate） ==="
REMOTE_MOD="/data/adb/modules/lx04_debloat"
MOD_PROP="$ROOT_DIR/magisk-module/lx04_debloat/module.prop"
"${ADB[@]}" shell "mkdir -p $REMOTE_MOD/system/app/MicoVoip $REMOTE_MOD/system/priv-app/MicoRomUpdate"
"${ADB[@]}" push "$MOD_PROP" "$REMOTE_MOD/module.prop" >/dev/null
"${ADB[@]}" shell "touch $REMOTE_MOD/system/app/MicoVoip/.replace $REMOTE_MOD/system/priv-app/MicoRomUpdate/.replace; chown -R 0:0 $REMOTE_MOD; find $REMOTE_MOD -type d -exec chmod 0755 {} +; find $REMOTE_MOD -type f -exec chmod 0644 {} +"

echo "=== [4/5] 停用 10 个冗余系统应用（保留小爱/米家/蓝牙Mesh） ==="
PACKAGES=(
  com.xiaomi.mico.romupdate
  com.xiaomi.micovoip
  com.sohu.inputmethod.sogou.tv
  tv.danmaku.bili
  com.qiyi.video.speaker
  com.gkid.gkidshow
  com.xiaomi.mitukid
  com.xiaoxun.xun
  com.xiaomi.mico.feedback
  com.xiaomi.mico.gallery
)
for pkg in "${PACKAGES[@]}"; do
  "${ADB[@]}" shell "pm disable-user --user 0 $pkg" || true
done

echo "=== [5/5] 重启音箱并验证 ==="
"${ADB[@]}" reboot
sleep 15
for i in $(seq 1 40); do
  if "${ADB[@]}" get-state 2>/dev/null | grep -q "^device$"; then
    break
  fi
  sleep 3
done
for i in $(seq 1 30); do
  if [ "$("${ADB[@]}" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; then
    break
  fi
  sleep 2
done
sleep 8

echo "--- 内存占用 ---"
"${ADB[@]}" shell free -h
echo "--- 常驻冗余进程检查（应为空） ---"
"${ADB[@]}" shell 'echo "pids=[$(pidof com.xiaomi.micovoip com.xiaomi.mico.romupdate 2>/dev/null)]"'
echo "--- 核心服务保留检查 ---"
"${ADB[@]}" shell 'for s in com.xiaomi.micolauncher com.xiaomi.smarthome com.xiaomi.mico.mqtt.service.application com.android.bluetooth MiVpmService; do echo "$s => pid=$(pidof $s 2>/dev/null)"; done'
