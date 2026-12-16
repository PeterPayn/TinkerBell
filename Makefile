# Needs the Cargo workspace (chunks S0/C1). One gate for every agent.
.PHONY: check shots shots-demo phone-test phone-scenarios ui-build ui-rules

# The Tauri build needs ui/dist, so build the UI first.
check: ui-build
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	cargo test --workspace
	npm run check --prefix ui
	node tools/contrast.mjs
	tools/js-test.sh
	python3 -I tools/publish-release-test.py
	tools/uirules/run.sh
	python3 -I tools/phone/test.py

ui-build:
	@test -d ui/node_modules || npm ci --prefix ui
	npm run build --prefix ui

# Build the UI, start the dev server on a seeded temp folder, shoot, stop.
shots:
	tools/shots/run.sh $(NAMES)

# The confirmed UI rules of docs/ui-ux.md on the real pages (AP10). Also part of check.
ui-rules: ui-build
	tools/uirules/run.sh

phone-test:
	python3 -I tools/phone/test.py $(OUT)

phone-scenarios:
	python3 -I tools/phone/scenarios.py $(OUT)

shots-demo:
	TB_SEED=tools/shots/demo/seed.json TB_SCENARIOS=tools/shots/demo/scenarios.json tools/shots/run.sh $(NAMES)
