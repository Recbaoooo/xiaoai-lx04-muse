#!/usr/bin/env bash
set -euo pipefail

REMOVE_MODULE="${1:-}"
ADB_SERIAL="${ADB_SERIAL:-}"
ADB=(adb)
if [ -n "$ADB_SERIAL" ]; then
  ADB=(adb -s "$ADB_SERIAL")
fi

echo "=== 恢复 10 个被精简的系统包 ==="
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
  "${ADB[@]}" shell "pm enable $pkg" || true
done

if [ "$REMOVE_MODULE" = "--remove-module" ]; then
  echo "=== 移除 lx04_debloat Magisk 模块 ==="
  "${ADB[@]}" shell "rm -rf /data/adb/modules/lx04_debloat"
  echo "请重启音箱以完全恢复 MicoVoip / MicoRomUpdate。"
else
  echo "提示：如需同时移除防 OTA/VoIP 屏蔽模块，请加参数 --remove-module"
fi
