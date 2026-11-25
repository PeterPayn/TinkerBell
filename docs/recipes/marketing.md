# Recipe: marketing pack (screenshots and a chat pitch)

Goal: when Gunther says "pitch and screenshots", send a pack he can paste into Signal or WhatsApp: one pitch text and five PNGs per theme, Dark and Light: desktop, main, onboarding replay, phone, spark. No other pictures (owner rule, 2026-11-24). Run only on request (no UI runs unless asked).
This recipe holds the vision and the rules behind his corrections (owner rules, 2026-11-20), so the pack stays good when features change. The pitch wording below is his; the rules decide what changes when the app changes.

## Vision (what the pack must say)

1. TinkerBell is a small, free (going open source), fully offline helper that runs on the side: no cloud, no account, no install, one tiny portable file, all data in local files. This is the strongest selling point: it goes first.
2. Its soul is the non-intrusive "just drop a thought in" moment: a global hotkey, one line, Enter, and the user never left the work program. All keyboard.
3. It makes sure you never forget: your tasks stay in reach, it reminds you, it plans the day (start of day, end of day).
4. Safe at work: optional hide from screen capture and screen sharing, private entries blurred.
5. The phone companion is optional but fully functional, and the transfer is air-gapped (QR code, no network).

## Pitch rules

- Order: name and one line (what it is, free, open source); the offline, portable, local-file points; the capture moment; then a scannable bullet list, one short line per feature.
- Little storytelling. One line of set dressing at most (the fairy emoji). No theme, skin or look talk. No "not a replacement for ..." lines.
- Plain text for Signal and WhatsApp: `•` bullets, blank lines between blocks, no headers, no tables, no markdown links.
- Claim only what is Implemented in `docs/tracker.md`. Re-read it before each pitch. A new feature becomes a one-line bullet in the list; it never pushes the vision points down. Drop a bullet when the feature is removed.
- Use the app's own words for buttons and views (for example "Send to PC", "Get from PC"). Check them in the source before writing.
- End with "Want a copy? Tell me." and the credits line `PeterPain Studios - Gunther Berthold`.

## Pitch wording (Gunther's base text, updated for implemented features)

```
TinkerBell 🧚 The little companion app that makes sure you never forget your stuff again. Free, and going open source.

• Fully offline: no cloud, no account, no install, local files only
• Portable and tiny: one lightweight file, runs from anywhere

Something pops into your head? Press Win+Y, type it, hit Enter. Saved, and you never left your work program. All keyboard, takes only a moment.

• Capture: one line, with optional #tags, +people and a due date
• Start of day: morning brief with what is due, overdue and left untouched
• End of day: review the day, confetti for what you finished
• Reminders: snooze by workdays, repeating items, "waiting for Tony" tracking
• Find it: search, filter by tag and person, important items on top
• Private: hide it from screen capture and screen sharing, blur private entries
• Protection: optional password or Windows login, with a recovery key
• Phone companion (optional, fully functional): capture on your phone, transfer by QR code. Air-gapped
• Add entries to your calendar, import export functions
• Seamless updates, your data is kept

Want a copy? Tell me.
PeterPain Studios - Gunther Berthold
```

## Text output formats (owner rule, 2026-11-25)

The pitch text comes out in one of these formats. Default: Signal/WhatsApp. Use another only when Gunther names it ("as markdown", "as email"). The pictures go out with every format.

- **Signal/WhatsApp (default).** The plain text under "Pitch wording", sent as one chat message he can copy and paste. A second message only if he wants one.
- **Markdown.** Same content and order. Bold the name in the first line, `-` bullets, `---` before "Want a copy?", and credits on their own line. Links as `[text](url)` only when a real URL exists. Give it in one code block so it copies clean.
- **Email.** Subject line first (under 60 characters, the name and what it is). Then a one-line greeting, the same blocks as the pitch with plain `-` bullets, a short sign-off, and the credits line. No images inline: say the pictures are attached.
- **Other (for example a README blurb or a post).** Keep the pitch rules and the order; change only the markup the target needs. Name the format in one line above the text.

The pitch rules apply to every format. Add a new format here when Gunther asks for one.

## The pictures

Capture both Dark and Light using the same current source and demo scenarios. Keep the existing filenames below for Dark; append `-light` before `.png` for Light. Keep app styling in the theme files; never recolor a captured PNG.

Within each theme, use this order:

1. `tinkerbell-spark.png`: Spark mid-sentence, even mid-word, with the whole UI visible (top row, chips) and one finished `#tag` and `+person` chip inline. No type-ahead list open. The text fits the story (Tony's assistant at work). The standalone screenshot needs no drawn cursor; the optional desktop composition adds one after the last typed letter.
2. `tinkerbell-main.png`: TinkerBell, All open, Today pane, sidebar with partly used folders.
3. `tinkerbell-phone.png`: TinkerBell Pocket on the phone. Rows use the full width, no source label on phone-made lines, no "New line" caption, logo and title centered in the header.
4. `tinkerbell-onboarding-replay.png`: the PC welcome tour as replayed from Help. It comes from `tools/shots/onboarding.py`, which also writes other onboarding shots: keep only the replay pair.
5. `tinkerbell-desktop.png` (shows how Spark sits unintrusively): the bottom-right corner of an ordinary workday desktop in a light Windows 11 style, so the viewer can imagine the rest of the screen. Spark sits at the bottom right right above the taskbar, with the fairy in the tray. A budget document and a team call run off the top and left edges, which feather out into transparency; only parts of them show, but enough for the jokes (Steve's typos and keyboard fights in the doc and the call chat, Tony joining as IronMan_Official). Spark is the real `spark-desk` shot (mid-sentence, scale 2); the rest is drawn by `tools/shots/desktop.py` (no logos or artwork).

## Demo data rules

- Demo data only (`tools/shots/demo/seed.json`; folders via its `folders` list): a project manager in Tony Stark's world, clearly fake. Funny, not silly.
- Mix three kinds of entries and interleave them in the list (the list is sorted by created, so set `age_days` to alternate the kinds): personal (tag `personal`, for example the anniversary with Pepper, the parking permit for the Iron Man suit), Avengers-level work (Helicarrier refit, Stark Expo, Avengers Tower), and quirky team management (Thor and lightning, Parker and the lab insurance).
- Never two similar items next to each other (birthday and anniversary). One joke only once per picture: Bruce and the lab safety appears once.
- Few tags (about 7), several people. Folders used partly: one tag folder and one people folder, the rest at top level.
- At least one private entry, so the blur shows.
- No due label "in 1 min": keep `follow_up_days` at -1 or lower, or +1 or higher, never 0.
- The phone shot uses phone-style lines (things you jot on the go) from the same story. Its seed carries the tag and person colors exactly as the PC sends them (`list_tags`, `list_persons` of the demo server), so the pills show the real colors.
- After a feature change, add it to the seed so the pictures show it.

## Quality rules

- If a picture shows a UI flaw, fix the source and shoot again; never crop around it. Examples found so far: a yellow button next to a dark one, a label wrapping to two lines next to a one-line label, two different names for the same button.
- Read every PNG before sending. Check: no cut-off text, no wrapped or mismatched buttons, no open type-ahead, no black (hide-from-capture) window, filled Today pane.
- Hide-from-capture stays off in shots.

## Theme selection

The current screenshot scripts default to Dark. For Light, use a temporary copy of the capture harness (keep it outside the repo):

- Laptop: create the browser context with `color_scheme="light"`; intercept only `**/api/status`, fetch its real response, set the returned JSON's `theme` to `"light"`, and fulfill it. The demo server currently hardcodes `status.theme` to `"dark"`; changing only the OS color scheme or local storage will be overwritten. All other API responses still come from the real demo core. Verify `html[data-theme="light"]` before capturing.
- Phone: set the demo seed's `settings.theme` and browser context's `color_scheme` to `"light"`. Use the real phone page with that local demo seed.
- Desktop: compose the matching Light `spark-desk` capture. Use dark text pixels to locate its caret (the default compositor detects light text for Dark), and draw a dark caret. Use the capture date in the taskbar.
- Use a fresh seeded server for each theme to avoid carrying chip usage and selections between packs. Keep the scenario text, sizes, scaling and clock matched.
- If the environment has no system Chrome, point the temporary harness at its available Chromium executable. Keep runtime-specific browser paths and launch flags out of app code.

## How to run

1. Laptop shots: `TB_NOW=<today>T09:00:00Z make shots-demo` (scenarios `spark` and `main` in `tools/shots/demo/scenarios.json`; shots land in `/tmp/tb-shots`). The first run often times out on the first page load: run it again.
2. Phone shot: `python3 -I tools/phone/demo-shot.py /tmp/out/tinkerbell-phone.png`.
3. Desktop shot: `make shots-demo NAMES=spark-desk`, then `python3 -I tools/shots/desktop.py /tmp/tb-shots/spark-desk.png /tmp/out/tinkerbell-desktop.png`.
4. Onboarding shots, Dark and Light in one go: `npm run build --prefix ui` and `cargo build -p tinkerbell-devserver` (for the Spark shot), then `python3 -I tools/shots/onboarding.py /tmp/ob` and copy only `tinkerbell-onboarding-replay.png` and its `-light` twin to `/tmp/out`.
5. Repeat for Light using the theme selection above; copy its PNGs to `/tmp/out` with the `-light` suffix. Inspect every image in both sets.
6. Commit both sets to `docs/marketing/` on the session branch, replacing the old files. Store the matching pitch as `pitch.txt`; keep `README.md` links current. This folder holds only the latest pack (the ten PNGs, pitch and README): git keeps older ones.
7. Show all ten PNGs in the chat, send the ZIP (PNGs plus pitch) for download, and paste the pitch text in the requested format (default Signal/WhatsApp).

The pictures always go with the text, whatever the format (owner rule, 2026-11-25): send the current ten PNGs and the ZIP every time. Re-shoot them only when he asks or the UI changed. Before sending, re-read `docs/tracker.md` and update `pitch.txt` if a bullet changed.
