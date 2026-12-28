#!/usr/bin/env python3
"""Step 2: Backup all critical stock partitions from XiaoAI LX04 via BROM (mtkclient).

Handles two known mtkclient pitfalls automatically:
  1) Passes `--noreconnect` AFTER the subcommand (`rl ... --noreconnect`) so Stage2
     PID_2001 high-speed reconnect bug is avoided.
  2) Prints clear instructions to unplug stale PID_2001 handles before holding Vol+ to enter BROM.
"""

from __future__ import annotations

import argparse
import struct
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_MTK = ROOT_DIR / "tools" / "mtkclient" / "mtk.py"
DEFAULT_BACKUP_DIR = ROOT_DIR / "backups" / "stock_critical"
SKIP_PARTS = "system_a,system_b,vendor_a,vendor_b,userdata"


def detect_active_slot(backup_dir: Path) -> str:
    """Best-effort detection of active A/B slot from para partition boot_ctrl metadata."""
    para = backup_dir / "para.bin"
    if not para.exists():
        para = backup_dir / "para"
    if not para.exists() or para.stat().st_size < 0x820:
        return "unknown"
    data = para.read_bytes()
    # Android A/B bootloader_control sits at offset 0x800 in misc/para
    ctrl = data[0x800:0x820]
    magic = ctrl[4:8]
    if magic == b"\x42\x43\x41\x42":  # "BCAB" little-endian
        # slot_info[0] at offset 16, slot_info[1] at offset 20 (priority is low 4 bits)
        p_a = ctrl[16] & 0x0F
        p_b = ctrl[20] & 0x0F
        if p_a > p_b:
            return "a"
        if p_b > p_a:
            return "b"
    # Fallback: check magic in boot_ctrl suffix string
    suffix = ctrl[:4].split(b"\x00", 1)[0].decode("ascii", errors="ignore")
    if suffix in ("_a", "_b"):
        return suffix[1:]
    return "unknown"


def main() -> int:
    parser = argparse.ArgumentParser(description="Backup XiaoAI LX04 critical stock partitions via BROM")
    parser.add_argument("--mtk", type=Path, default=DEFAULT_MTK, help="Path to mtkclient/mtk.py")
    parser.add_argument("--out", type=Path, default=DEFAULT_BACKUP_DIR, help="Output backup directory")
    parser.add_argument("--skip", default=SKIP_PARTS, help="Comma-separated large partitions to skip")
    parser.add_argument("--yes", action="store_true", help="Skip interactive prompt")
    args = parser.parse_args()

    if not args.mtk.exists():
        print(f"[错误] 未找到 mtk.py: {args.mtk}\n请先运行 01_setup_env.sh / 01_setup_env.ps1", file=sys.stderr)
        return 1

    args.out.mkdir(parents=True, exist_ok=True)
    print("=================================================================")
    print("XiaoAI LX04 原厂关键分区备份（约 225 MB，耗时约 7 分钟）")
    print("=================================================================")
    print("操作步骤：")
    print("  1. 如果音箱刚刚连接过 mtkclient（残留在 PID_2001），先拔掉 USB 线等待 3 秒。")
    print("  2. 保持音箱完全断电（拔掉电源适配器，仅用数据线）。")
    print("  3. 按 Enter 开始监听后，按住音箱顶部【音量 +】键不放，再插入 PC USB 线。")
    print("  4. 看到开始读取分区进度条后即可松开音量 +。")
    print(f"\n输出目录（已加入 .gitignore，请务必妥善离线保管）：{args.out}")
    if not args.yes:
        input("\n准备好后按 Enter 开始监听 BROM... ")

    # IMPORTANT: For single subcommands like `rl`, `--noreconnect` MUST come AFTER `rl`.
    cmd = [
        sys.executable,
        str(args.mtk),
        "rl",
        str(args.out),
        "--skip",
        args.skip,
        "--noreconnect",
        "--write_preloader_to_file",
    ]
    print("\n执行命令:", " ".join(cmd))
    res = subprocess.run(cmd)
    if res.returncode != 0:
        print("\n[失败] BROM 备份未完成，请拔掉 USB 确认设备从 PID_2001 消失后重试。", file=sys.stderr)
        return res.returncode

    slot = detect_active_slot(args.out)
    print("\n=================================================================")
    print("备份完成！关键文件检查：")
    for name in ("boot_a.bin", "boot_b.bin", "seccfg.bin", "nvram.bin", "proinfo.bin", "para.bin"):
        p = args.out / name
        if p.exists():
            print(f"  [OK] {name:<14} {p.stat().st_size:>10} bytes")
        else:
            p2 = args.out / name.replace(".bin", "")
            if p2.exists():
                print(f"  [OK] {p2.name:<14} {p2.stat().st_size:>10} bytes")
    print(f"\n推断当前活跃槽位: _{slot}" if slot != "unknown" else "\n无法自动判定活跃槽位，请核对 boot_a / boot_b 编译时间。")
    print("请立即将整个 backups/stock_critical 目录离线备份到网盘或移动硬盘！")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
