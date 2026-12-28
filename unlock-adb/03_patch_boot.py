#!/usr/bin/env python3
"""Step 3: Offline patch stock boot_a/boot_b with Magisk v27.0 + promptless root ADB (v4).

Performs ALL 5 mandatory pre-flash safety checks before outputting the image:
  1. Output size == 16,777,216 bytes (16 MB)
  2. Patched kernel zImage contains `want_initramfs` == 1
  3. Patched kernel zImage contains `skip_initramfs` == 0
  4. Patched ramdisk cpio passes `magiskboot cpio ramdisk.cpio test` (status == 1)
  5. All injected shell/rc overlay files use strict Unix LF endings (zero CR bytes)
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent
OVERLAY_DIR = ROOT_DIR / "overlay"
DEFAULT_BACKUP_DIR = ROOT_DIR / "backups" / "stock_critical"
DEFAULT_OUT = ROOT_DIR / "build" / "boot_magisk_adb_v4.img"
EXPECTED_BOOT_SIZE = 16 * 1024 * 1024

HEX_SKIP = "736B69705F696E697472616D667300"  # "skip_initramfs\0"
HEX_WANT = "77616E745F696E697472616D667300"  # "want_initramfs\0"


def _run(cmd: list[str], cwd: Path | None = None, check: bool = True) -> subprocess.CompletedProcess[str]:
    res = subprocess.run(cmd, cwd=str(cwd) if cwd else None, capture_output=True, text=True)
    if check and res.returncode != 0:
        raise RuntimeError(f"Command failed ({res.returncode}): {' '.join(cmd)}\nSTDOUT: {res.stdout}\nSTDERR: {res.stderr}")
    return res


def _to_lf_bytes(path: Path) -> bytes:
    raw = path.read_bytes()
    return raw.replace(b"\r\n", b"\n").replace(b"\r", b"\n")


def _find_boot_file(backup_dir: Path, slot: str) -> Path:
    for name in (f"boot_{slot}.bin", f"boot_{slot}.img", f"boot_{slot}"):
        p = backup_dir / name
        if p.exists():
            return p
    raise FileNotFoundError(f"Stock boot image for slot '{slot}' not found in {backup_dir}")


def _find_magiskboot(explicit: Path | None, work_dir: Path, magisk_apk: Path) -> Path:
    if explicit and explicit.exists():
        return explicit
    found = shutil.which("magiskboot")
    if found:
        return Path(found)
    # Try extracting x86_64/arm64 magiskboot from Magisk APK (Linux hosts)
    if sys.platform.startswith("linux"):
        with zipfile.ZipFile(magisk_apk, "r") as zf:
            for cand in ("lib/x86_64/libmagiskboot.so", "lib/arm64-v8a/libmagiskboot.so"):
                if cand in zf.namelist():
                    out = work_dir / "magiskboot"
                    out.write_bytes(zf.read(cand))
                    out.chmod(0o755)
                    return out
    raise FileNotFoundError(
        "magiskboot not found. Pass --magiskboot <path> (on Windows use magiskboot.exe from LeaflightStudio/magiskboot_build)."
    )


def _check_kernel_strings(img_path: Path, magiskboot: Path) -> tuple[int, int]:
    with tempfile.TemporaryDirectory(prefix="lx04_verify_") as td:
        tmp = Path(td)
        shutil.copy2(img_path, tmp / "check.img")
        _run([str(magiskboot), "unpack", "check.img"], cwd=tmp)
        k = (tmp / "kernel").read_bytes()
        # Try gzip decompression if compressed
        if k.startswith(b"\x1f\x8b"):
            k = gzip.decompress(k)
        skip_cnt = k.count(b"skip_initramfs\x00")
        want_cnt = k.count(b"want_initramfs\x00")
        return skip_cnt, want_cnt


def main() -> int:
    parser = argparse.ArgumentParser(description="Offline patch XiaoAI LX04 boot image with Magisk v27.0 + root ADB v4")
    parser.add_argument("--slot", choices=("a", "b"), default="a", help="Active A/B slot (default: a)")
    parser.add_argument("--boot", type=Path, help="Explicit stock boot_<slot>.bin path")
    parser.add_argument("--backups", type=Path, default=DEFAULT_BACKUP_DIR, help="Stock backup dir")
    parser.add_argument("--magisk-apk", type=Path, required=True, help="Path to official Magisk-v27.0.apk")
    parser.add_argument("--magiskboot", type=Path, help="Path to magiskboot / magiskboot.exe")
    parser.add_argument("--adbkey-pub", type=Path, default=Path.home() / ".android" / "adbkey.pub", help="Path to your adbkey.pub")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT, help="Output patched boot image path")
    args = parser.parse_args()

    boot_src = args.boot if args.boot else _find_boot_file(args.backups, args.slot)
    if not boot_src.exists():
        print(f"[错误] 找不到原厂 boot 镜像: {boot_src}", file=sys.stderr)
        return 1
    if not args.magisk_apk.exists():
        print(f"[错误] 找不到 Magisk APK: {args.magisk_apk}", file=sys.stderr)
        return 1
    if not args.adbkey_pub.exists():
        print(f"[错误] 找不到 ADB 公钥: {args.adbkey_pub}\n请先运行: adb keygen ~/.android/adbkey", file=sys.stderr)
        return 1

    orig_bytes = boot_src.read_bytes()
    orig_sha1 = hashlib.sha1(orig_bytes).hexdigest()
    print(f"原厂镜像: {boot_src} ({len(orig_bytes)} bytes, SHA1={orig_sha1})")

    with tempfile.TemporaryDirectory(prefix="lx04_patch_") as td:
        work = Path(td)
        magiskboot = _find_magiskboot(args.magiskboot, work, args.magisk_apk)
        print(f"使用 magiskboot: {magiskboot}")

        shutil.copy2(boot_src, work / "boot.img")
        print("[1/5] 解包原厂 boot.img ...")
        _run([str(magiskboot), "unpack", "boot.img"], cwd=work)

        print("[2/5] 修补内核 skip_initramfs -> want_initramfs ...")
        _run([str(magiskboot), "hexpatch", "kernel", HEX_SKIP, HEX_WANT], cwd=work)

        print("[3/5] 提取 Magisk v27.0 armeabi-v7a 组件与 v4 ADB 注入脚本 ...")
        with zipfile.ZipFile(args.magisk_apk, "r") as zf:
            (work / "magiskinit").write_bytes(zf.read("lib/armeabi-v7a/libmagiskinit.so"))
            (work / "magisk32").write_bytes(zf.read("lib/armeabi-v7a/libmagisk32.so"))
            (work / "stub.apk").write_bytes(zf.read("assets/stub.apk"))

        _run([str(magiskboot), "compress=xz", "magisk32", "magisk32.xz"], cwd=work)
        _run([str(magiskboot), "compress=xz", "stub.apk", "stub.xz"], cwd=work)

        # Prepare strict-LF overlay files & merged adb_keys (full line + bare 700-byte base64 key)
        rc_bytes = _to_lf_bytes(OVERLAY_DIR / "init.adb.rc")
        sh_bytes = _to_lf_bytes(OVERLAY_DIR / "enable_adb.sh")
        pub_line = args.adbkey_pub.read_text(encoding="utf-8").strip().splitlines()[0].strip()
        bare_key = pub_line.split()[0]
        merged_keys = f"{pub_line}\n{bare_key}\n".encode("utf-8")

        (work / "init.adb.rc").write_bytes(rc_bytes)
        (work / "enable_adb.sh").write_bytes(sh_bytes)
        (work / "adbkey.pub").write_bytes((pub_line + "\n").encode("utf-8"))
        (work / "adb_keys").write_bytes(merged_keys)

        magisk_cfg = (
            "KEEPVERITY=true\n"
            "KEEPFORCEENCRYPT=true\n"
            "RECOVERYMODE=false\n"
            f"SHA1={orig_sha1}\n"
        )
        (work / "config").write_text(magisk_cfg, encoding="utf-8")

        # Ensure ramdisk.cpio exists (legacy SAR may have empty or no ramdisk)
        if not (work / "ramdisk.cpio").exists():
            (work / "ramdisk.cpio").write_bytes(b"")

        print("[4/5] 注入 ramdisk.cpio (Magisk + v4 ADB overlay) ...")
        cpio_cmds = [
            "add 0750 init magiskinit",
            "mkdir 0750 overlay.d",
            "mkdir 0750 overlay.d/sbin",
            "add 0644 overlay.d/init.adb.rc init.adb.rc",
            "add 0755 overlay.d/sbin/enable_adb.sh enable_adb.sh",
            "add 0644 overlay.d/sbin/adbkey.pub adbkey.pub",
            "add 0644 overlay.d/adb_keys adb_keys",
            "add 0644 overlay.d/sbin/magisk32.xz magisk32.xz",
            "add 0644 overlay.d/sbin/stub.xz stub.xz",
            "mkdir 000 .backup",
            "add 000 .backup/.magisk config",
        ]
        _run([str(magiskboot), "cpio", "ramdisk.cpio", *cpio_cmds], cwd=work)

        # Verify cpio test == 1
        test_res = _run([str(magiskboot), "cpio", "ramdisk.cpio", "test"], cwd=work, check=False)
        if test_res.returncode != 1:
            raise RuntimeError(f"安全校验失败：cpio test 返回 {test_res.returncode}（期望 1）")

        # Verify zero CR bytes in overlay scripts
        for fname in ("init.adb.rc", "enable_adb.sh", "adbkey.pub", "adb_keys"):
            if b"\r" in (work / fname).read_bytes():
                raise RuntimeError(f"安全校验失败：{fname} 含有 Windows CRLF (\\r) 换行符")

        print("[5/5] 重打包镜像并执行 5 项刷前强制校验 ...")
        _run([str(magiskboot), "repack", "boot.img", "new-boot.img"], cwd=work)
        new_boot = work / "new-boot.img"
        size = new_boot.stat().st_size
        if size < EXPECTED_BOOT_SIZE:
            # Pad with zeros if repack omitted trailing zeros, matching original 16MB partition
            if size > EXPECTED_BOOT_SIZE:
                raise RuntimeError(f"镜像超出 16MB 分区限制: {size}")
            with new_boot.open("ab") as fh:
                fh.write(b"\x00" * (EXPECTED_BOOT_SIZE - size))
        elif size > EXPECTED_BOOT_SIZE:
            raise RuntimeError(f"安全校验失败：镜像大于 16MB ({size} bytes)")

        skip_cnt, want_cnt = _check_kernel_strings(new_boot, magiskboot)
        if skip_cnt != 0 or want_cnt != 1:
            raise RuntimeError(
                f"安全校验失败：内核补丁异常 (skip_initramfs={skip_cnt}, want_initramfs={want_cnt}，期望 0 / 1)"
            )

        args.out.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(new_boot, args.out)

    print("\n=================================================================")
    print("ALL 5 SAFETY CHECKS PASSED!")
    print(f"  1. Size          : {args.out.stat().st_size} bytes (== 16,777,216)")
    print("  2. want_initramfs: 1")
    print("  3. skip_initramfs: 0")
    print("  4. cpio test     : 1 (Magisk patched)")
    print("  5. Line endings  : strict Unix LF (zero CR)")
    print(f"输出镜像: {args.out}")
    print("=================================================================")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
