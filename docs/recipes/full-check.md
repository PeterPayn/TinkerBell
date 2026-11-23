# Recipe: verify a change fully, in the right order

Goal: check a change end to end without the 30-minute `make check` (that one stays the owner's call, see `CLAUDE.md`), and without losing time to build order. Each step needs the ones before it.

## Order

| # | Step | Command | Needs | Time |
| --- | --- | --- | --- | --- |
| 1 | UI packages | `test -d ui/node_modules \|\| npm ci --prefix ui` | – | 1 min, once |
| 2 | Start the app-crate libs early (only if `crates/tinkerbell-app` changed) | the apt line in `recipes/build-tauri-linux.md`, in the background | – | 2 min, once |
| 3 | UI types | `npm run check --prefix ui` | 1 | 30 s |
| 4 | UI build | `npm run build --prefix ui` | 1 | 5 s |
| 5 | Contrast and JS tests | `node tools/contrast.mjs`, `tools/js-test.sh` (or `node --test tools/*.test.mjs`) | 1 | 10 s |
| 6 | Phone page | `python3 -I tools/phone/test.py /tmp/phone-test` | – | 1 min |
| 7 | Rust format | `cargo fmt --all -- --check` | – | 2 s |
| 8 | Core and dev server | `cargo build -q -p tinkerbell-devserver` (and `cargo test -p tinkerbell-core` if core changed) | – | 3 min cold |
| 9 | App crate | `cargo clippy -q -p tinkerbell-app --all-targets -- -D warnings` | 2, 4 (it embeds `ui/dist`) | 10 min cold |
| 10 | Screens | `make shots`, `make shots-demo`, `python3 -I tools/shots/onboarding.py /tmp/out` | 4, 8 | 1–3 min |

Start the slow ones (2, 8, 9) in the background as soon as the code for them is written; do 3 to 7 meanwhile.

## Traps that cost time before

- **Stale `ui/dist`.** Every shot and the dev server serve `ui/dist`. After any change in `ui/` (Svelte or CSS), run step 4 again before shooting, or the screens show the old code.
- **The dev server serves one connection at a time.** A readiness probe must close its answer (`urlopen(...).close()`), a first page load can hang (retry the `goto` a few times with a 20 s timeout), and Playwright routes must be dropped before a context closes (`page.unroute_all(behavior="ignoreErrors")`). Stray servers: `pkill -x tinkerbell-deve` (never `pkill -f`).
- **Demo data by default.** The dev server seeds data unless given `--seed` with an empty seed (`{"tags": [], "entries": []}`). A first-start screen needs the empty one.
- **Theme.** The dev server reports `theme: "dark"`. For Light, route `**/api/status` and set `theme` in its answer (see `tools/shots/onboarding.py`). Light and Dark tokens differ: `--gold` is ink in Light, so a logo gold must be a fixed colour.
- **Phone test failures.** Before blaming the change, run the failing check on `main` (`git stash`, run, `git stash pop`). On 2026-11-23 two checks already failed on `main` ("note survives a reload", "System follows live light OS preference").
- **Windows-only code** (`#[cfg(windows)]`, tray, hotkey, window transparency, hide from capture) is not proven here. Say so in the report.
- **Shots are evidence only after you look at them.** Open the PNGs (Read) and check what changed.
