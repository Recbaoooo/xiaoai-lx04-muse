#!/usr/bin/env python3
"""Restricted runner for the Meta Muse Linux Device SDK (musegadget).

Disables built-in arbitrary shell/filesystem commands (system.run, file.read,
file.write, device.health) by default so Muse can only invoke explicitly
registered drop-in commands (such as lx04.briefing and lx04.panel) or any
built-ins explicitly allowlisted via MUSEGADGET_ALLOW_BUILTINS / --allow-builtins.

Installed alongside musegadget without modifying Meta's package files.
"""

from __future__ import annotations

import argparse
import logging
import os
import sys
from collections.abc import Iterable

from musegadget import __version__, commands, config, device_guide, identity, tls
from musegadget.executor import COMMAND_SPECS, Account, Executor, error
from musegadget.link_client import (
    DEFAULT_MODEL_ID,
    DEFAULT_MODEL_NAME,
    MAX_CONTROL_MESSAGE_BYTES,
    REGISTER_ID_BYTES,
    DeviceDescription,
    encode_message,
)
from musegadget.service import Service, run_service

log = logging.getLogger("musegadget.restricted")

RESTRICTED_GUIDE = """# LX04 Smart Speaker Bridge (Restricted)

This device is a restricted Linux bridge for a Xiaomi XiaoAI Touchscreen Speaker (LX04).
It exposes only the explicitly registered speaker commands listed by this device.

## Policy

- Arbitrary shell execution (`system.run`) and filesystem access (`file.read`, `file.write`) are disabled by device policy.
- Use `lx04.briefing` to save, play, or query cached briefings. When using `action='play'` in a voice call, call it immediately and do not also read the briefing text aloud in your voice reply (and do not call `play` after already reading it aloud). Always pass `message_id` on `save` when available.
- Use `lx04.panel` to control volume (`volume_up`, `volume_down`, `volume_set`, `volume_get`), display mode, theme, Aura style (`aura_mood`, `aura_surf`, `aura_font`), reminder text, audio playback, reload, or read speaker status. Reply with at most one brief confirmation sentence after invoking it.
"""


class RestrictedExecutor(Executor):
    """Executor that registers and runs only allowlisted built-ins plus drop-ins."""

    def __init__(
        self,
        account: Account,
        drop_ins: Iterable = (),
        allow_builtins: Iterable[str] = (),
    ) -> None:
        super().__init__(account, drop_ins)
        self.allow_builtins = {
            name.strip()
            for name in allow_builtins
            if name and name.strip() in COMMAND_SPECS
        }

    def specs(
        self,
        *,
        node_id: str = "",
        display_name: str = "",
        version: str = __version__,
        model_id: str = DEFAULT_MODEL_ID,
        model_name: str = DEFAULT_MODEL_NAME,
        guide: str | None = None,
    ) -> dict:
        specs = {k: COMMAND_SPECS[k] for k in sorted(self.allow_builtins)}
        device = DeviceDescription(
            node_id,
            display_name,
            version,
            specs,
            model_id,
            model_name,
            guide,
        )

        def fits() -> bool:
            encoded = encode_message(device.register_message("0" * REGISTER_ID_BYTES))
            return len(encoded) <= MAX_CONTROL_MESSAGE_BYTES

        if not fits():
            raise ValueError("device metadata and allowlisted commands exceed registration budget")

        admitted = {}
        for name, command in sorted(self._drop_ins.items()):
            specs[name] = command.spec
            if fits():
                admitted[name] = command
            else:
                del specs[name]
                log.warning(
                    "skipping command %s: link.register would exceed %d bytes",
                    name,
                    MAX_CONTROL_MESSAGE_BYTES,
                )
        self.drop_ins = admitted
        return specs

    def run(
        self,
        command: str,
        params: dict,
        timeout_ms: int | None = None,
        *,
        generation: int | None = None,
    ) -> dict:
        if command in COMMAND_SPECS and command not in self.allow_builtins:
            log.warning("blocked disabled built-in command: %s", command)
            return error(f"command disabled by device policy: {command}")
        if command not in self.allow_builtins and command not in self.drop_ins:
            log.warning("blocked unsupported command: %s", command)
            return error(f"unsupported command: {command}")
        return super().run(command, params, timeout_ms, generation=generation)


def _parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run musegadget with built-in shell/file commands disabled by default.",
    )
    parser.add_argument(
        "--run-as",
        default=os.environ.get("MUSEGADGET_RUN_AS") or os.environ.get("SUDO_USER"),
        help="account whose permissions drop-in commands run with",
    )
    parser.add_argument(
        "--allow-builtins",
        default=os.environ.get("MUSEGADGET_ALLOW_BUILTINS", ""),
        help="comma-separated built-in commands to re-enable (default: none)",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    args = _parse_args(argv)
    tls.client_context()

    if os.geteuid() == 0:
        if not args.run_as:
            print(
                "Pass --run-as ACCOUNT or set MUSEGADGET_RUN_AS.",
                file=sys.stderr,
            )
            return 1
        try:
            account = Account.lookup(args.run_as)
        except KeyError:
            print(
                f"Account {args.run_as!r} does not exist.",
                file=sys.stderr,
            )
            return 1
    else:
        account = Account.current()

    try:
        sdk_token = config.sdk_token()
    except ValueError as exc:
        log.warning("running without an SDK token: %s", exc)
        sdk_token = None

    drop_ins = commands.load(config.commands_dir())
    allow_list = [x.strip() for x in str(args.allow_builtins).split(",") if x.strip()]
    executor = RestrictedExecutor(account, drop_ins, allow_builtins=allow_list)
    guide = device_guide.check(RESTRICTED_GUIDE) if hasattr(device_guide, "check") else RESTRICTED_GUIDE
    log.info(
        "musegadget-restricted %s: run_as=%s allowed_builtins=%s drop_ins=%s",
        __version__,
        account.name,
        sorted(executor.allow_builtins),
        sorted(executor._drop_ins.keys()),
    )
    run_service(
        identity.load_or_create(),
        executor,
        sdk_token,
        make_service=lambda **kw: Service(**kw, guide=guide),
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
