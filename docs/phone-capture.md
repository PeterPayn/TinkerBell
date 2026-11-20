# Phone capture via QR hand-off ("Pocket Spark")

Status per chunk: `tracker.md` (P1–P10).

## Goal

Capture lines on the phone as easily as in Spark, then move them into TinkerBell.
The other way, TinkerBell hands the phone its tag and person names and the entries tagged **ToPhone**.
No server, no cloud, no network link between phone and laptop, no file copy,
nothing extra installed on the laptop.

## How it works for the user

1. On the phone, open "Pocket Spark" from the home screen.
2. Type a line, press Enter. It is saved on the phone. The field stays open for the next line.
3. Back at the laptop, tap **Send to laptop** on the phone. The phone shows a QR code.
   If the lines don't fit in one code, it cycles through several codes on its own.
4. In Spark or TinkerBell, click **Scan from phone**. A small camera pane opens.
5. Hold the phone up to the webcam. A progress bar fills. When it is full, the lines land in the Inbox.
6. TinkerBell shows "N items imported". The phone asks "Did the laptop import them?". Yes drops the lines.

## Laptop to phone (P8–P10)

1. Tag entries **ToPhone**. It is a normal tag, made at start, so it can be picked or typed (`#tophone` takes the stored casing).
2. In TinkerBell: sidebar Phone, **Send to phone**. The view shows cycling QR codes. Sent: all tag and person names with colors (hidden ones and the tags ToPhone and PhoneDrop left out) and every open entry tagged ToPhone (text, due date).
3. On the phone: **Get from laptop**, point the camera at the codes. The lists replace the phone's tag and person lists; entries are added or updated by their laptop id.
4. Click **Done**. TinkerBell asks whether the phone got the entries: **Yes, keep them here** (the ToPhone tag comes off), **Yes, delete them here** (soft delete, they are in Deleted) or **Not yet** (they stay tagged and go out again). Close and Esc skip the question.
5. Phone: tag and person names are suggestions while typing `#` or `+` (tap one to insert it). Tab **From laptop** lists the entries; tap one to tick it off.
6. Ticked entries ride in the next **Send to laptop** (payload `v3`, rows `D<TAB>id`). The laptop marks them done and takes the tag off; the phone asks "Did the laptop show ...?" and clears them on yes. Scanning twice does nothing, entries already closed or deleted are skipped.
- Private entries are sent only when Settings, Privacy, **Send private entries to the phone** is on (default off). The Send view says how many were left out.
- The phone keeps entries until they are ticked and confirmed, or the laptop listing changes them. Entries are stored unencrypted in the phone's browser storage (encryption is parked).
- Core: `Db::phone_outbox`, `phone_confirm`, `phone_done`; setting `phone_private`. No migration.

## Phone side

- A single web page, installable to the home screen (PWA). Works offline after the first load.
- Same typing syntax as Spark: `#tag`, `+person`, `#due:fri`, `#every:mon`, `#important`. The phone stores the raw line.
  TinkerBell parses it with the Spark parser on import, so both behave the same.
- Lines are stored only on the phone, in the page's local storage.
- Each line gets a unique ID and a timestamp when it is typed.
- List of pending lines: swipe to delete, tap to edit.
- Dark look, matching Spark.
- Hosting: GitHub Pages from this repo, folder `phone/`, published by the manual workflow
  `pocket-spark-pages` (Actions, run it from the Actions tab). The page holds code only, never data.
  The workflow stamps the commit id into `sw.js`, so each deploy refreshes the offline cache.
- Screen: pending lines newest first, input and **Send to laptop** at the bottom. Lines marked sent show a check.
  One header chip: **Sent (N): did it work?** while lines wait for confirmation (Yes drops exactly the last QR batch, Not yet keeps them),
  otherwise **Undo drop (N)** while dropped lines exist.
- Dropped lines are hidden. **Undo drop** (or the toast's Undo) brings back the latest dropped batch, unsent. After 3 days dropped lines are deleted for good, checked at every page start.
- Editing a line that was already sent gives it a new ID, so the laptop treats it as new.
- Deleting by swipe shows a 6 s Undo.

## Transfer format

- Payload text: first line says the kind (plain text). `v1` phone to laptop: one line per entry, `id TAB seconds(base36) TAB text`. `v3` phone to laptop: the same plus rows `D TAB <laptop entry id>` for entries ticked off. `L1` laptop to phone: rows `T TAB name TAB color`, `P TAB name TAB color`, `E TAB id TAB due(seconds, base36 or empty) TAB text`. `v2` is reserved for an encrypted payload (parked, not built). A decoder rejects any head it does not know (the laptop takes `v1` and `v3`, the phone only `L1`), so mixed-up or old versions fail loudly instead of importing garbage.
  `id` is 8 random base36 chars. Tabs and line breaks inside a line become spaces.
- Compressed (deflate-raw), base64url, split into frames of 320 data chars (`FRAME_DATA_CHARS`).
- Frame text (plain ASCII, so any QR scanner app shows it): `TB1:<batch>:<n>/<count>:<data>`.
  `batch` = first 8 chars of base64url(SHA-256 of the compressed bytes); the decoder recomputes it and rejects a mismatch.
  `n` is 1-based. Reference code: `phone/frames.js`, tests: `tools/frames.test.mjs`.
- The phone cycles the frames about 3 to 5 times per second until the user stops it.
- The laptop collects frames in any order and finishes when it has all of them.
- Size: 30 short lines fit in 2 frames (about 73x73 modules per code at error correction M).

## Laptop side

- **Scan phone entries** in the **Phone** section of TinkerBell's sidebar (its only item).
  Scanning lives only in TinkerBell, never in Spark.
- The pane (`ui/src/Scan.svelte`) decodes the QR codes with jsQR, shows a progress bar and "N of M codes".
  The view keeps its size in every state.
- The preview is mirrored (selfie view) so moving the phone feels natural. Only the display is mirrored; decoding reads the raw frame.
- Camera turns off as soon as the batch is complete or the pane is closed.
- Import (`ui/src/lib/phoneimport.ts`): each line is read with the same helpers as Spark (`ui/src/lib/spark.ts`, `persons.ts`),
  so `#tag`, `+person`, `#due:`, `#every:`, `#important`, `#private` behave the same. Every phone line lands in the Inbox and carries the tag `PhoneDrop` (created on first import), whatever tags it has. Removing the tag and the Inbox flag is the review. No tag or person lists ever go to the phone: the phone knows nothing about the laptop.
  The entry keeps its phone time as `created_at`, source `phone`.
- Duplicate-safe: lines whose ID was already imported are skipped. Scanning the same batch twice does nothing harmful.
- Result toast in TinkerBell: "12 imported, 3 already there". A line that fails to save is not marked, so scanning again imports it.
- Imported phone IDs live in table `phone_import` (migration 008), so the check survives restarts and updates.
  Core: `Db::phone_seen`, `create_entry` with `phone_id` and `phone_created`; an id that is already there writes nothing.
- A line of only tags has no text and is skipped.
- Needs a webcam and Windows camera access for desktop apps (Settings, Privacy & security, Camera).

## Why dropping needs a confirmation

The transfer is one way. The phone cannot know the laptop got the lines.
So the phone keeps them until the user confirms. Thanks to the duplicate check, sending again is always safe.

## Chunks

P1–P10 in `tracker.md`. P8–P10 (laptop to phone) need the phone page deployed to be tried on a phone. P1+P2 can be tested alone (any QR scanner app reads the codes). P3+P4 need the phone page.

## Open questions (numbered, with defaults)

1. **Encryption?** Parked. The format reserves `v2` for it. Until then any QR in TinkerBell's format can be imported, and lines sit unencrypted in the phone's browser storage.
2. **Tag/person autocomplete on the phone?** Built in P9 (owner decision 2026-11-20, replaces 2026-11-19): only tag and person names, and ToPhone entries, go from laptop to phone.
3. **Phone page name?** Default: "Pocket Spark".

## Terms

- Air-gapped transfer: moving data without any network link.
- Animated QR code: one payload split over several QR codes shown in a loop.
- PWA (progressive web app): a web page installed to the home screen that works offline.
- Local-first: the data lives on the device, not on a server.
- Idempotent import: importing the same thing twice has the same result as once.
