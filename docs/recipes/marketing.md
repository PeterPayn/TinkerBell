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
- Shape: name plus one line of set dressing (the fairy); the capture moment (Win+Y anywhere, type, Enter, never leave the work program, fully keyboard); what comes back (all tasks in reach, reminders, morning brief, workday snooze, repeats); 3 bullets (fully offline and on disk, phone companion with air-gapped QR transfer, optional hide from screen capture and screen sharing); a closing line on what it is for; "Want a copy? Tell me."; credits line `PeterPain Studios - Gunther Berthold`.
- Leave out: theme and look, "not a replacement for ..." lines (owner rule, 2026-11-20).

## Current pitch

```
TinkerBell - the little fairy that makes sure you don't forget.

A small, fully offline to-do helper and day planner that sits on the side of your work.

Something pops into your head? Press Win+Y anywhere, type it, press Enter. Saved. You never left the program you were working in. Fully keyboard, no clicking around. Add #tags and +people if you like.

Later it brings things back to you: a morning brief with what is due, reminders, snooze by workdays, repeating items. All your tasks stay in reach.

• 100% offline: no cloud, no account, no installer. One portable file, all data on your disk
• Phone companion app: jot things down on your phone and move them over by QR code. Air-gapped, no network involved
• Optional: hide it from screen capture and screen sharing

Easy to use, light, and out of your way. Just drop a thought in and get on with your day.

Want a copy? Tell me.
PeterPain Studios - Gunther Berthold
```
