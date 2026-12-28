# Recipe: usage scenarios (does a real routine feel easy?)

Goal: replay what a person really does with TinkerBell, count the taps and clicks it takes, and turn what is clumsy into numbered ease-of-use suggestions. The optimization target is ease of use (`CLAUDE.md`, Role). The owner runs it regularly: when he says "run the scenarios" (UI runs only on his ask, `CLAUDE.md` workflow 5).

**Verified 2026-11-30:** `make phone-scenarios` (phone page, S1 and S2, 10 checks, about 45 s). The laptop (exe) scenarios L1 and L2 are described below and have **not been run yet**.

## What runs where

| Tier | What | Command | Proves |
|---|---|---|---|
| T2 phone | Real page in headless Chrome as a phone, real touch and typing | `make phone-scenarios` (`tools/phone/scenarios.py [OUT_DIR]`, shots in `/tmp/ps-scenarios`) | The routine works, tap counts, rows in view |
| T2 laptop | Real UI against the dev server, `type` and `click` steps | `make shots` machinery with a scenario file `tools/shots/usage.json` (to be written on the first run) | The same routines on the PC: Spark, main window |
| T4 | Real exe on Windows: tray, hotkey, WebView2 look | the owner | What Linux cannot show |

## The spirit (what the person wants) and the steps today

**S1 Brain dump (phone).** Head full, phone in hand: 18 lines in a row, shopping, party, house, errands, one cake pickup that is important and due Saturday. Some lines belong to a cluster, some belong to nothing. The person wants to type and move on: never stop to file, never lose a word, tags only where they come to mind.
- Today: tap the line; type; tap Add. A tag or person is one tap (chip in the scroll row), `★` and Due sit in the same row; a typed `#tag` or `+person` works too.
- Judge: taps per line (now about 1.6), keystrokes, Add taps that did nothing, wrong tags left on from the line before, rows still in view while the sheet is open.

**S2 In the store (phone).** The same list, one place at a time. "What do I buy now?" must be one tap. Ticking items off shrinks the list. One more thing comes to mind: type it, it belongs to the view. At the end of the store the person switches to the party tag (non-shopping things), then to Thor (something about him as well).
- Today: the row under the title lists tags and people with how many are open, most open first. One tap shows only that tag or person, a second tap shows all. Swipe right ticks. In a tag view, an added line carries that tag. The status views (Waiting, Done, Deleted) are in the menu and show as a chip that leads back.
- Judge: taps to see "what to shop" (target 1), taps between views (target 1), space above the first row, rows in view, whether the tag needed is near the left of the row.

**L1 Brain dump (laptop).** Same 18 lines through the bar (Spark): `type` steps with real key events, `#` and `+` type-ahead. Judge: keystrokes per line, whether Tab/Enter finish a tag, wrong tags.
**L2 At the desk (laptop).** Main window: show shopping only, then the party tag, then the person Thor. Judge: clicks per switch (target 1), what the list shows after each.
- To run: follow `run-and-screenshot.md` (build the UI, dev server, `tools/shots/shoot.py`) with the lines of S1; write `tools/shots/usage.json` (format in the header of `shoot.py`), count the `click` steps per switch. Fill in the real selectors on the first run and record the result here.

## Steps (T2 phone)

1. `make phone-scenarios` (Chrome and Playwright for Python are in the workspace). Exit code 1: a check failed or the page raised an error.
2. Read the output: PASS/FAIL lines (the app does what the routine needs), METRICS (compare with "Last numbers"), CHECK lines (suggestion inputs).
3. Look at the shots in `/tmp/ps-scenarios` (Read): `s1-05-before-add`, `s2-01-shopping`, `s2-02-party`, `s2-03-thor`. The numbers cannot see a cut-off chip or a cramped row.
4. Report to the owner: `## Summary` with the verdict, then under `## Appendix` numbered suggestions, each with a default and the number that backs it. Give an industry name where one exists (for example "scope chips", "faceted filter", "progressive disclosure"). Suggestions are design-level (say what the thing is for), never a number tweak.
5. Send the shots. Never commit them.

## Last numbers (2026-11-30)

S1: 18 lines, 29 taps (1.6 per line), 29 keystrokes per line, 3 Add taps that only finished a new word, 6 rows in view with the sheet open. S2: 177 CSS px above the first row, 8 rows in view (all tasks), 1 tap to see shopping, 1 tap to party, 1 tap to Thor.

## Adding a scenario

1. Write the spirit first: who, where, what they want, what must not happen.
2. Add it to `tools/phone/scenarios.py` (and a laptop twin when it applies): PASS/FAIL checks for what must work, `metrics[...]` for what to compare, `flags.append(...)` for what to suggest.
3. Run, Read the shots, add the numbers to "Last numbers", index it in this file.

## Snags seen

- 2026-11-30: a script that keeps typing after an Add that only finished a new word glues text onto the next line. The script taps Add again like a person would and counts it.
- 2026-11-30: tapping the list to fold the sheet opens a task; tap the header instead.
- 2026-12-28: from 5:00 local time a "Brief now?" prompt covers the page and stops the script, so a run at night passes and a run by day fails. The script seeds the brief as already answered.

## Traps

- Real keyboard height is not simulated: the visible list while typing is shorter on a real phone than "rows in view" says.
- Camera, vibration and the Android shell are T3 (the owner).
- Keep scripts and shots in `/tmp`; only `tools/` is committed.
