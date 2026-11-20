# Needs the Cargo workspace (chunks S0/C1). One gate for every agent.
.PHONY: check shots shots-demo phone-test ui-build

# The Tauri build needs ui/dist, so build the UI first.
check: ui-build
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	cargo test --workspace
	npm run check --prefix ui
	node tools/contrast.mjs
	node --experimental-strip-types --test tools/snooze.test.mjs
	node --experimental-strip-types --test tools/phone-snooze.test.mjs
	node --experimental-strip-types --test tools/received.test.mjs
	node --test tools/frames.test.mjs
	node --test tools/qr-roundtrip.test.mjs
	node tools/sync-jsqr.mjs --check

ui-build:
	@test -d ui/node_modules || npm ci --prefix ui
	npm run build --prefix ui

# Build the UI, start the dev server on a seeded temp folder, shoot, stop.
shots:
	tools/shots/run.sh $(NAMES)

phone-test:
	python3 -I tools/phone/test.py $(OUT)

shots-demo:
	TB_SEED=tools/shots/demo/seed.json TB_SCENARIOS=tools/shots/demo/scenarios.json tools/shots/run.sh $(NAMES)
