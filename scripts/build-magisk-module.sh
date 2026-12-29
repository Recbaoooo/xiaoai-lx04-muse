#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(tr -d '\r\n' < "$ROOT_DIR/VERSION")"
APK_PATH="$ROOT_DIR/lx04-shell/build/lx04-panel.apk"
MOD_SRC="$ROOT_DIR/magisk-module/lx04-muse-os"
OUT_DIR="$ROOT_DIR/dist"
OUT_ZIP="$OUT_DIR/lx04-muse-os-v${VERSION}.zip"

if [ ! -f "$APK_PATH" ]; then
  echo "[错误] 未找到 APK: $APK_PATH，请先运行 ./lx04-shell/build.sh" >&2
  exit 1
fi

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/lx04_mod_XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT

mkdir -p "$STAGE/META-INF/com/google/android" \
         "$STAGE/system/priv-app/LX04Panel" \
         "$STAGE/system/etc/permissions"

cp "$MOD_SRC/module.prop" "$STAGE/module.prop"
sed -i "s/^version=.*/version=v${VERSION}/" "$STAGE/module.prop"
cp "$MOD_SRC/customize.sh" "$STAGE/customize.sh"
cp "$MOD_SRC/service.sh" "$STAGE/service.sh"
cp "$MOD_SRC/privapp-permissions-lx04panel.xml" "$STAGE/system/etc/permissions/privapp-permissions-lx04panel.xml"
cp "$APK_PATH" "$STAGE/system/priv-app/LX04Panel/LX04Panel.apk"

cat > "$STAGE/META-INF/com/google/android/update-binary" <<'SH'
#!/sbin/sh
umask 022
ui_print() { echo "$1"; }
OUTFD=$2
ZIPFILE=$3
mount /data 2>/dev/null || true
. /data/adb/magisk/util_functions.sh
install_module
exit 0
SH
echo "#MAGISK" > "$STAGE/META-INF/com/google/android/updater-script"

chmod 0755 "$STAGE/service.sh" "$STAGE/customize.sh" "$STAGE/META-INF/com/google/android/update-binary"
chmod 0644 "$STAGE/module.prop" "$STAGE/system/etc/permissions/privapp-permissions-lx04panel.xml" "$STAGE/system/priv-app/LX04Panel/LX04Panel.apk"

mkdir -p "$OUT_DIR"
rm -f "$OUT_ZIP"
(cd "$STAGE" && zip -r9 "$OUT_ZIP" . >/dev/null)
echo "Built Magisk module: $OUT_ZIP"
sha256sum "$OUT_ZIP"
