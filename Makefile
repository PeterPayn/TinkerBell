# Needs the Cargo workspace (chunks S0/C1). One gate for every agent.
.PHONY: check shots

check:
	cargo fmt --all -- --check
	cargo clippy --workspace --all-targets -- -D warnings
	cargo test --workspace
	@if [ -f ui/package.json ]; then npm run check --prefix ui; fi

# Build the UI, start the dev server on a seeded temp folder, shoot, stop. Built in chunk H1.
shots:
	@test -x tools/shots/run.sh || { echo "make shots needs chunk H1 (tools/shots/run.sh)"; exit 1; }
	tools/shots/run.sh
