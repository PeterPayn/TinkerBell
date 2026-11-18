#!/usr/bin/env bash
# Build the UI, start the dev server on a seeded temp folder with a fixed clock,
# smoke-test the API, shoot the scenarios, stop the server.
# Usage: tools/shots/run.sh [scenario-name ...]   Shots go to /tmp/tb-shots.
# Demo shots (filled fake data): make shots-demo
set -euo pipefail
cd "$(dirname "$0")/../.."

PORT=${TB_PORT:-8780}
OUT=${TB_SHOTS:-/tmp/tb-shots}
NOW=${TB_NOW:-2026-01-15T09:00:00Z}
SEED=${TB_SEED:-}            # e.g. tools/shots/demo/seed.json
SCENARIOS=${TB_SCENARIOS:-tools/shots/scenarios.json}

if [ ! -d ui/node_modules ]; then npm ci --prefix ui; fi
npm run build --prefix ui
cargo build -q -p tinkerbell-devserver

target/debug/tinkerbell-devserver --port "$PORT" --dist ui/dist --now "$NOW" ${SEED:+--seed "$SEED"} > /tmp/tb-devserver.log 2>&1 &
SERVER=$!
trap 'kill $SERVER 2>/dev/null || true' EXIT

for _ in $(seq 1 50); do
  curl -sf -X POST "http://127.0.0.1:$PORT/api/now" >/dev/null 2>&1 && break
  sleep 0.1
done

# Smoke test: the seed is in, over the same commands the exe uses.
COUNT=$(curl -sf -X POST "http://127.0.0.1:$PORT/api/list_entries" | python3 -I -c 'import json,sys; print(len(json.load(sys.stdin)))')
[ "$COUNT" -gt 0 ] || { echo "dev server has no seeded entries"; exit 1; }
echo "dev server ok, $COUNT seeded entries"

rm -rf "$OUT"; mkdir -p "$OUT"
python3 -I tools/shots/shoot.py "http://127.0.0.1:$PORT" "$SCENARIOS" "$OUT" "$@"
echo "shots in $OUT"
