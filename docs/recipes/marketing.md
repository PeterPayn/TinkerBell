# Recipe: marketing pack (screenshots and a chat pitch)

Goal: when Gunther says "pitch and screenshots", send him a ready pack he can paste into Signal or WhatsApp. Run only on request (owner rule, 2026-11-18: no UI runs unless asked).

## The pack

1. Three dark-mode PNGs, in this order: `tinkerbell-spark.png` (capture bar with a typed `#tag` and `+person`), `tinkerbell-main.png` (All open plus the Today pane), `tinkerbell-detail.png` (one entry open).
2. One pitch text, plain, under 120 words, no closing caveats.

## Screenshots

1. Demo data only: the project manager with the Avengers as people and matching projects (owner rule, 2026-11-19). Never shoot real data.
2. Use today's date as the clock: `TB_NOW=<today>T09:00:00Z make shots-demo`. Shots land in `/tmp/tb-shots`; the scenarios are in `tools/shots/demo/scenarios.json`.
3. Keep demo due dates away from "now". An entry due exactly now reads "in 1 min", which looks odd. Use `follow_up_days` of -1 or more, or +1 or more.
4. Read each PNG before sending. Check: no cut-off text, no "in 1 min", Today pane filled, no private or black (hide-from-capture) windows.
5. Copy to `/tmp/out` under the three names above and send them with SendUserFile. Never commit PNGs.
6. After a UI change, update the demo seed or scenarios so the shots show the new feature (for example a new sidebar section).

## Pitch text

- Plain text for Signal and WhatsApp: short lines, a blank line between blocks, `•` bullets. No headers, no tables, no links in markdown.
- Only features that are Implemented in `docs/tracker.md`. Re-read the tracker before each pitch and update the text.
- Shape: name plus one line of set dressing (the fairy), free and open source; the capture moment in 2 lines (Win+Y anywhere, type, Enter, never leave the work program, fully keyboard); a scannable bullet list, one short line each, grouped by what it does (capture, start of day, end of day, reminders, find, private, offline, phone, calendar and CSV); closing line; "Want a copy? Tell me."; credits line `PeterPain Studios - Gunther Berthold`. Little storytelling.
- Leave out: theme and look, "not a replacement for ..." lines (owner rule, 2026-11-20).

## Current pitch

```
TinkerBell 🧚 Small, fully offline to-do helper and day planner. Free, and going open source.

Press Win+Y anywhere, type a thought, hit Enter. Saved, and you never left your work program. All keyboard.

• Capture: one line, with #tags, +people and a due date
• Start of day: morning brief with what is due, overdue and left untouched
• End of day: review the day, confetti for what you finished
• Reminders: snooze by workdays, repeating items, "waiting for Tony" tracking
• Find it: search, filter by tag and person, important items on top
• Private: hide it from screen capture and screen sharing, blur private entries
• Offline: no cloud, no account, no installer. One portable file, data on your disk, daily backups
• Phone companion (optional, fully functional): capture on your phone, transfer by QR code. Air-gapped
• Add entries to your calendar, import and export CSV
• Updates keep your data

Want a copy? Tell me.
PeterPain Studios - Gunther Berthold
```
