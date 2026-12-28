#!/usr/bin/env python3
"""Step 2: Backup all critical stock partitions from XiaoAI LX04 via BROM (mtkclient).

Safety guarantees:
  1) Passes `--noreconnect` AFTER `rl` to avoid Stage2 PID_2001 high-speed reconnect bug.
  2) Refuses to overwrite an existing verified backup directory unless `--force` is passed.
  3) Strictly verifies ALL 6 critical partitions (boot_a/b == 16 MB, seccfg/nvram/proinfo/para > 0)
     and writes `manifest.json` with size + SHA256. Returns non-zero if any critical file is missing.
"""

from __future__ import annotations

import argparse
import datetime as dt
import hashlib
import json
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_MTK = ROOT_DIR / "tools" / "mtkclient" / "mtk.py"
DEFAULT_BACKUP_DIR = ROOT_DIR / "backups" / "stock_critical"
SKIP_PARTS = "system_a,system_b,vendor_a,vendor_b,userdata"
EXPECTED_BOOT_SIZE = 16 * 1024 * 1024
CRITICAL_PARTITIONS = ("boot_a", "boot_b", "seccfg", "nvram", "proinfo", "para")


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def _find_part(backup_dir: Path, part: str) -> Path | None:
    for cand in (backup_dir / f"{part}.bin", backup_dir / f"{part}.img", backup_dir / part):
        if cand.exists():
            return cand
    return None


def detect_active_slot_heuristic(backup_dir: Path) -> str:
    """Heuristic guess from misc/para metadata. Always verify manually before flashing."""
    para = _find_part(backup_dir, "para")
    if para is None or para.stat().st_size < 0x820:
        return "unknown"
    data = para.read_bytes()
    ctrl = data[0x800:0x820]
    suffix = ctrl[:4].split(b"\x00", 1)[0].decode("ascii", errors="ignore")
    if suffix in ("_a", "_b"):
        return suffix[1:]
    return "unknown"


def main() -> int:
    parser = argparse.ArgumentParser(description="Backup XiaoAI LX04 critical stock partitions via BROM")
    parser.add_argument("--mtk", type=Path, default=DEFAULT_MTK, help="Path to mtkclient/mtk.py")
    parser.add_argument("--out", type=Path, default=DEFAULT_BACKUP_DIR, help="Output backup directory")
    parser.add_argument("--skip", default=SKIP_PARTS, help="Comma-separated large partitions to skip")
    parser.add_argument("--force", action="store_true", help="Allow overwriting an existing verified backup")
    parser.add_argument("--yes", action="store_true", help="Skip interactive prompt")
    args = parser.parse_args()

    if not args.mtk.exists():
        print(f"[错误] 未找到 mtk.py: {args.mtk}\n请先运行 01_setup_env.sh / 01_setup_env.ps1", file=sys.stderr)
        return 1

    manifest_path = args.out / "manifest.json"
    if manifest_path.exists() and not args.force:
        print(
            f"[安全中止] 检测到已有已验证备份清单: {manifest_path}\n"
            "为防止意外覆盖完好备份，如需重新备份请指定新目录 (--out) 或显式传入 --force。",
            file=sys.stderr,
        )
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

    print("\n=================================================================")
    print("正在严格校验 6 个关键分区并生成 manifest.json ...")
    parts_meta: dict[str, dict[str, object]] = {}
    errors: list[str] = []
    for part in CRITICAL_PARTITIONS:
        p = _find_part(args.out, part)
        if p is None:
            print(f"  [缺失] {part}")
            errors.append(f"missing {part}")
            continue
        size = p.stat().st_size
        if part in ("boot_a", "boot_b") and size != EXPECTED_BOOT_SIZE:
            print(f"  [异常] {p.name:<14} {size:>10} bytes (期望 {EXPECTED_BOOT_SIZE})")
            errors.append(f"invalid size for {part}: {size}")
            continue
        if size <= 0:
            print(f"  [异常] {p.name:<14} 0 bytes")
            errors.append(f"empty file for {part}")
            continue
        digest = _sha256_file(p)
        parts_meta[part] = {"file": p.name, "size": size, "sha256": digest}
        print(f"  [OK]   {p.name:<14} {size:>10} bytes  sha256={digest[:12]}...")

    if errors:
        print(f"\n[校验失败] 备份不完整 ({len(errors)} 项问题)：{', '.join(errors)}", file=sys.stderr)
        return 1

    manifest = {
        "utc_time": dt.datetime.now(dt.timezone.utc).isoformat(),
        "verified": True,
        "partitions": parts_meta,
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")

    slot = detect_active_slot_heuristic(args.out)
    print(f"\n[完成] 6 个关键分区全部校验通过，已写入 {manifest_path}")
    if slot != "unknown":
        print(f"启发式推测活跃槽位: _{slot}（仅供参考！刷机前请务必人工确认 ro.boot.slot_suffix 或对比 boot_a/boot_b）")
    else:
        print("无法自动判定活跃槽位，请人工确认活跃槽位（通常为 _a，可对比 boot_a/boot_b 或读取 getprop ro.boot.slot_suffix）。")
    print("请立即将整个 backups/stock_critical 目录离线备份到网盘或移动硬盘！")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
