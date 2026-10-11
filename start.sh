#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"

cleanup() {
  echo ""
  echo "Stopping..."
  kill "$API_PID" "$UI_PID" 2>/dev/null || true
  wait "$API_PID" "$UI_PID" 2>/dev/null || true
}
trap cleanup INT TERM

echo "==> Starting API server (port 8002)..."
cd "$ROOT"
uv run jobbird-server &
API_PID=$!

echo "==> Starting UI (port 3000)..."
cd "$ROOT/ui"
npm run dev &
UI_PID=$!

echo ""
echo "  API: http://localhost:8002"
echo "  UI:  http://localhost:3000"
echo ""
echo "Press Ctrl+C to stop both."

wait "$API_PID" "$UI_PID"
