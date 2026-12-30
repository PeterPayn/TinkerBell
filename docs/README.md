# Docs index

One line per file with its size in KB (rough read cost). A new doc gets its line here in the same change.
**Cheap start:** `grep -n 'Planned\|In progress' docs/tracker.md` (the open chunks, about 1 KB; the whole tracker is 19 KB), then the sections of `requirements.md` and `architecture.md` the chunk touches (`grep -n '^#'`, then a line range).
Finished plans and records are deleted, not archived. Git keeps them.

| File | KB | What it is |
|---|---|---|
| `house-rules.md` | 3 | Rules shared by all app repos (master copy in the `Complexo` repo). Read with `CLAUDE.md`. |
| `experiments/correction-rules.md` | 2 | EXPERIMENT until evaluated (2027-01-13): extra working rules from corrections. Never delete in a sync or cleanup. |
| `tracker.md` | 48 | Chunks, status, owner. Only the owner sets Reviewed. |
| `requirements.md` | 21 | What and why: goal, constraints, behaviour, scope by version. |
| `architecture.md` | 45 | How: stack, crates, data model, updates, testing (§7b), open later items (§8). |
| `plans/ui-convergence.md` | 14 | Coordinated TinkerBell / Vor-Freude UI plan, shared conventions, UX chunks and agent handoff. |
| `plans/pocket-full.md` | 19 | Pocket as a full app: card brief, linked-task sync, opt-in Wi-Fi/file sync, attachments, widgets, Linux and macOS. Requirements, notes, chunks. |
| `ui-ux.md` | 55 | Binding UI rules: layout stays put, tag states, people, filters, X and _ and hotkey. |
| `styling-spec.md` | 21 | Obsidian look: tokens, layout, chips, Spark (N7). Read by section. |
| `img/styling-concept.png` | 1468 | Approved concept picture for N7. Open only when needed. |
| `phone-capture.md` | 51 | Plan for phone capture and laptop-to-phone hand-off by QR (TinkerBell Pocket), chunks P1–P24. |
| `android-app.md` | 4 | TinkerBell Pocket as an Android app: Capacitor shell, build workflow, upload key and Play Console steps (P8, P9). |
| `privacy.md` | 1 | Privacy policy for TinkerBell and TinkerBell Pocket (Play needs its link). |
| `issues.md` | 33 | Review 2026-11-24 (RV1–RV10, RF1–RF3) and anti-pattern review 2026-12-07 (AP1–AP10), with plans and order. |
| `open-threads.md` | 1 | Open questions and known gaps. |
| `recipes/run-and-screenshot.md` | 4 | Run the app, test it, screenshot it, send the shots. |
| `recipes/marketing.md` | 11 | Pitch and demo pictures for Signal/WhatsApp (text formats: Signal default, markdown, email): vision, pitch rules, demo-data rules, quality rules, commands. |
| `recipes/test-phone-app.md` | 4 | Test the phone page (TinkerBell Pocket) yourself in headless Chrome as a phone: swipes, taps, checks, screenshots. |
| `recipes/usage-scenarios.md` | 5 | Replay real routines (brain dump, in the store, at the desk) on the phone page and the laptop UI, count taps and clicks, report numbered ease-of-use suggestions. |
| `recipes/build-release.md` | 8 | Build Windows EXE and Android APK/AAB: native Perl, version commits, direct public prerelease downloads, checksums and draft recovery. |
| `recipes/logo-update.md` | 3 | New logo picture to every icon file with one script (`tools/logo/build.py`): source rules, steps, file list. |
| `recipes/full-check.md` | 3 | Verify a change fully without `make check`: build order, commands, times, traps (stale `ui/dist`, one-connection dev server, empty seed, Light theme). |
| `recipes/ios-sideload.md` | 6 | TinkerBell Pocket on iPhone without the store: unsigned `.ipa` workflow, free Apple ID/App Group limits, widgets, native validation and device checks. |
| `recipes/restore-backup.md` | 1 | Restore a backup: per-database folder, plain and protected (the two files that belong together). |
| `recipes/self-debug.md` | 4 | A window stays blank or frozen: reproduce in headless Chrome, pause the page, count calls, fix it alone. Known causes. |
| `recipes/linux-appimage.md` | 4 | Build, download and run the portable Linux AppImage; Wayland, tray, camera and storage limits. |
| `recipes/macos-app.md` | 5 | Build, download and move the unsigned macOS app; portable data, Gatekeeper, camera and capture limits. |
| `recipes/build-tauri-linux.md` | 3 | GTK/WebKit setup, app compile checks and the restricted-workspace fallback with explicit validation limits. |
| `recipes/test-ui-harness.md` | 2 | Test one pointer/hover/animation behaviour on a small page in headless Chrome (real theme CSS, real TS), no app build. |
| `recipes/chatgpt-handoff.md` | 2 | Art and UI/UX work by ChatGPT through the branch `chatgpt`. |
| `marketing/README.md` | 1 | Current Dark and Light marketing pack, image links and pitch. |
