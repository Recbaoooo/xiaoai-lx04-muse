#!/usr/bin/env python3
"""Step 4: Unlock bootloader (seccfg) and flash patched boot image via BROM."""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_MTK = ROOT_DIR / "tools" / "mtkclient" / "mtk.py"
DEFAULT_BACKUPS = ROOT_DIR / "backups" / "stock_critical"
DEFAULT_IMG = ROOT_DIR / "build" / "boot_magisk_adb_v4.img"


def main() -> int:
    parser = argparse.ArgumentParser(description="Unlock seccfg and flash patched boot_<slot> via BROM")
    parser.add_argument("--slot", choices=("a", "b"), default="a", help="Target slot (default: a)")
    parser.add_argument("--img", type=Path, default=DEFAULT_IMG, help="Patched boot image")
    parser.add_argument("--backups", type=Path, default=DEFAULT_BACKUPS, help="Stock backup dir (verified present)")
    parser.add_argument("--mtk", type=Path, default=DEFAULT_MTK, help="Path to mtkclient/mtk.py")
    parser.add_argument("--yes", action="store_true", help="Skip confirmation prompt")
    args = parser.parse_args()

    if not args.img.exists() or args.img.stat().st_size != 16 * 1024 * 1024:
        print(f"[错误] 修补镜像不存在或大小不是 16,777,216 bytes: {args.img}", file=sys.stderr)
        return 1
    stock_boot = args.backups / f"boot_{args.slot}.bin"
    stock_boot_alt = args.backups / f"boot_{args.slot}"
    if not stock_boot.exists() and not stock_boot_alt.exists():
        print(f"[安全中止] 未在 {args.backups} 中检测到原厂 boot_{args.slot} 备份！拒绝刷机。", file=sys.stderr)
        return 1
    if not args.mtk.exists():
        print(f"[错误] 未找到 mtk.py: {args.mtk}", file=sys.stderr)
        return 1

    print("=================================================================")
    print(f"准备解锁 seccfg 并刷入 boot_{args.slot}: {args.img}")
    print("提示：首次开机出现约 5 秒 Orange State 为解锁后的正常提示。")
    print("若刷完停在黑屏未自动重启，直接拔插 USB（不按任何按键）即可开机。")
    print("=================================================================")
    if not args.yes:
        ans = input("确认已离线保管原厂备份？输入 yes 继续: ").strip().lower()
        if ans != "yes":
            print("已取消。")
            return 0

    # IMPORTANT: For `multi`, `--noreconnect` MUST come BEFORE `multi`.
    cmd = [
        sys.executable,
        str(args.mtk),
        "--noreconnect",
        "multi",
        f"da seccfg unlock;w boot_{args.slot} {args.img};reset",
    ]
    print("请按住【音量 +】并插入 USB 线进入 BROM...")
    print("执行命令:", " ".join(cmd))
    return subprocess.run(cmd).returncode


if __name__ == "__main__":
    raise SystemExit(main())
