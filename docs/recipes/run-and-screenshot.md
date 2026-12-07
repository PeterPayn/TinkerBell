# Recipe: run TinkerBell, test it, take screenshots

Goal: the agent checks its own UI work and sends the owner screenshots, so he does not have to start the app for feedback.
Design: `docs/architecture.md` §7b. Build order and traps for a full pass: `docs/recipes/full-check.md`.

**Verified 2026-12-01 (chunks UX2 to UX5):** `make shots`, 35 shots on the second try (the first run timed out on the first page load; see Traps). Earlier: 2026-11-18 (chunk H1), end to end.

## What runs where

| Tier | What | Command | Proves |
|---|---|---|---|
| T1 | Core unit tests | `make check` | Logic, migrations, queries, review rules |
| T2 | Real UI in headless Chrome against the real core | `make shots` | Layout, CSS, flows, states. Chrome is the same engine family as WebView2 |
| T2 rules | The confirmed rules of `docs/ui-ux.md` on the real pages, pass or fail | `make ui-rules` | Tag states, people without +, layout stays put, Clear, mass-action confirm |
| T2 demo | Same, with filled fake data (`tools/shots/demo/`) for showing the apps | `make shots-demo` | Looks of a lived-in list, the morning-brief prompt, detail panel |
| T3 | Real Tauri exe on Linux (WebKitGTK under Xvfb) | optional, not used by default (decided in S0) | Shell boots, UI-to-core bridge. Look differs from Windows |
| T4 | Windows only: tray, global hotkey, hide-from-capture, WebView2 look | the owner on the laptop, or the manual `windows-build` workflow (S0; ask before running) | The parts Linux cannot show |

Default is T1 + T2 for every chunk. Ask the owner only for T4 items.

## Steps (T2)

1. One-time per session: `apt-get update`; the Tauri build libraries (see `architecture.md` §7b) so `make check` compiles the app; `npm ci --prefix ui` (`make check` and `make shots` do it when `ui/node_modules` is missing); check `python3 -c "import playwright"` (else `pip install --break-system-packages playwright`). Chrome is `/usr/bin/google-chrome`; the script falls back to `chromium` and Playwright's own browser.
2. Build the UI and start the dev server: `tinkerbell-devserver` serves `ui/dist` and the same commands over HTTP, on a fresh temp data folder seeded from `tests/fixtures/seed.json` with a fixed clock (`--now 2026-01-15T09:00:00Z`), so due counters are repeatable. `make shots` does this, smoke-tests the API and stops the server afterwards. Shots go to `/tmp/tb-shots`; `make shots NAMES=bar-typed` runs only some scenarios. Port 8780, set `TB_PORT` to change it.
3. Shoot: `python3 -I tools/shots/shoot.py http://127.0.0.1:8780 tools/shots/scenarios.json /tmp/tb-shots [name ...]`. Format is in the script's header. Exit code 1 means a page error.
4. Look at the PNGs yourself (Read). Fix what is wrong. Then send them to the owner with the report. Never commit screenshots.

## Rules for scenarios

- Demo data (`tools/shots/demo/`) is a project manager with the Avengers as people and matching projects, clearly fake. Keep it that way for every demo shot (owner rule, 2026-11-19).
- Every UI chunk adds its shots to `tools/shots/scenarios.json`, named `<window>-<state>` (`bar-empty`, `main-overdue`).
- Default sizes: bar 960×96, main window 1100×720, scale 1.25 (Windows 11 usual). Change them in `architecture.md` §7b if the owner's laptop differs.
- Cover the worst case of each state: empty, many entries, long text, long tag names, private (blurred and revealed), overdue.
- Type with `type` steps (real key events), never by setting the value, or `#` type-ahead is not exercised.

## Traps

- Hide-from-capture makes a protected window capture black. The eye buttons default to off; keep them off in test runs.
- Global hotkey and tray cannot be simulated. The bar is opened as page `/bar.html`, the main window as `/main.html`.
- Linux has no Segoe UI: the theme falls back, so text can differ by a few pixels. Judge layout and flow, not font metrics.
- Kill stray servers with `pkill -x tinkerbell-deve`, never `pkill -f` (it matches your own shell). `-x` needs the name cut to 15 characters.
- Keep scripts and shots in `/tmp`, not in the repo. Only `tools/shots/` is committed.
- The first `make shots` run in a fresh workspace can time out on the first `page.goto`. Run it again; the second run passed. It builds the UI and the dev server first, which takes a few minutes cold.
- A scenario that clicks a sidebar button by text depends on its class: the End of day button is `button.special`, not `button.list` (fixed in `tools/shots/scenarios.json`, 2026-12-01). If a scenario waits 30 s for a locator, check the selector against `ui/src/Main.svelte` first.
- `npm ci --prefix ui` is also needed for the JS tests (`tools/js-test.sh`): without it `theme.test.mjs`, `motion-token.test.mjs` and `qr-roundtrip.test.mjs` fail to find their packages.

