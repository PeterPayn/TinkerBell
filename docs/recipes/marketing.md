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
- Shape: name and one-line hook; the capture moment (Win+Y, type, Enter, `#tags`, `+people`); what comes back (morning brief, untouched items, workday snooze, repeats, End of day confetti); 3 to 4 bullets (portable exe, dark and quick, local data with no cloud or account, phone capture by QR); "Want a copy? Tell me."; credits line `PeterPain Studios - Gunther Berthold`.
- Not a replacement for meeting minutes, email or OneNote: say so in one phrase.

## Current pitch

```
TinkerBell - a little work brain for the small stuff.

Something pops up at work: a to-do, a name, "ask Frank about that". Press Win+Y, type it, press Enter. Done. Add #tags and +people if you like.

Later TinkerBell brings it back: a morning brief with what is due, a nudge for things you left untouched, snooze by workdays, repeating items, and a little confetti when you close the day.

• One portable exe, no installer
• Dark, quick, Windows 11 look
• Your data stays in a local file. No cloud, no account.
• Capture on your phone, send it over by QR code

Not a replacement for email or meeting notes. Just a place for the small things.

Want a copy? Tell me.
PeterPain Studios - Gunther Berthold
```
