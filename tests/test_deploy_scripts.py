#!/usr/bin/env python3
"""Automated pre-flight & zero-mutation tests for scripts/deploy-lx04.sh using fake_adb.py."""

from __future__ import annotations

import os
import pathlib
import stat
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
DEPLOY = ROOT / "scripts" / "deploy-lx04.sh"
FAKE_ADB = ROOT / "tests" / "fake_adb.py"


def run_case(name: str, extra_args: list[str], scenario: str) -> tuple[int, str, str, str]:
    with tempfile.TemporaryDirectory() as td:
        tmp = pathlib.Path(td)
        bin_dir = tmp / "bin"
        bin_dir.mkdir()
        adb_shim = bin_dir / "adb"
        adb_shim.write_text(f'#!/usr/bin/env bash\nexec "{sys.executable}" "{FAKE_ADB}" "$@"\n', encoding="utf-8")
        adb_shim.chmod(adb_shim.stat().st_mode | stat.S_IXUSR)

        apk = tmp / "dummy.apk"
        apk.write_bytes(b"PK\x03\x04dummy")
        log_file = tmp / "adb.log"

        env = dict(os.environ)
        env["PATH"] = f"{bin_dir}:{env['PATH']}"
        env["FAKE_ADB_SCENARIO"] = scenario
        env["FAKE_ADB_LOG"] = str(log_file)

        res = subprocess.run(
            ["bash", str(DEPLOY), "--apk", str(apk), *extra_args],
            env=env,
            capture_output=True,
            text=True,
        )
        log = log_file.read_text(encoding="utf-8") if log_file.exists() else ""
        return res.returncode, res.stdout, res.stderr, log


def main() -> int:
    # 1. no_device -> exit 1, zero mutations
    rc, _, err, log = run_case("no_device", ["--server", "http://192.0.2.5:8088"], "no_device")
    assert rc == 1 and "0 台" in err and "install" not in log and "push" not in log, (rc, err, log)
    print("[OK] no_device rejected with zero mutations")

    # 2. two_devices -> exit 1, zero mutations
    rc, _, err, log = run_case("two_devices", ["--server", "http://192.0.2.5:8088"], "two_devices")
    assert rc == 1 and "2 台" in err and "install" not in log and "push" not in log, (rc, err, log)
    print("[OK] two_devices rejected with zero mutations")

    # 3. bad_server_url -> exit 1, zero mutations
    rc, _, err, log = run_case("bad_server", ["--server", "ftp://bad host"], "happy")
    assert rc == 1 and "无效" in err and log == "", (rc, err, log)
    print("[OK] bad_server_url rejected with zero mutations")

    # 4. non-ASCII voice token -> exit 1, zero mutations
    rc, _, err, log = run_case("bad_token", ["--server", "http://192.0.2.5:8088", "--voice-token", "中文令牌"], "happy")
    assert rc == 1 and "ASCII" in err and log == "", (rc, err, log)
    print("[OK] bad_voice_token_non_ascii rejected with zero mutations")

    # 5. happy_path_default -> grants RECORD_AUDIO, does NOT enable wifi_adb.enable
    rc, out, err, log = run_case("happy_default", ["--server", "http://192.0.2.5:8088"], "happy")
    assert rc == 0, (rc, out, err, log)
    assert "pm grant com.lx04.homelabpanel android.permission.RECORD_AUDIO" in log
    assert "server.conf" in log
    assert "wifi_adb.enable" not in log
    assert "voice_token.conf" not in log
    print("[OK] happy_path_default (opt-in Wi-Fi ADB untouched)")

    # 6. happy_path_token_and_wifi -> token passed via stdin (NOT argv), wifi_adb.enable touched
    secret = "SecretToken_Test.123"
    rc, out, err, log = run_case(
        "happy_token_wifi",
        ["--server", "http://192.0.2.5:8088", "--voice-token", secret, "--wifi-adb"],
        "happy",
    )
    assert rc == 0, (rc, out, err, log)
    assert secret not in log, "Token leaked into adb argv!"
    assert secret not in out and secret not in err, "Token leaked into output!"
    assert "voice_token.conf" in log and f"STDIN_LEN={len(secret)}" in log
    assert "chmod 0600 /data/data/com.lx04.homelabpanel/files/voice_token.conf" in log
    assert "touch /data/adb/lx04/wifi_adb.enable" in log
    print("[OK] happy_path_token_and_wifi (token secret kept out of argv/logs)")

    print("ALL_DEPLOY_SCRIPT_TESTS_PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
