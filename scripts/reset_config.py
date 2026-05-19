#!/usr/bin/env python3
"""Reset runtime_config.json to factory defaults.

Deletes the persisted config file so the next server start regenerates it
from the coded defaults in jobbird/runtime_config.py.

Usage:
    python scripts/reset_config.py          # interactive prompt
    python scripts/reset_config.py --yes    # skip confirmation
"""

import argparse
import sys
from pathlib import Path

CONFIG_FILE = Path(__file__).parent.parent / "runtime_config.json"


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--yes", "-y", action="store_true", help="skip confirmation")
    args = parser.parse_args()

    if not CONFIG_FILE.exists():
        print("runtime_config.json does not exist — nothing to reset.")
        sys.exit(0)

    if not args.yes:
        print(f"This will delete {CONFIG_FILE} and reset all parameters to defaults.")
        answer = input("Continue? [y/N] ").strip().lower()
        if answer not in ("y", "yes"):
            print("Aborted.")
            sys.exit(0)

    CONFIG_FILE.unlink()
    print("✓ runtime_config.json deleted — defaults will apply on next server start.")


if __name__ == "__main__":
    main()
