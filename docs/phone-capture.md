# Phone capture via QR hand-off ("Pocket Spark")

Status per chunk: `tracker.md` (P1–P5).

## Goal

Capture lines on the phone as easily as in Spark, then move them into TinkerBell.
No server, no cloud, no network link between phone and laptop, no file copy,
nothing extra installed on the laptop.

## How it works for the user

1. On the phone, open "Pocket Spark" from the home screen.
2. Type a line, press Enter. It is saved on the phone. The field stays open for the next line.
3. Back at the laptop, tap **Send to laptop** on the phone. The phone shows a QR code.
   If the lines don't fit in one code, it cycles through several codes on its own.
4. In Spark or TinkerBell, click **Scan from phone**. A small camera pane opens.
5. Hold the phone up to the webcam. A progress bar fills. When it is full, the lines land in the Inbox.
6. TinkerBell shows "N items imported". On the phone, tap **Done, clear sent**.

## Phone side

- A single web page, installable to the home screen (PWA). Works offline after the first load.
- Same typing syntax as Spark: `#tag`, `+person`, due words. The phone stores the raw line.
  TinkerBell parses it with the Spark parser on import, so both behave the same.
- Lines are stored only on the phone, in the page's local storage.
- Each line gets a unique ID and a timestamp when it is typed.
- List of pending lines: swipe to delete, tap to edit.
- Dark look, matching Spark.
- Hosting: a static page (for example GitHub Pages). The page holds code only, never data.

## Transfer format

- Payload: the pending lines as a small JSON list (`id`, `text`, `created`).
- Compressed, then split into frames.
- Each frame carries: batch ID, frame number, frame count, data.
- The phone cycles the frames about 3 to 5 times per second until the user stops it.
- The laptop collects frames in any order and finishes when it has all of them.
- Size target: a typical batch (up to ~30 short lines) fits in 1 to 3 frames.

## Laptop side

- **Scan from phone** button in Spark and in TinkerBell.
- Opens a small camera pane, decodes QR codes in the webview, shows progress.
- Camera turns off as soon as the batch is complete or the pane is closed.
- Import: each line goes through the Spark parser into the Inbox, keeping its phone timestamp.
- Duplicate-safe: lines whose ID was already imported are skipped. Scanning the same batch twice does nothing harmful.
- Import result shown as a short toast: "12 imported, 3 already there".
- Imported phone IDs kept in the DB (small table), so the check survives restarts and updates.

## Why "clear sent" is manual

The transfer is one way. The phone cannot know the laptop got the lines.
So the phone keeps them until the user confirms. Thanks to the duplicate check, sending again is always safe.

## Chunks

P1–P5 in `tracker.md`. P1+P2 can be tested alone (any QR scanner app reads the codes). P3+P4 need the phone page.

## Open questions (numbered, with defaults)

1. **Where to host the phone page?** Default: GitHub Pages from the TinkerBell repo (needs the repo or a small separate repo to be public; the page has no data in it).
2. **Pairing and encryption (P5) in the first version?** Default: no, add later. Without it, any QR in TinkerBell's format can be imported, and lines sit unencrypted in the phone's browser storage.
3. **Tag/person autocomplete on the phone?** Default: comes with P5 pairing; until then the phone just accepts typed `#tag` / `+person`.
4. **Scan button in both windows?** Default: yes, in Spark's top row and in TinkerBell's top row.
5. **Phone page name?** Default: "Pocket Spark".

## Terms

- Air-gapped transfer: moving data without any network link.
- Animated QR code: one payload split over several QR codes shown in a loop.
- PWA (progressive web app): a web page installed to the home screen that works offline.
- Local-first: the data lives on the device, not on a server.
- Idempotent import: importing the same thing twice has the same result as once.
