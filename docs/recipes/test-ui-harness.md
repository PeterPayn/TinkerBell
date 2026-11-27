# Recipe: test one UI behaviour on a small page (no app build)

Goal: prove a pointer, hover or animation behaviour in headless Chrome in about a minute, without the cold Rust build. Learned on 2026-11-27 (hover wave on fast mouse moves).

**Verified 2026-11-27:** hover sweep (`ui/src/lib/hoversweep.ts`) with `dark.css`, Chrome at `/usr/bin/google-chrome`, Playwright from Python.

## When to use

The behaviour lives in one TS file plus theme CSS and does not need the core (no `invoke`). For anything that needs real data or several windows use `run-and-screenshot.md`.

## Steps

1. Scratch folder `/tmp/hs`: `npm init -y && npm i esbuild`.
2. Copy the TS file under test to `/tmp/hs/src/`. If it imports `./motion` (which pulls in `svelte`), put a stub `motion.ts` next to it, for example `export const ms = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fade")) || 0;`.
3. Bundle: `./node_modules/.bin/esbuild src/<file>.ts --bundle --format=iife --global-name=X --outfile=x.js`.
4. Write `index.html` with a Python script: inline the real `ui/themes/dark.css`, the same markup the app uses (`ul.rows.row-group > li.row > input.row-check, button.row-hit, button.act.ok, button.act.del`), `<script src="x.js">`, and a `requestAnimationFrame` sampler that records, per row, the peak of `getComputedStyle(row, "::before").opacity` and whether `row.matches(":hover")` was ever true.
5. Drive it with Playwright (`executable_path="/usr/bin/google-chrome"`, `args=["--no-sandbox"]`): `page.mouse.move(x, y)` in steps of 4, 20, 50 and 100 px, `wait_for_timeout(16)` between moves, down and back up. Run once without the behaviour (`#base`) and once with it (`#fix`). Print rows never hovered and rows whose peak tint stayed under 50%.
6. Keep every script in `/tmp`, never in the repo.

## Snags seen

- Bundling `motion.ts` straight from `ui/src/lib` fails (`svelte/easing` not found): use the stub from step 2.
- `npx --yes esbuild` printed only npm notices and wrote no file; install it locally in `/tmp/hs` instead.
- Headless Chrome with synthetic moves checks the logic and the CSS timing. The WebView2 feel on Windows is still the owner's test.
