#!/usr/bin/env python3
"""Automated contract checks ensuring docs, versions, ES5, CSS, routes, and privacy stay aligned."""

from __future__ import annotations

import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def fail(msg: str) -> None:
    print(f"[FAIL] {msg}", file=sys.stderr)
    raise SystemExit(1)


def main() -> int:
    # 1. Version consistency across VERSION, server.py, package.json, AndroidManifest.xml, README.md
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    server_txt = (ROOT / "homelab-panel" / "server.py").read_text(encoding="utf-8")
    pkg_txt = (ROOT / "homelab-panel" / "admin-web" / "package.json").read_text(encoding="utf-8")
    manifest_txt = (ROOT / "lx04-shell" / "AndroidManifest.xml").read_text(encoding="utf-8")
    readme_txt = (ROOT / "README.md").read_text(encoding="utf-8")

    m_srv = re.search(r'FastAPI\([^)]*version="([^"]+)"', server_txt)
    m_pkg = re.search(r'"version":\s*"([^"]+)"', pkg_txt)
    m_vn = re.search(r'android:versionName="([^"]+)"', manifest_txt)
    m_vc = re.search(r'android:versionCode="(\d+)"', manifest_txt)

    if not m_srv or m_srv.group(1) != version:
        fail(f"server.py version mismatch: {m_srv.group(1) if m_srv else None} != {version}")
    if not m_pkg or m_pkg.group(1) != version:
        fail(f"package.json version mismatch: {m_pkg.group(1) if m_pkg else None} != {version}")
    if not m_vn or m_vn.group(1) != version:
        fail(f"AndroidManifest.xml versionName mismatch: {m_vn.group(1) if m_vn else None} != {version}")
    if not m_vc:
        fail("AndroidManifest.xml missing versionCode")
    vc = m_vc.group(1)
    if f"v{version}" not in readme_txt:
        fail(f"README.md missing v{version}")
    if f"当前为 `{vc}`" not in readme_txt:
        fail(f"README.md missing 当前为 `{vc}`")
    print(f"[OK] Version consistency: v{version} (versionCode={vc})")

    # 2. Strict ES5 check on homelab-panel/static/app.js
    js_txt = (ROOT / "homelab-panel" / "static" / "app.js").read_text(encoding="utf-8")
    for name, pat in {
        "let/const": r"\b(let|const)\s+[A-Za-z_$]",
        "arrow": r"=>",
        "template": r"`",
        "opt_chain": r"\?\.",
        "class": r"\bclass\s+[A-Z]",
    }.items():
        hits = [i + 1 for i, l in enumerate(js_txt.splitlines()) if re.search(pat, l) and not l.strip().startswith("//")]
        if hits:
            fail(f"ES5 violation ({name}) in app.js at lines {hits[:10]}")
    print("[OK] app.js strict ES5")

    # 3. Chrome 61 CSS check on voice overlay section
    css_txt = (ROOT / "homelab-panel" / "static" / "style.css").read_text(encoding="utf-8")
    v_start = css_txt.index(".overlay-area {")
    v_end = css_txt.index("DETAILS VIEW")
    v_css = css_txt[v_start:v_end]
    if re.search(r"\bgap\s*:", v_css) or re.search(r"\binset\s*:", v_css):
        fail("Chrome 61 incompatible gap:/inset: found in voice overlay CSS")
    print("[OK] style.css voice section Chrome 61 compatible")

    # 4. FastAPI route precedence: /media/* and /static/assets/* MUST precede app.mount("/static", ...)
    mount_pos = server_txt.find('app.mount("/static"')
    if mount_pos == -1:
        fail('server.py missing app.mount("/static")')
    for route in ('"/media/mascot/idle"', '"/media/mascot/idle_night"', '"/static/assets/mascot/idle.jpg"', '"/media/backgrounds/{fname}"'):
        pos = server_txt.find(route)
        if pos == -1 or pos > mount_pos:
            fail(f"Route {route} missing or registered after app.mount('/static')")
    print("[OK] FastAPI route precedence")

    # 5. AGENTS.md promises exist verbatim in code
    patch_txt = (ROOT / "unlock-adb" / "03_patch_boot.py").read_text(encoding="utf-8")
    flash_txt = (ROOT / "unlock-adb" / "04_flash_unlock.py").read_text(encoding="utf-8")
    deploy_txt = (ROOT / "scripts" / "deploy-lx04.sh").read_text(encoding="utf-8")
    boot_99z = (ROOT / "device-scripts" / "99z_lx04_services.sh").read_text(encoding="utf-8")
    for token, blob, label in [
        ("ALL SAFETY CHECKS PASSED", patch_txt, "03_patch_boot.py"),
        ("boot_magisk_adb_v4.img", patch_txt, "03_patch_boot.py"),
        ("--voice-token", deploy_txt, "deploy-lx04.sh"),
        ("--wifi-adb", deploy_txt, "deploy-lx04.sh"),
        ("wifi_adb.enable", boot_99z, "99z_lx04_services.sh"),
        ("required=True", flash_txt, "04_flash_unlock.py"),
    ]:
        if token not in blob:
            fail(f"Contract drift: {token!r} missing from {label}")
    for script in ("03_patch_boot.py", "04_flash_unlock.py", "restore_stock.py"):
        s_txt = (ROOT / "unlock-adb" / script).read_text(encoding="utf-8")
        if not re.search(r'"--slot"[^\n]*required=True', s_txt):
            fail(f"unlock-adb/{script} must enforce --slot required=True")
    print("[OK] AGENTS.md & unlock-adb contracts")

    # 6. Privacy scan across git ls-files
    priv_re = re.compile(
        r"核桃|银川|pangzhi|192\.168\.100|100\.99\.65|f290709e|dsh-web|magpie-web|"
        r"iStoreOS|muse-lx04|边牧|a4:39:b3|C0VM51784|Home-Ubuntu|/home/|/Users/|"
        r"@gmail|@qq|@163|BEGIN [A-Z ]*PRIVATE KEY|ssh-rsa "
    )
    files = subprocess.check_output(["git", "ls-files"], cwd=ROOT).decode("utf-8").splitlines()
    for rel in files:
        p = ROOT / rel
        if not p.is_file():
            continue
        if p.suffix.lower() in (".png", ".jpg", ".jpeg", ".mp4", ".bin", ".img", ".apk", ".ico", ".woff2", ".ttf"):
            continue
        if rel.startswith(("tests/",)):
            continue
        text = p.read_text(encoding="utf-8", errors="ignore")
        m = priv_re.search(text)
        if m:
            fail(f"Privacy leak match {m.group(0)!r} in tracked file: {rel}")
    print(f"[OK] Privacy scan clean ({len(files)} tracked files checked)")

    print("ALL_CONTRACTS_PASSED")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
