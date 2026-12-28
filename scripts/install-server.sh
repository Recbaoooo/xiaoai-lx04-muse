#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PANEL_DIR="$REPO_DIR/homelab-panel"
DATA_DIR="$REPO_DIR/data"
WITH_MODELS=0
PORT=8088

while [[ $# -gt 0 ]]; do
  case "$1" in
    --with-models) WITH_MODELS=1; shift ;;
    --port) PORT="$2"; shift 2 ;;
    *) echo "Unknown arg: $1" >&2; exit 1 ;;
  esac
done

echo "=== [1/5] 初始化 data/ 运行目录 ==="
mkdir -p "$DATA_DIR/mascot" "$DATA_DIR/backgrounds"
if [ ! -f "$DATA_DIR/config.json" ]; then
  cp "$PANEL_DIR/config.example.json" "$DATA_DIR/config.json"
  echo "已生成默认配置: $DATA_DIR/config.json"
else
  echo "保留现有配置: $DATA_DIR/config.json"
fi

echo "=== [2/5] 创建 Python 虚拟环境并安装依赖 ==="
if [ ! -d "$PANEL_DIR/.venv" ]; then
  python3 -m venv "$PANEL_DIR/.venv"
fi
"$PANEL_DIR/.venv/bin/pip" install --upgrade pip
"$PANEL_DIR/.venv/bin/pip" install -r "$PANEL_DIR/requirements.txt"

if [ "$WITH_MODELS" -eq 1 ]; then
  echo "=== [3/5] 下载离线双语唤醒模型 (sherpa-onnx) ==="
  bash "$REPO_DIR/scripts/download-models.sh"
else
  echo "=== [3/5] 跳过语音唤醒模型（如需本地唤醒，请加 --with-models 或稍后运行 scripts/download-models.sh）==="
fi

echo "=== [4/5] 写入 systemd --user 服务 ==="
UNIT_DIR="$HOME/.config/systemd/user"
mkdir -p "$UNIT_DIR"
cat > "$UNIT_DIR/lx04-panel.service" <<EOF
[Unit]
Description=XiaoAI LX04 Muse Panel Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$PANEL_DIR
Environment=LX04_DATA_DIR=$DATA_DIR
ExecStart=$PANEL_DIR/.venv/bin/uvicorn server:app --host 0.0.0.0 --port $PORT
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
EOF

echo "=== [5/5] 启动并设置开机自启 ==="
systemctl --user daemon-reload
systemctl --user enable --now lx04-panel.service
systemctl --user --no-pager status lx04-panel.service || true

cat <<EOF

安装完成！
  - 管理后台: http://<本机局域网IP>:$PORT/admin
  - 音箱面板: http://<本机局域网IP>:$PORT/
  - 下一步把 APK 推送到音箱:
      ./scripts/deploy-lx04.sh --server http://<本机局域网IP>:$PORT
EOF
