#!/usr/bin/env python3
"""Guided interactive wizard for unlocking XiaoAI LX04 and enabling root ADB."""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
MTK_VENV_PY = ROOT / ".venv-mtk" / "bin" / "python"
MTK_VENV_WIN = ROOT / ".venv-mtk" / "Scripts" / "python.exe"


def _mtk_python() -> str:
    if MTK_VENV_PY.exists():
        return str(MTK_VENV_PY)
    if MTK_VENV_WIN.exists():
        return str(MTK_VENV_WIN)
    return sys.executable


def _ask_slot(prompt: str) -> str:
    while True:
        slot = input(prompt).strip().lower()
        if slot in ("a", "b"):
            return slot
        print("必须显式输入 a 或 b（可通过 getprop ro.boot.slot_suffix 确认，切勿盲猜）。")


def main() -> int:
    while True:
        print("\n================ XiaoAI LX04 解锁与 Root ADB 向导 ================")
        print("  1) 初始化环境 (Linux 运行 01_setup_env.sh)")
        print("  2) BROM 备份原厂关键分区 (02_backup_brom.py)")
        print("  3) 离线修补 boot 镜像 (03_patch_boot.py + 安全校验)")
        print("  4) 解锁 seccfg 并刷入修补 boot (04_flash_unlock.py)")
        print("  5) 补齐 Magisk 环境 + 精简防 OTA (05_debloat_and_magisk.sh)")
        print("  9) 紧急回滚原厂 boot (restore_stock.py)")
        print("  0) 退出")
        choice = input("请选择步骤 [0-5/9]: ").strip()

        if choice == "0":
            return 0
        elif choice == "1":
            subprocess.run(["bash", str(ROOT / "01_setup_env.sh")])
        elif choice == "2":
            subprocess.run([_mtk_python(), str(ROOT / "02_backup_brom.py")])
        elif choice == "3":
            slot = _ask_slot("活跃槽位 (必填 a/b): ")
            apk = input(f"Magisk-v27.0.apk 路径 (默认 {ROOT / 'tools' / 'Magisk-v27.0.apk'}): ").strip() or str(ROOT / "tools" / "Magisk-v27.0.apk")
            subprocess.run([sys.executable, str(ROOT / "03_patch_boot.py"), "--slot", slot, "--magisk-apk", apk])
        elif choice == "4":
            slot = _ask_slot("目标槽位 (必填 a/b): ")
            subprocess.run([_mtk_python(), str(ROOT / "04_flash_unlock.py"), "--slot", slot])
        elif choice == "5":
            subprocess.run(["bash", str(ROOT / "05_debloat_and_magisk.sh")])
        elif choice == "9":
            slot = _ask_slot("回滚槽位 (必填 a/b): ")
            subprocess.run([_mtk_python(), str(ROOT / "restore_stock.py"), "--slot", slot])
        else:
            print("无效选项。")


if __name__ == "__main__":
    raise SystemExit(main())
