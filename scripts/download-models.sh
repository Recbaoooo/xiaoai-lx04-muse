#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MODELS_DIR="$REPO_DIR/homelab-panel/models"
mkdir -p "$MODELS_DIR"

BASE_URL="https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models"
ZH_NAME="sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01"
EN_NAME="sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01"

download_and_extract() {
  local name="$1"
  if [ -d "$MODELS_DIR/$name" ]; then
    echo "[跳过] 已存在: $MODELS_DIR/$name"
    return
  fi
  echo "[下载] $name.tar.bz2 ..."
  local tmp="$MODELS_DIR/$name.tar.bz2"
  curl -L --fail --retry 3 -o "$tmp" "$BASE_URL/$name.tar.bz2"
  echo "[解压] $name ..."
  tar -xjf "$tmp" -C "$MODELS_DIR"
  rm -f "$tmp"
}

download_and_extract "$ZH_NAME"
download_and_extract "$EN_NAME"
echo "KWS 模型下载完成：$MODELS_DIR"
