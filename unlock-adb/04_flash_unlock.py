#!/usr/bin/env python3
"""Step 4: Unlock bootloader (seccfg) and flash patched boot image via BROM.

Hard safety gates (unless --force is explicitly passed):
  1. Verifies all 5+ critical stock backup files exist (boot_<slot> == 16 MB,
     seccfg, nvram, proinfo, para > 0), and verifies SHA256 against backup manifest.json if present.
  2. Verifies 03_patch_boot.py's build manifest JSON exists, passed all checks,
     matches `--slot`, and matches the patched image SHA256 (prevents flashing stale/wrong-slot images).
  3. Stages image to a safe temp path without spaces/semicolons before passing to mtkclient `multi`.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
DEFAULT_MTK = ROOT_DIR / "tools" / "mtkclient" / "mtk.py"
DEFAULT_BACKUPS = ROOT_DIR / "backups" / "stock_critical"
DEFAULT_IMG = ROOT_DIR / "build" / "boot_magisk_adb_v4.img"
EXPECTED_BOOT_SIZE = 16 * 1024 * 1024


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


def main() -> int:
    parser = argparse.ArgumentParser(description="Unlock seccfg and flash patched boot_<slot> via BROM")
    parser.add_argument("--slot", choices=("a", "b"), required=True, help="Target slot (must specify explicitly: a or b)")
    parser.add_argument("--img", type=Path, default=DEFAULT_IMG, help="Patched boot image")
    parser.add_argument("--backups", type=Path, default=DEFAULT_BACKUPS, help="Stock backup dir (verified present)")
    parser.add_argument("--mtk", type=Path, default=DEFAULT_MTK, help="Path to mtkclient/mtk.py")
    parser.add_argument("--force", action="store_true", help="Downgrade manifest mismatch errors to warnings (NOT recommended)")
    parser.add_argument("--yes", action="store_true", help="Skip confirmation prompt")
    args = parser.parse_args()

    def fail_or_warn(msg: str) -> None:
        if args.force:
            print(f"[警告 --force] {msg}", file=sys.stderr)
        else:
            print(f"[安全中止] {msg}", file=sys.stderr)
            raise SystemExit(1)

    if not args.img.exists() or args.img.stat().st_size != EXPECTED_BOOT_SIZE:
        print(f"[错误] 修补镜像不存在或大小不是 {EXPECTED_BOOT_SIZE} bytes: {args.img}", file=sys.stderr)
        return 1
    if not args.mtk.exists():
        print(f"[错误] 未找到 mtk.py: {args.mtk}", file=sys.stderr)
        return 1

    # Gate 1: Verify all 5 critical stock backup files
    required_parts = (f"boot_{args.slot}", "seccfg", "nvram", "proinfo", "para")
    missing = []
    for part in required_parts:
        p = _find_part(args.backups, part)
        if p is None or p.stat().st_size <= 0:
            missing.append(part)
        elif part == f"boot_{args.slot}" and p.stat().st_size != EXPECTED_BOOT_SIZE:
            missing.append(f"{part}(bad_size)")
    if missing:
        fail_or_warn(f"原厂备份目录 {args.backups} 缺失或损坏关键分区: {', '.join(missing)}")

    backup_manifest = args.backups / "manifest.json"
    if backup_manifest.exists():
        bm = json.loads(backup_manifest.read_text(encoding="utf-8"))
        parts_meta = bm.get("partitions") or {}
        for part in (f"boot_{args.slot}", "seccfg"):
            p = _find_part(args.backups, part)
            expected_hash = (parts_meta.get(part) or {}).get("sha256")
            if p is not None and expected_hash:
                actual_hash = _sha256_file(p)
                if actual_hash != expected_hash:
                    fail_or_warn(f"备份文件 {p.name} SHA256 与 manifest.json 不一致！")
    else:
        fail_or_warn(f"未找到备份校验清单 {backup_manifest}（建议使用新版 02_backup_brom.py 重新备份核验）")

    # Gate 2: Verify 03_patch_boot.py build manifest (slot + SHA256)
    img_manifest = args.img.with_suffix(".json")
    if not img_manifest.exists():
        fail_or_warn(f"未找到修补构建清单 {img_manifest}（请使用新版 03_patch_boot.py 重新生成镜像）")
    else:
        im = json.loads(img_manifest.read_text(encoding="utf-8"))
        if not im.get("checks_passed"):
            fail_or_warn(f"构建清单未标记 checks_passed=true: {img_manifest}")
        if im.get("slot") != args.slot:
            fail_or_warn(f"槽位不匹配！镜像是针对 slot=_{im.get('slot')} 修补的，但你要刷入 slot=_{args.slot}！")
        actual_img_hash = _sha256_file(args.img)
        if im.get("output_sha256") and actual_img_hash != im.get("output_sha256"):
            fail_or_warn(f"修补镜像 SHA256 与构建清单不一致（文件可能被替换或损坏）！")

    print("=================================================================")
    print(f"准备解锁 seccfg 并刷入 boot_{args.slot}: {args.img}")
    print("⚠️  严重警告：LX04 没有电池！刷写期间切勿断电或拔掉 USB 数据线！")
    print("提示：首次开机出现约 5 秒 Orange State 为解锁后的正常提示。")
    print("若刷完停在黑屏未自动重启，等待写入日志彻底结束后再拔插 USB（不按任何按键）。")
    print("=================================================================")
    if not args.yes:
        ans = input("确认已离线保管原厂备份且理解风险？输入 yes 继续: ").strip().lower()
        if ans != "yes":
            print("已取消。")
            return 0

    with tempfile.TemporaryDirectory(prefix="lx04_flash_") as td:
        safe_img = Path(td) / f"boot_{args.slot}_patched.img"
        shutil.copy2(args.img, safe_img)
        # IMPORTANT: For `multi`, `--noreconnect` MUST come BEFORE `multi`.
        cmd = [
            sys.executable,
            str(args.mtk),
            "--noreconnect",
            "multi",
            f"da seccfg unlock;w boot_{args.slot} {safe_img};reset",
        ]
        print("请按住【音量 +】并插入 USB 线进入 BROM...")
        print("执行命令:", " ".join(cmd))
        rc = subprocess.run(cmd).returncode
        if rc != 0:
            print(
                f"\n[失败] 刷写返回非零退出码 ({rc})。请不要慌张：保持冷静拔掉 USB 3 秒后，"
                f"可用 restore_stock.py --slot {args.slot} 回滚原厂镜像。",
                file=sys.stderr,
            )
        return rc


if __name__ == "__main__":
    raise SystemExit(main())
