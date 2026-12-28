#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")" && pwd)"
VENV_DIR="$ROOT_DIR/.venv-mtk"
TOOLS_DIR="$ROOT_DIR/tools"
mkdir -p "$TOOLS_DIR"

echo "=== [1/4] 检查基础工具 (adb / python3 / git / curl) ==="
if ! command -v adb >/dev/null 2>&1; then
  echo "安装 android-tools-adb..."
  sudo apt-get update && sudo apt-get install -y android-tools-adb
fi
echo "adb: $(command -v adb)"

echo "=== [2/4] 配置 Linux udev 规则 (BROM 0e8d + ADB 18d1) ==="
sudo tee /etc/udev/rules.d/51-lx04-mtk-adb.rules >/dev/null <<'EOF'
# MediaTek BROM / Preloader / DA
SUBSYSTEM=="usb", ATTR{idVendor}=="0e8d", MODE="0666", GROUP="plugdev"
# XiaoAI LX04 Android ADB
SUBSYSTEM=="usb", ATTR{idVendor}=="18d1", MODE="0666", GROUP="plugdev"
EOF
sudo udevadm control --reload-rules
sudo udevadm trigger

echo "=== [3/4] 准备 mtkclient 独立 Python 环境 ==="
if [ ! -d "$TOOLS_DIR/mtkclient" ]; then
  git clone --depth 1 https://github.com/bkerler/mtkclient.git "$TOOLS_DIR/mtkclient"
fi
if [ ! -d "$VENV_DIR" ]; then
  if ! python3 -m venv --help >/dev/null 2>&1; then
    echo "[错误] 缺少 python3-venv，请先运行: sudo apt-get install -y python3-venv" >&2
    exit 1
  fi
  python3 -m venv "$VENV_DIR"
fi
"$VENV_DIR/bin/pip" install --upgrade pip
# 仅安装 CLI 必要依赖，跳过容易在较新 Python 上失败的 GUI/模拟依赖
"$VENV_DIR/bin/pip" install pyusb pycryptodome pycryptodomex colorama pyserial libusb-package

echo "=== [4/4] 检查 ADB 密钥 ==="
ADB_KEY="${ADB_KEY:-$HOME/.android/adbkey}"
if [ ! -f "$ADB_KEY" ]; then
  mkdir -p "$(dirname "$ADB_KEY")"
  adb keygen "$ADB_KEY"
  echo "已生成新 ADB 密钥: $ADB_KEY"
else
  echo "已存在 ADB 密钥: $ADB_KEY"
fi

cat <<EOF

环境准备完成！接下来请自行下载两个官方文件放入 $TOOLS_DIR/：
  1. Magisk-v27.0.apk（官方 GitHub Releases: https://github.com/topjohnwu/Magisk/releases/tag/v27.0）
  2. magiskboot（可直接从 Magisk-v27.0.apk 的 lib/x86_64/ 或使用系统/预编译 magiskboot 提取）

然后依次运行：
  $VENV_DIR/bin/python $ROOT_DIR/02_backup_brom.py
  python3 $ROOT_DIR/03_patch_boot.py --magisk-apk $TOOLS_DIR/Magisk-v27.0.apk
  $VENV_DIR/bin/python $ROOT_DIR/04_flash_unlock.py
EOF
