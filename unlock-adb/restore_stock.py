#!/usr/bin/env python3
"""Emergency rollback: Restore original stock boot_<slot> and optionally seccfg via BROM."""

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_MTK = ROOT_DIR / "tools" / "mtkclient" / "mtk.py"
DEFAULT_BACKUPS = ROOT_DIR / "backups" / "stock_critical"


def main() -> int:
    parser = argparse.ArgumentParser(description="Restore stock boot (and optionally seccfg) via BROM")
    parser.add_argument("--slot", choices=("a", "b"), required=True, help="Slot to restore (must specify explicitly: a or b)")
    parser.add_argument("--backups", type=Path, default=DEFAULT_BACKUPS, help="Stock backup dir")
    parser.add_argument("--restore-seccfg", action="store_true", help="Also restore original seccfg (re-lock)")
    parser.add_argument("--mtk", type=Path, default=DEFAULT_MTK, help="Path to mtkclient/mtk.py")
    args = parser.parse_args()

    boot = args.backups / f"boot_{args.slot}.bin"
    if not boot.exists():
        boot = args.backups / f"boot_{args.slot}"
    if not boot.exists():
        print(f"[错误] 未找到原厂 boot_{args.slot} 备份: {args.backups}", file=sys.stderr)
        return 1

    actions = [f"w boot_{args.slot} {boot}"]
    if args.restore_seccfg:
        sec = args.backups / "seccfg.bin"
        if not sec.exists():
            sec = args.backups / "seccfg"
        if not sec.exists():
            print(f"[错误] 未找到 seccfg 备份: {args.backups}", file=sys.stderr)
            return 1
        actions.append(f"w seccfg {sec}")
    actions.append("reset")

    cmd = [sys.executable, str(args.mtk), "--noreconnect", "multi", ";".join(actions)]
    print("请按住【音量 +】并插入 USB 线进入 BROM...")
    print("执行回滚:", " ".join(cmd))
    return subprocess.run(cmd).returncode


if __name__ == "__main__":
    raise SystemExit(main())
