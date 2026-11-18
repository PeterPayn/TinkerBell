# Recipe: run TinkerBell, test it, take screenshots

Goal: the agent checks its own UI work and sends the owner screenshots, so he does not have to start the app for feedback.
Design: `docs/architecture.md` §7b.

**Verified 2026-11-18:** step 3 (`tools/shots/shoot.py` with Chrome 153 through Playwright, typing, Enter, screenshot) on a throwaway page. **Built and verified in chunk H1:** steps 1, 2 and 4 (dev server, seed, `make shots`). Update this line when H1 lands.

## What runs where

| Tier | What | Command | Proves |
|---|---|---|---|
| T1 | Core unit tests | `make check` | Logic, migrations, queries, review rules |
| T2 | Real UI in headless Chrome against the real core | `make shots` | Layout, CSS, flows, states. Chrome is the same engine family as WebView2 |
| T3 | Real Tauri exe on Linux (WebKitGTK under Xvfb) | optional, not used by default (decided in S0) | Shell boots, UI-to-core bridge. Look differs from Windows |
| T4 | Windows only: tray, global hotkey, hide-from-capture, WebView2 look | the owner on the laptop, or the manual `windows-build` workflow (S0; ask before running) | The parts Linux cannot show |

Default is T1 + T2 for every chunk. Ask the owner only for T4 items.

## Steps (T2)

1. One-time per session: `apt-get update`; `npm ci --prefix ui`; check `python3 -c "import playwright"` (else `pip install --break-system-packages playwright`). Chrome is `/usr/bin/google-chrome`; the script falls back to `chromium` and Playwright's own browser.
2. Build the UI and start the dev server: `tinkerbell-devserver` serves `ui/dist` and the same commands over HTTP, on a fresh temp data folder seeded from `tests/fixtures/seed.json` with a fixed clock (`--now 2026-01-15T09:00:00Z`), so due counters are repeatable. `make shots` does this and stops the server afterwards.
3. Shoot: `python3 -I tools/shots/shoot.py http://127.0.0.1:8780 tools/shots/scenarios.json /tmp/tb-shots [name ...]`. Format is in the script's header. Exit code 1 means a page error.
4. Look at the PNGs yourself (Read). Fix what is wrong. Then send them to the owner with the report. Never commit screenshots.

## Rules for scenarios

- Every UI chunk adds its shots to `tools/shots/scenarios.json`, named `<window>-<state>` (`bar-empty`, `main-overdue`).
- Default sizes: bar 640×120, main window 1100×720, scale 1.25 (Windows 11 usual). Change them in `architecture.md` §7b if the owner's laptop differs.
- Cover the worst case of each state: empty, many entries, long text, long tag names, private (blurred and revealed), overdue.
- Type with `type` steps (real key events), never by setting the value, or `#` type-ahead is not exercised.

## Traps

- Hide-from-capture makes a protected window capture black. Test runs set `hide_from_capture = false`.
- Global hotkey and tray cannot be simulated. The bar is opened as page `/bar.html`, the main window as `/main.html`.
- Linux has no Segoe UI: the theme falls back, so text can differ by a few pixels. Judge layout and flow, not font metrics.
- Kill stray servers with `pkill -x tinkerbell-devserver`, never `pkill -f` (it matches your own shell).
- Keep scripts and shots in `/tmp`, not in the repo. Only `tools/shots/` is committed.
