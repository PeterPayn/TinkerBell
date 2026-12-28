# Recipe: test the phone app (TinkerBell Pocket) yourself

Goal: the agent checks its own phone-page work: real taps and swipes on a phone-sized touch screen, checks on the result, screenshots to look at. The owner only needs to try what cannot run here.
Same rule as the laptop UI: run it only when the owner asks (`CLAUDE.md`, "Checks, runs and builds").

**Verified 2026-12-01 (chunks UX2 to UX5):** `make phone-test`, 260 checks, 51 screenshots, about 60 s. Since P15 it also covers focus and inert layers, confirms, draft protection, Undo wording, corner tokens, the theme selector and an integrated pass in dark, light and reduced motion.

## What runs where

| Tier | What | Command | Proves |
|---|---|---|---|
| T1 | JS unit tests (frame codec, snooze) | `tools/js-test.sh` | Transfer format, due words |
| T2 | The real page in headless Chrome, as a phone | `make phone-test` | Layout, swipes, taps, task view, menu, settings, themes, saved state |
| T3 | Real phone (Android app or the page on the home screen) | the owner | Camera (Send and Get by QR), vibration, real finger feel, the Android shell |

Default is T1 + T2. Ask the owner only for T3 items.

## Steps (T2)

1. Nothing to install: Chrome (`google-chrome`) and Playwright for Python are in the workspace. The script serves `phone/` itself on a free port, so no server to start or kill.
2. Run: `python3 -I tools/phone/test.py [OUT_DIR]` (or `make phone-test`). Screenshots go to `/tmp/ps-shots`. Exit code 1 means a check failed or the page raised an error.
3. Look at the PNGs yourself (Read), at least the ones the change touched. The checks cannot see a wrapped title or a cut-off button; the screenshots can (P15: the title wrapped and Help and About were below the fold, both found this way).
4. Fix what is wrong, run again. Then send the screenshots to the owner with the report. Never commit screenshots.

## How the test works

- Phone: 360×800 CSS px at 2× (a 1080×2400 phone is 3×; 2× keeps the PNGs light), touch screen, dark scheme.
- State: a fixed fake data set (Avengers) is written into the page's local storage before the page starts (`seed()` in the script): 4 phone lines (one done), 2 laptop tasks (one waiting), settings. A fresh browser context per scenario, so scenarios never touch each other. Reload inside a scenario keeps the state (the seed only fills an empty storage).
- Input: real pointer events. `swipe(page, text, dx)` presses on the row, moves by `dx` px in 10 steps and releases; `hold=True` keeps the finger down for a screenshot of the hint. Taps are `click` on the row's `.text`. The camera, `navigator.vibrate` and the home-screen install cannot be driven.
- Checks read the DOM (rows, classes, toast text) and the saved state (`localStorage["pocketspark.v1"]`), so "dropped, not deleted" is proved in the data, not only on screen.
- Timing: the page keeps a finished row for 1.6 s and fades it over about 0.4 s. Wait for it in the scenario (`wait_for_timeout`), do not guess shorter.

## Adding a check for a new feature

1. Add the state it needs to `seed()` (or change it in the scenario with `page.evaluate` on `localStorage`, then `page.reload()`).
2. Add a block in `main()` with `fresh(b, base)`, the steps, `check("what should be true", cond)` and `shot(page, "NN-name")`. Name checks as sentences about the result.
3. Cover the worst case: long text, many tags, empty list, the longest header (the "Sent: did it work?" chip), light theme.
4. Run, Read the new shots, fix, run again.

## Traps

- Chrome upper-cases text with `text-transform` in `innerText`: compare lower case (the help headings).
- A toast stays 6 s. A step that clicks its Undo changes the state the next step expects.
- Rows that left the list stay in the DOM with class `leaving` for a moment. The helpers ignore them; a raw `querySelectorAll("#list li")` does not.
- Do not use `pkill -f` (it matches your own shell). The script starts no extra process, so there is nothing to kill.
- Linux Chrome has no Android system font: judge layout and flow, not font metrics.
- Layers fade in: for a frame or two a new overlay is `visibility:hidden` and cannot take focus. Wait about 300 ms after opening before checking `document.activeElement`.
- A page opened from another page (the LLM batch from Settings) leaves the first one open when closed. Do not click the menu again before closing the parent.
- To make a write fail, override `Storage.prototype.setItem` for the app's key only (`pocketspark.v1`). A blanket override also breaks Playwright's own calls.
- The Help tour replay closes the Help page first; after Skip the list is showing, not Help.
- `fresh(b, base, settings, reduced=True)` runs a scenario with reduced motion. Real 200% text cannot be emulated here; the 320 px run is the closest check.

## Snags seen

- 2026-12-28: the test stalls if the first-start question "How will you use Pocket?" is not answered. An empty install without `toured` asks it before the welcome tour: answer it in the scenario before driving the tour.
- 2026-12-28: "Brief now?" covers the list from 5:00 (local time) when tasks are due and `briefPrompt.day` is not today. Seed it in every scripted run (`seed()` in `test.py` and `scenarios.py`).
