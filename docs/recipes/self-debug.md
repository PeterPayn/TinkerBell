# Recipe: debug it yourself, without the owner (any bug; UI hangs and blank windows in detail)

Goal: find the cause yourself in the cloud workspace. The owner should not be asked to rebuild, rerun and paste logs in many rounds. Learned on 2026-11-25 (black Spark window in 0.3.0, PR #139).

## When to use

Any bug or odd behaviour, not only blank windows. Offer it yourself as soon as a report needs more than a code read; do not wait to be asked. Ask the owner once for the OK (UI runs need it, see CLAUDE.md), then work alone until you have a fix. His time costs more than yours.

For a bug that is not a hang, the same tools apply: reproduce in headless Chrome (`run-and-screenshot.md`), read `page.on("pageerror")` and `page.on("console")`, add temporary counters or `console.log` to the unminified build, and compare with the last release (`git diff <old> <new> -- <area>`). Steps 1 to 8 below are the full method for a frozen page.

## Steps

1. **Try to reproduce in headless Chrome first.** `make shots NAMES=bar-empty` (see `run-and-screenshot.md`). The page is the same code the exe embeds. If `Page.goto` times out, the page hangs in a loop: you have it. Most "black window" bugs reproduce here. Only Windows-only parts (tray, hotkey, hide-from-capture, WebView2 look) do not.
2. **Read the exe's own log if he sent one:** `data\tinkerbell.log` next to the exe. A line like `state() called before manage()` is a Rust startup race. No log line at all, but the page never starts its script, points to a frozen page.
3. **Find where a frozen page is stuck.** Start the dev server by hand (`target/debug/tinkerbell-devserver --port 8780 --dist ui/dist`), start Chrome with `--remote-debugging-port=9333`, navigate, wait 4 s, then send `Debugger.pause` over the websocket (`pip install --break-system-packages websockets`). The `Debugger.paused` event lists the call frames. Playwright's own calls hang on a frozen page; the raw `Debugger.pause` does not.
4. **Make names readable:** `cd ui && npx vite build --minify false --outDir /tmp/dist-dev --emptyOutDir`, serve that folder instead.
5. **Count, don't guess.** In the unminified bundle, add a counter at the start of the suspect functions that throws after 300 calls (`throw new Error('LOOP name counts=...')`). The `pageerror` text shows which functions call each other. Then log the inputs of the effect that keeps re-running (`console.log` its key). Load the page with a short Playwright script (`page.on("pageerror")`, `page.on("console")`, `goto` with a timeout).
6. **Fix, rebuild, load again.** The page must load in well under a second, then run the real shots.
7. **Remove every diagnostic** before the commit. Keep only the fix.
8. **Windows build for his test:** only when he needs to try it. The `windows-build.yml` workflow builds `main`. To build a branch, change `ref: main` to `ref: ${{ github.ref_name }}` and add `if: github.ref_name == 'main'` to the version-commit step, in the branch. Revert that in the last commit.

## Known causes (look here first)

- **Svelte 5 effect watches its own state.** `x++`, `x += 1` and any read before a write inside an `$effect` make the effect depend on `x`. If the effect later changes `x` (even in a `finally`), it re-runs for ever. Fix: read and write inside `untrack(...)`, or keep the counter out of the effect. Async loops (`await tick()`) do not trigger Svelte's depth error; they just freeze the page.
- **Shell state registered too late.** Pages call commands as soon as they load. Async commands run on other threads, so `AppState` must be managed before the first window is built.
- **Tools that mislead:** the DevTools of a frozen page shows no title and does not answer the console; F5 does nothing. That means a busy page, not a missing one. The two `favicon.ico` 500 messages in DevTools are harmless.

## Traps

- `pkill -x tinkerbell-deve` can miss the server; use `fuser -k 8780/tcp`.
- The minified bundle's names are single letters. Use the unminified build for anything you read.
- Keep scripts in `/tmp`, not in the repo.
