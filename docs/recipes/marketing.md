# Recipe: marketing pack (screenshots and a chat pitch)

Goal: when Gunther says "pitch and screenshots", send him a ready pack he can paste into Signal or WhatsApp. Run only on request (owner rule, 2026-11-18: no UI runs unless asked).

## The pack

1. Three dark-mode PNGs: `tinkerbell-spark.png` (capture bar mid-sentence, one inline `#tag` and `+person` chip, no type-ahead list open), `tinkerbell-main.png` (TinkerBell, All open, Today pane, tag and people folders), `tinkerbell-phone.png` (Pocket Spark on the phone).
2. One pitch text, plain, no closing caveats.

## Screenshots

1. Demo data only (owner rule, 2026-11-19): a project manager who is also Tony Stark's assistant. Mix of personal entries (tag `personal`, for example the anniversary with Pepper, the Iron Man suit's parking permit), Avengers-level work (Helicarrier refit, Stark Expo) and quirky team management (Bruce and lab safety, Thor and lightning). Few tags (6), several people, partial folders (a "Projects" tag folder and a "Team" people folder, the rest at top level). The data lives in `tools/shots/demo/seed.json`; folders are seeded with `folders`.
2. Laptop shots: `TB_NOW=<today>T09:00:00Z make shots-demo`. Shots `spark` and `main` land in `/tmp/tb-shots`. The first run often times out on the first page load; run it again.
3. Phone shot: `python3 -I tools/phone/demo-shot.py /tmp/out/tinkerbell-phone.png` (360x800 at 3x, dark, Avengers lines).
4. Keep demo due dates away from "now". An entry due exactly now reads "in 1 min". Use `follow_up_days` of -1 or lower, or +1 or higher.
5. Read each PNG before sending. Check: no cut-off text, no "in 1 min", no open type-ahead, no black (hide-from-capture) windows.
6. Copy to `/tmp/out` and send with SendUserFile. Never commit PNGs.
7. After a UI change, update the demo seed or scenarios so the shots show the new feature.

## Pitch text

- Plain text for Signal and WhatsApp: short lines, a blank line between blocks, `•` bullets. No headers, no tables, no links in markdown.
- Only features that are Implemented in `docs/tracker.md`. Re-read the tracker before each pitch and update the text.
- Shape: name plus one line (what it is), free and going open source; the offline, portable, no-account, local-file, lightweight points FIRST (owner rule, 2026-11-20: his strongest selling point); then the capture moment (Win+Y anywhere, type, Enter, never leave the work program, fully keyboard); then a scannable bullet list, one short line each; "Want a copy? Tell me."; credits line `PeterPain Studios - Gunther Berthold`. Little storytelling.
- Leave out: theme and look, "not a replacement for ..." lines (owner rule, 2026-11-20).

## Current pitch

Gunther's own wording (2026-11-20). Keep it; change only what the tracker makes outdated.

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
• Phone companion (optional, fully functional): capture on your phone, transfer by QR code. Air-gapped
• Add entries to your calendar, import export functions
• Seamless updates, your data is kept

Want a copy? Tell me.
PeterPain Studios - Gunther Berthold
```
