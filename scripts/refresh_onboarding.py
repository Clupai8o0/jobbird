#!/usr/bin/env python3
"""Re-run the jobbird onboarding wizard.

Opens the dashboard's /onboarding route in your default browser. The wizard
pre-fills with whatever is already in runtime_config.json, so this is a
"refresh / re-tune" flow — your existing settings are not wiped.

If you want to *also* clear runtime_config.json back to factory defaults
before re-running, use ``--reset-config`` (delegates to scripts/reset_config.py).

Usage:
    python scripts/refresh_onboarding.py
    python scripts/refresh_onboarding.py --url http://localhost:3001
    python scripts/refresh_onboarding.py --reset-config --yes
"""

import argparse
import subprocess
import sys
import webbrowser
from pathlib import Path

DEFAULT_URL = "http://localhost:3000/onboarding"
RESET_SCRIPT = Path(__file__).parent / "reset_config.py"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument(
        "--url",
        default=DEFAULT_URL,
        help=f"Onboarding URL to open (default: {DEFAULT_URL})",
    )
    parser.add_argument(
        "--reset-config",
        action="store_true",
        help="Delete runtime_config.json before opening the wizard.",
    )
    parser.add_argument(
        "--yes",
        "-y",
        action="store_true",
        help="Skip the confirmation prompt for --reset-config.",
    )
    parser.add_argument(
        "--no-open",
        action="store_true",
        help="Don't actually open the browser (print the URL instead).",
    )
    args = parser.parse_args()

    if args.reset_config:
        cmd = [sys.executable, str(RESET_SCRIPT)]
        if args.yes:
            cmd.append("--yes")
        result = subprocess.run(cmd)
        if result.returncode != 0:
            sys.exit(result.returncode)

    if args.no_open:
        print(args.url)
        return

    print(f"Opening {args.url}")
    opened = webbrowser.open(args.url)
    if not opened:
        print(
            "Could not launch a browser automatically. "
            f"Open this URL manually: {args.url}",
            file=sys.stderr,
        )
        sys.exit(1)


if __name__ == "__main__":
    main()
