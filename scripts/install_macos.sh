#!/usr/bin/env bash
set -euo pipefail

# One-shot installer for macOS.
# Requires Homebrew + uv (https://github.com/astral-sh/uv).

cd "$(dirname "$0")/.."

if ! command -v uv >/dev/null 2>&1; then
  echo "uv not found — install with: brew install uv" >&2
  exit 1
fi

echo "==> Syncing Python deps with uv"
uv sync --extra dev

echo "==> Installing Playwright Chromium"
uv run playwright install chromium

echo "==> Copying .env.example → .env (edit it to add your ANTHROPIC_API_KEY)"
if [[ ! -f .env ]]; then
  cp .env.example .env
  echo "    .env created. Open it and set ANTHROPIC_API_KEY and VAULT_PATH."
else
  echo "    .env already exists — leaving it alone."
fi

echo
echo "Next steps:"
echo "  1. Edit .env — set ANTHROPIC_API_KEY and VAULT_PATH (default ~/brain)."
echo "  2. (Optional) uv run python scripts/refresh_deakin_cookie.py"
echo "  3. uv run python -m jobbird --dry-run"
echo "  4. If happy, add the cron entry from README.md."
