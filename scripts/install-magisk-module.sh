#!/usr/bin/env bash
set -euo pipefail

ADB_SERIAL=""
ZIP_PATH=""
UNINSTALL=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --adb) ADB_SERIAL="$2"; shift 2 ;;
    --zip) ZIP_PATH="$2"; shift 2 ;;
    --uninstall) UNINSTALL=1; shift ;;
    *)
      echo "Usage: $0 [--adb SERIAL_OR_IP] [--zip PATH] [--uninstall]" >&2
      exit 1
      ;;
  esac
done

ADB=(adb)
if [ -n "$ADB_SERIAL" ]; then
  ADB=(adb -s "$ADB_SERIAL")
else
  DEV_CNT="$(adb devices | awk 'NR>1 && $2=="device"{c++} END{print c+0}')"
  if [ "$DEV_CNT" -ne 1 ]; then
    echo "[错误] 检测到 $DEV_CNT 台已连接 ADB 设备，请使用 --adb <SERIAL_OR_IP> 指定目标。" >&2
    exit 1
  fi
fi

ID_OUT="$("${ADB[@]}" shell id | tr -d '\r')"
if ! echo "$ID_OUT" | grep -q "uid=0(root)"; then
  echo "[错误] 需要 root ADB，当前身份: $ID_OUT" >&2
  exit 1
fi

if [ "$UNINSTALL" -eq 1 ]; then
  echo "=== 卸载 lx04_muse_os Systemless 模块（3 秒回滚原厂）==="
  "${ADB[@]}" shell "rm -rf /data/adb/modules/lx04_muse_os /data/adb/modules_update/lx04_muse_os"
  echo "已移除模块目录。重启音箱后恢复原厂 /system 与 /vendor 预装。"
  exit 0
fi

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(tr -d '\r\n' < "$ROOT_DIR/VERSION")"
if [ -z "$ZIP_PATH" ]; then
  ZIP_PATH="$ROOT_DIR/dist/lx04-muse-os-v${VERSION}.zip"
fi
if [ ! -f "$ZIP_PATH" ]; then
  echo "[错误] 未找到模块包: $ZIP_PATH（请先运行 ./scripts/build-magisk-module.sh）" >&2
  exit 1
fi

REMOTE_ZIP="/data/local/tmp/lx04-muse-os.zip"
echo "=== 推送并安装 Magisk 模块: $ZIP_PATH ==="
"${ADB[@]}" push "$ZIP_PATH" "$REMOTE_ZIP" >/dev/null
"${ADB[@]}" shell "magisk --install-module $REMOTE_ZIP && rm -f $REMOTE_ZIP"
echo "安装完成！重启音箱后生效（如需回滚：./scripts/install-magisk-module.sh --uninstall）。"
