#!/usr/bin/env python3
"""Store a LinkedIn session cookie in the macOS Keychain.

LinkedIn scraping is *disabled by default* — flip ``sources_enabled.linkedin``
to true on the Sources page only after running this script.

To get the cookie:
    1. Open linkedin.com in your normal browser, signed in.
    2. DevTools → Application → Cookies → ``https://www.linkedin.com``
    3. Copy the value of ``li_at`` (the authentication cookie).
    4. (Optional) also copy ``JSESSIONID`` — some LinkedIn endpoints check it.

Usage:
    uv run python scripts/refresh_linkedin_cookie.py
"""

from __future__ import annotations

import getpass
import sys

import keyring

from jobbird.config import get_settings


def main() -> int:
    s = get_settings()
    print("Paste your LinkedIn 'li_at' cookie value.")
    print(f"  Service: {s.keychain_service}")
    print(f"  Key:     {s.linkedin_li_at_key}")
    print()
    li_at = getpass.getpass("li_at (input hidden): ").strip()
    if not li_at:
        print("Empty input — aborting.", file=sys.stderr)
        return 1
    keyring.set_password(s.keychain_service, s.linkedin_li_at_key, li_at)
    print("li_at saved.")

    print()
    print("Optional: paste 'JSESSIONID' (press Enter to skip).")
    jsess = getpass.getpass("JSESSIONID (input hidden): ").strip()
    if jsess:
        keyring.set_password(s.keychain_service, s.linkedin_jsessionid_key, jsess)
        print("JSESSIONID saved.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
