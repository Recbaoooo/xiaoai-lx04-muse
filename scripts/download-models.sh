#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
MODELS_DIR="$REPO_DIR/homelab-panel/models"
mkdir -p "$MODELS_DIR"

BASE_URL="https://github.com/k2-fsa/sherpa-onnx/releases/download/kws-models"
ZH_NAME="sherpa-onnx-kws-zipformer-wenetspeech-3.3M-2024-01-01"
EN_NAME="sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01"

is_model_complete() {
  local dir="$1"
  [ -f "$dir/tokens.txt" ] && [ -f "$dir/encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx" ] \
    && [ -f "$dir/decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx" ] \
    && [ -f "$dir/joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx" ]
}

download_and_extract() {
  local name="$1"
  if is_model_complete "$MODELS_DIR/$name"; then
    echo "[跳过] 模型完整已存在: $MODELS_DIR/$name"
    return
  fi
  rm -rf "$MODELS_DIR/$name"
  echo "[下载] $name.tar.bz2 ..."
  local tmp="$MODELS_DIR/$name.tar.bz2"
  curl -L --fail --retry 3 -o "$tmp" "$BASE_URL/$name.tar.bz2"
  echo "[解压] $name ..."
  tar -xjf "$tmp" -C "$MODELS_DIR"
  rm -f "$tmp"
  if ! is_model_complete "$MODELS_DIR/$name"; then
    echo "[错误] 解压后模型文件不完整: $MODELS_DIR/$name" >&2
    exit 1
  fi
}

download_and_extract "$ZH_NAME"
download_and_extract "$EN_NAME"
echo "KWS 模型下载并校验完成：$MODELS_DIR"
