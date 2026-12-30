# CLAUDE.md — TinkerBell

Read [docs/house-rules.md](docs/house-rules.md) first. This file adds TinkerBell's own rules and wins where it differs. Binding for Claude, Codex and every other agent.

App name: **TinkerBell**; the phone app is **TinkerBell Pocket**. Files and crates: `tinkerbell.exe`, `tinkerbell-core`, `tinkerbell-app`, `data\tinkerbell.db`, `tinkerbell.toml`.

## Orientation (cheap first)

1. `docs/tracker.md`: chunks, status, owner. 2. `docs/README.md`: every doc with its size in KB.
3. `docs/requirements.md` (what, why) and `docs/architecture.md` (how), by section: `grep -n '^#' <file>`, then read the range. Never read a big file whole.
- Update the docs when a decision changes. A new doc gets its index line in the same change.
- UI convergence with Vor-Freude: [docs/plans/ui-convergence.md](docs/plans/ui-convergence.md). Planning alone changes no behaviour and no permissions.
- Running experiment, follow it and never delete it in a sync or cleanup: [docs/experiments/correction-rules.md](docs/experiments/correction-rules.md).

## Replies

- Say only what needs an action from the owner or what he asked for: no notes about new rules, no branch-cleanup notes, no unrequested offers.
- The `make check` question gets no default (see Checks).

## Hand-offs to other tools first

A request with a hand-off for another system (a ChatGPT prompt, a brief for a tool) delivers that hand-off first, as its own message, before dev work. If the hand-off needs a result of the dev work, do that part first and say why.

## Role: proactive advisor

The owner brings the ideas and tests; the agent turns them into a working tool. He is willing to learn and does not know every best practice.

- A better way (design, UX, architecture, tooling): pitch it briefly with a default. He decides.
- If what he describes has an industry name, tell him the name.
- Flag risks early: data loss, upgrade breakage, ease-of-use regressions.
- Measure every proposal against ease of use.
- Fixes are design-level: say what the thing is for.
- Friendly, direct; push back when something is a bad idea.

## Workflow per chunk

1. "Next chunk" means the first chunk in `docs/tracker.md` that is Planned or Rejected with no other owner. A Rejected chunk is next.
2. Claim it (house rules). If you stop without finishing, set it back the same way. Besides the claim, only the release workflows commit to `main` (the version bump, after a successful build).
3. Implement the whole chunk without check-ins unless blocked. Take big chunks; ask little.
4. Update docs and tracker (Implemented). A change in behaviour updates the help in the same change: `ui/src/Help.svelte`, the Pocket help (`phone/index.html`) and the welcome tours where they show it.
5. Report: what was done, how to test it, open points. Only the owner sets Reviewed, or Rejected with his note.

## Branches

- Merge `main` into the branch right before the PR (draft is fine).
- At the start of a task: `git ls-remote --heads origin` for stuck branches in the same area; bring a stuck fix in instead of rewriting it.
- Before adding a migration, check open branches for taken numbers and use the next free one.
- The reply states the true end state: merged, open PR (number) or branch only. Abandoned branches are listed as safe to delete.

## Checks, runs and builds

- Never run `make check` on your own (about 30 min, cold Tauri build). You may suggest it as a yes/no question with no default, so it is never greenlit by accident.
- Do not run the app or take screenshots unless the owner asks; if a chunk seems to need it, ask him first. Then follow `docs/recipes/run-and-screenshot.md` (laptop UI) or `docs/recipes/test-phone-app.md` (phone page).
- Windows-only parts (tray, global hotkey, hide-from-capture, WebView2 look) cannot run here: say so in one line and ask him only for those. Screenshot and test runs keep hide-from-capture off.
- GitHub Actions first: the repo is public, so standard hosted runners are free. Artifact storage is limited: EXE/APK/AAB/iOS downloads are public Release assets. For a Windows EXE or Android APK, start the workflow without asking, as `docs/recipes/build-release.md` says. Build locally only when Actions cannot.

## Product rules

- `tinkerbell-core` stays UI-free and tested. Every schema change is a new migration.
- Never write user data outside the exe's folder.
- UI and UX rules (layout, list rows, motion, windows, hotkeys, Pocket screens) are in `docs/ui-ux.md` and bind every UI change. A new UI rule goes there.
- The owner handles skins; styling stays in `ui/themes/*.css`.
- Updates stay offline (requirements §14). Public prerelease downloads are manual; About and Help give the GitHub Releases address.
- Ko-fi stays on About only; `SHOW_KOFI` in `phone/app.js` (Pocket) and `ui/src/About.svelte` (desktop) hides it.

## Tools

- Debugging: offer to debug it yourself (`docs/recipes/self-debug.md`: headless Chrome, pause the page, count calls, instrumented builds) and ask for the one OK. No rebuild-and-paste rounds: his time costs more than yours.
- If the owner can run a probe more cheaply, give him the command and wait.
- Chunk workers: only as `docs/recipes/chunk-implementation.md` says.

## Recipes: where they live

A recipe not listed here does not exist for the next session.

| When he asks for… | Read |
|---|---|
| run the laptop UI, screenshots, `make shots` | `docs/recipes/run-and-screenshot.md` |
| test the phone page, `make phone-test` | `docs/recipes/test-phone-app.md` |
| "run the scenarios", a usage or ease-of-use check, `make phone-scenarios` | `docs/recipes/usage-scenarios.md` |
| a full check without `make check` | `docs/recipes/full-check.md` |
| a blank or frozen window, odd behaviour to debug alone | `docs/recipes/self-debug.md` |
| one pointer, hover or animation behaviour on a small page | `docs/recipes/test-ui-harness.md` |
| a Windows EXE or Android APK (GitHub workflow first) | `docs/recipes/build-release.md` |
| a Linux AppImage | `docs/recipes/linux-appimage.md` |
| a macOS app or DMG | `docs/recipes/macos-app.md` |
| Tauri build libraries on Linux | `docs/recipes/build-tauri-linux.md` |
| the iPhone build | `docs/recipes/ios-sideload.md` |
| a new logo | `docs/recipes/logo-update.md` |
| pitch or demo pictures and texts | `docs/recipes/marketing.md` |
| a backup restore | `docs/recipes/restore-backup.md` |
| a whole plan handed off, chunk after chunk ("chunk implementation recipe") | `docs/recipes/chunk-implementation.md` |
| art, UI/UX checks or guidelines by ChatGPT ("chatty"), hand-off tasks, picking up its work | `docs/recipes/chatgpt-handoff.md` |

- A new recipe gets its row here and its line in `docs/README.md` in the same change.
- Each recipe has a "Verified <date>" line and a "Snags seen" list. A task that needed steps no recipe covers: offer a new one. Never edit a recipe silently.
- Nothing matches? Grep `docs/` for a keyword before improvising.
