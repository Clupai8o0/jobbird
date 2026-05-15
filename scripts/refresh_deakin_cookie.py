#!/usr/bin/env python3
"""Store a DeakinTalent session cookie in the macOS Keychain.

Samridh's credentials never live in this codebase — get the cookie value out
of your logged-in browser (DevTools → Application → Cookies → 'sessionid'
on deakintalent.deakin.edu.au), then paste it when prompted.

Usage:
    uv run python scripts/refresh_deakin_cookie.py
"""

from __future__ import annotations

import getpass
import sys

import keyring

from jobbird.config import get_settings


def main() -> int:
    s = get_settings()
    print("Paste the DeakinTalent 'sessionid' cookie value.")
    print(f"  Service: {s.keychain_service}")
    print(f"  Key:     {s.deakin_cookie_key}")
    print()
    value = getpass.getpass("Cookie (input hidden): ").strip()
    if not value:
        print("Empty input — aborting.", file=sys.stderr)
        return 1
    keyring.set_password(s.keychain_service, s.deakin_cookie_key, value)
    print("Saved to macOS Keychain.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
