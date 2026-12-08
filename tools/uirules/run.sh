#!/usr/bin/env bash
# The confirmed UI rules of docs/ui-ux.md on the real pages (AP10): builds the UI and the dev server,
# starts it on the seeded fixture with a fixed clock, runs tools/uirules/check.py, stops the server.
# Usage: tools/uirules/run.sh   (make ui-rules; part of make check, so it runs nightly)
set -euo pipefail
cd "$(dirname "$0")/../.."

PORT=${TB_PORT:-8782}
if [ ! -d ui/node_modules ]; then npm ci --prefix ui; fi
[ -d ui/dist ] || npm run build --prefix ui
cargo build -q -p tinkerbell-devserver

target/debug/tinkerbell-devserver --port "$PORT" --dist ui/dist --now 2026-01-15T09:00:00Z > /tmp/tb-uirules.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT
for _ in $(seq 1 100); do
  curl -sf -X POST "http://127.0.0.1:$PORT/api/now" >/dev/null 2>&1 && break
  sleep 0.1
done
python3 -I tools/uirules/check.py "http://127.0.0.1:$PORT"
