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

if ! [[ "$PORT" =~ ^[0-9]+$ ]] || [ "$PORT" -lt 1 ] || [ "$PORT" -gt 65535 ]; then
  echo "[错误] 无效端口号: $PORT（应为 1-65535）" >&2
  exit 1
fi

if ! python3 -c 'import sys; sys.exit(0 if sys.version_info >= (3, 10) else 1)'; then
  echo "[错误] 需要 Python >= 3.10，当前版本: $(python3 --version 2>&1)" >&2
  exit 1
fi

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
  if ! python3 -m venv --help >/dev/null 2>&1; then
    echo "[错误] 缺少 python3-venv，请先运行: sudo apt-get install -y python3-venv" >&2
    exit 1
  fi
  python3 -m venv "$PANEL_DIR/.venv"
fi
"$PANEL_DIR/.venv/bin/pip" install --upgrade pip
"$PANEL_DIR/.venv/bin/pip" install -r "$PANEL_DIR/requirements.txt"

if [ "$WITH_MODELS" -eq 1 ]; then
  echo "=== [3/5] 安装 KWS 依赖并下载离线双语唤醒模型 (sherpa-onnx) ==="
  "$PANEL_DIR/.venv/bin/pip" install -r "$PANEL_DIR/requirements-kws.txt"
  bash "$REPO_DIR/scripts/download-models.sh"
else
  echo "=== [3/5] 跳过语音唤醒依赖与模型（纯面板模式；如需本地唤醒请加 --with-models）==="
fi

echo "=== [4/5] 写入 systemd --user 服务（单 worker 模式）==="
UNIT_DIR="$HOME/.config/systemd/user"
mkdir -p "$UNIT_DIR"
cat > "$UNIT_DIR/lx04-panel.service" <<EOF
[Unit]
Description=XiaoAI LX04 Muse Panel Server
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=60
StartLimitBurst=5

[Service]
Type=simple
WorkingDirectory=$PANEL_DIR
Environment="LX04_DATA_DIR=$DATA_DIR"
ExecStart=$PANEL_DIR/.venv/bin/uvicorn server:app --host 0.0.0.0 --port $PORT
Restart=always
RestartSec=3

[Install]
WantedBy=default.target
EOF

echo "=== [5/5] 启动、开启 linger 自启并执行健康检查 ==="
systemctl --user daemon-reload
systemctl --user enable --now lx04-panel.service
if command -v loginctl >/dev/null 2>&1; then
  loginctl enable-linger "$(id -un)" 2>/dev/null || echo "[提示] 如需重启无人登录时自动启动，请执行: sudo loginctl enable-linger $(id -un)"
fi

if curl -fsS --retry 10 --retry-delay 1 "http://127.0.0.1:$PORT/api/dashboard" >/dev/null; then
  echo "[OK] 健康检查通过: http://127.0.0.1:$PORT/api/dashboard"
else
  echo "[错误] 服务未能通过健康检查，请查看日志: journalctl --user -u lx04-panel.service -n 50 --no-pager" >&2
  exit 1
fi

cat <<EOF

安装完成！
  - 管理后台: http://<本机局域网IP>:$PORT/admin
  - 音箱面板: http://<本机局域网IP>:$PORT/
  - 下一步把 APK 推送到音箱:
      ./scripts/deploy-lx04.sh --server http://<本机局域网IP>:$PORT
EOF
