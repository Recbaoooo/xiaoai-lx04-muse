#!/usr/bin/env python3
"""Minimal fake adb binary for testing scripts/deploy-lx04.sh without real hardware."""

from __future__ import annotations

import os
import pathlib
import sys


def main() -> int:
    scenario = os.environ.get("FAKE_ADB_SCENARIO", "happy")
    log_path = os.environ.get("FAKE_ADB_LOG", "")
    args = sys.argv[1:]

    stdin_data = ""
    if "shell" in args and any("cat >" in a for a in args):
        stdin_data = sys.stdin.read()

    if log_path:
        with pathlib.Path(log_path).open("a", encoding="utf-8") as fh:
            fh.write(f"ARGV: {' '.join(args)}")
            if stdin_data:
                fh.write(f" | STDIN_LEN={len(stdin_data)}")
            fh.write("\n")

    if args == ["devices"]:
        print("List of devices attached")
        if scenario == "no_device":
            return 0
        if scenario == "two_devices":
            print("DEV1\tdevice")
            print("DEV2\tdevice")
            return 0
        print("FAKE001\tdevice")
        return 0

    if "-s" in args:
        idx = args.index("-s")
        args = args[:idx] + args[idx + 2 :]

    if args and args[0] == "install":
        print("Success")
        return 0
    if args and args[0] == "push":
        print("1 file pushed")
        return 0
    if args and args[0] == "tcpip":
        print("restarting in TCP mode port: 5555")
        return 0
    if args and args[0] == "shell":
        cmd = " ".join(args[1:])
        if "stat -c %u" in cmd:
            print("10045")
            return 0
        if "ip -4 addr show wlan0" in cmd:
            print("    inet 192.0.2.10/24 brd 192.0.2.255 scope global wlan0")
            return 0
        print("OK")
        return 0
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
