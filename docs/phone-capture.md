# Phone capture via QR hand-off ("TinkerBell Pocket")

Status per chunk: `tracker.md` (P1–P16).

**The phone side is the Android app, nothing else (owner rule, 2026-11-20).** The page in `phone/` is shipped inside the app. There is no hosted web page, no PWA install and no iPhone version. The local web server in `make phone-test` is only a test harness.

## Goal

Capture lines on the phone as easily as in Spark, then move them into TinkerBell.
The other way, TinkerBell hands the phone its tag and person names and the entries tagged **ToPhone**.
No server, no cloud, no network link between phone and laptop, no file copy,
nothing extra installed on the laptop.

## How it works for the user

1. On the phone, open "TinkerBell Pocket" from the home screen.
2. Type a line, press Enter. It is saved on the phone. The field stays open for the next line.
3. Back at the laptop, tap **Send to PC** on the phone. The phone shows a QR code.
   If the lines don't fit in one code, it cycles through several codes on its own.
4. In Spark or TinkerBell, click **Scan from phone**. A small camera pane opens.
5. Hold the phone up to the webcam. A progress bar fills. When it is full, the lines land in Review.
6. TinkerBell shows "N items imported". The phone asks "Did the laptop import them?". Yes drops the lines.

## Laptop to phone (P10, P21, P22)

1. Tag entries **ToPhone**. It is a normal tag, made at start, so it can be picked or typed (`#tophone` takes the stored casing).
2. In TinkerBell: top row Phone, **Send to phone**. The view shows cycling QR codes. Sent: all tag and person names with colors (hidden ones flagged, so the phone keeps them out of its lists until Show hidden; the tags ToPhone and FromPhone left out) and every open entry tagged ToPhone (text, due date).
3. On the phone: **Get from PC**, point the camera at the codes. The lists replace the phone's tag and person lists; entries are added or updated by their laptop id.
4. Click **Done**. TinkerBell asks whether the phone got the entries: **Yes, keep them here** (the ToPhone tag stays; the entries go out again with every Send to phone, and the phone refuses a copy that is not newer than its own), **Yes, delete them here** (soft delete, they are in Deleted) or **Not yet** (they stay tagged and go out again). Close and Esc skip the question.
5. Phone: tag and person names are suggestions while typing `#` or `+` (tap one to insert it). The entries join the phone's one list (label **Laptop**); tap one to tick it off.
6. Ticked laptop entries ride in the next **Send to PC** (rows `D<TAB>id`). The laptop marks them done and takes the tag off. Scanning twice does nothing, entries already closed or deleted are skipped.

## One list, two-way (P11, P12)

The laptop is the system of record. The phone only carries entries.

- One list, newest phone-made lines first, laptop entries after. Row, in fixed columns (same rules as the laptop list, `ui-ux.md`): status dot (none while Open, blue Waiting, green Done), tick box, text with a small label (**Phone** or **Laptop**, no created date; a gold star when important), due time in plain words (the follow-up date, else the snooze time; "overdue" in orange; phone-made lines have none), and on laptop rows a **⋯** button. Tick any row; the box stays in the same place in every state. Tapping a phone-made open row's text edits it; swipe left deletes a phone-made row.
- Search box (always there): matches the text of every row. Scope row (see Scope row below) with the **Filter** button (a pane, so nothing shifts): Source (phone and laptop / phone / laptop), Tag (tags typed in phone-made lines; the laptop sends no tags per entry), Due (entries due or snoozed until today, or overdue), Importance (important only; for phone-made lines that is the `#important` word). The filter is not saved; every start shows Open.
- **Done is the fast path** (P14): tap the tick box (a larger tap area than it looks) or swipe the row right (the box fills gold at 90 px). The row stays about 1.6 s, struck through, with an **Undo** toast, then fades out; it keeps its place meanwhile. Swipe left deletes a phone-made line, as before.
- The **⋯** button on a laptop row opens a sheet: **Mark done** (or Reopen), **Edit text** (the footer field becomes "Editing a task"; Save rewrites the task line, the description field is not on the phone), **Waiting** (or back to Open), **Important** on or off, **Snooze** (Later today, Tomorrow morning, In 3 working days, Next Monday; Clear snooze while one is set), and **Delete task** at the bottom (Undo toast; a deleted task shows under Deleted and leaves the phone once the laptop has it; on the laptop it goes to Deleted, restorable). The times use the same rules as the laptop (one shared module, `phone/snooze.js`, tested by `tools/snooze.test.mjs`). "Don't remind me" is not offered on the phone. Phone-made lines have no sheet: Important is the `#important` word, and Waiting and snooze belong to laptop entries.
- The phone keeps, per laptop entry, the values as the laptop last sent them (`base`). What differs is the change list. A newer Send to phone replaces the laptop's values but keeps a change the phone made and has not sent.
- One **Send to PC** carries everything: new phone-made lines (open or done), done marks for laptop entries, and the change list. Payload `v5` is used only when there is a change (rows `M TAB id TAB field TAB value`: `status` waiting|open|dropped (the wire keeps the old word; the laptop deletes the entry), `text` the new task line, `important` 1|0, `snooze` base36 seconds or empty); `v4` only when a phone-made line is ticked; otherwise `v1` or `v3` as before. Laptop side: `Db::phone_apply`; an entry that is closed or deleted is skipped, and setting a value it already has changes nothing, so scanning twice is safe. The laptop's outbox is now payload `L2` (flags `w` waiting, `i` important, plus the snooze time); the phone page reads `L1` and `L2`. A phone page older than this change cannot read `L2`: deploy the page first.
- A phone-made line ticked on the phone arrives done: tag `FromPhone`, not in Review, done time = the phone's tick time (kept between its creation and now). It skips recurrence.
- A line already imported and ticked afterwards (same id, sent again) closes the imported entry (`phone_close_seen`), unless it is closed or deleted already.
- One confirmation: "Did the laptop show: 5 lines imported (2 done), 1 entry marked done and 2 entries updated?". Yes: everything sent leaves the phone (phone-made lines can come back with Undo send for 3 days, ticked laptop entries are cleared); changed laptop entries stay and their new values become the starting point. Laptop entries not ticked stay. No, or an incomplete scan: nothing changes, sending again is safe.
- Ticking again or unticking after sending marks the row unsent, so it goes out again.
- The next **Send to phone** replaces the laptop part of the list, so entries closed or untagged on the laptop vanish from the phone.
- To carry a phone-made task on the phone again, tag it ToPhone on the laptop and send it.
- Private entries are sent only when Settings, Privacy, **Send private entries to the phone** is on (default off). The Send view says how many were left out.
- The phone keeps entries until they are ticked and confirmed, or the laptop listing changes them. Entries are stored unencrypted in the phone's browser storage (encryption is parked).
- Core: `Db::phone_outbox`, `phone_confirm`, `phone_done`, `phone_apply`; setting `phone_private`. No migration.

## Phone side

- A single web page (`phone/`), shipped inside the Android app. Works offline: the files are in the app.
- Same typing syntax as Spark: `#tag`, `+person`, `#due:fri`, `#every:mon`, `#important`. The phone stores the raw line.
  TinkerBell parses it with the Spark parser on import, so both behave the same.
- Lines are stored only on the phone, in the page's local storage.
- Each line gets a unique ID and a timestamp when it is typed.
- One list of phone-made lines and laptop entries: tick, filter, swipe right to finish, swipe left to delete, tap to open the task (see "One list, two-way" and "App shell").
- Dark look, matching Spark. Same smooth-transition rule as the laptop (`ui-ux.md`): sheets, toast, type-ahead bar and the empty note fade (the type-ahead bar floats above the input, so nothing moves); rows fade in, and a removed row fades out before its space closes; dot, tick box and due colour change smoothly. One time, `--fade` (200 ms) in `phone/style.css`; reduced-motion users get none.
- Delivery: the native Android app "TinkerBell Pocket" (`android-app.md`), which ships this page inside the app. The page holds code only, never data.
- Screen: pending lines newest first, input and **Send to PC** at the bottom. Lines marked sent show a check.
  One chip above the input line, where the tag suggestions come out (owner rule, 2026-11-23): **Sent (N): did it work?** while lines wait for confirmation (Yes drops exactly the last QR batch, Not yet keeps them),
  otherwise **Undo send (N)** while confirmed lines can come back.
- Confirmed lines are hidden. **Undo send** (or the toast's Undo) brings back the latest confirmed batch, unsent. After 3 days they are deleted for good, checked at every page start.
- Editing a line that was already sent gives it a new ID, so the laptop treats it as new.
- Deleting for good (task view, **Delete for good**) shows a 6 s Undo. A swipe never deletes for good: it moves the row to Deleted (see "App shell").

### Full task editor (PF4)

Every task has the same editing controls, regardless of origin: title/description, status, Important/Private/Review, tags/people, due date, snooze presets and date/time, repeat, handed to and follow-up. Immediate field changes offer Undo. Description typing saves immediately; a failed title save stays in the editor. Due/snooze picker cancellation changes nothing; explicit Clear removes the value. Hand-off sets Waiting. Phone-owned repeats generate a single copy after an absence and ask whether to pause at two open copies; PC-owned schedules generate on the PC. Add to calendar shares an .ics through the native system sheet (browser: download); private tasks are blocked. The new sync engine owns transmission of fields absent from v6/L3.

## App shell (P15)

- Header: menu button (☰), the Spark logo, the name, the sent chip.
- **Tap a row** opens the **task view** (full screen). The box and the right swipe tick. Before P15 a tap on a phone line edited it and a tap on a laptop row ticked it; the left swipe deleted a phone line.
- **Swipe right = done, swipe left = delete** (laptop and phone rows alike; done and deleted rows ignore swipes). While swiping the row tints (green, grey-orange) and a word shows in the gap ("✓ Done", "Delete ✕"); past 90 px the tint is full and the release acts. Another way to finish: tap the row, tap **Mark done** in the task view.
  - **Done** keeps the P14 behaviour (struck through, Undo, then fades) and adds a little joy: sparks from the box, a short glow on the row, a changing friendly toast word ("Done. Nice one!"), a 18 ms buzz. Settings can turn the celebration and the buzz off; reduced-motion skips the sparks.
  - **Drop** = "I will not do this", not delete. The row slides away to the left, the toast says "Line dropped." / "Task dropped." with Undo. A dropped row is grey with a grey dot, sits at the end of All, and has its own menu view **Dropped**. In the task view the big button reads "Dropped: tap to bring back". A dropped *laptop* task travels as status `dropped` (as before). A dropped *phone* line (`line.drop`, epoch ms) cannot be ticked; it is sent as state `dropped` and arrives dropped on the laptop (see Two-way sync). It can be brought back or deleted for good (task view, or Settings, **Delete dropped lines**).
- Task view, top to bottom: source, the text, status and due time in plain words, then **Mark done** (done: "tap to reopen"; a deleted task: "tap to bring back"; marking done closes the view and the list row shows the Undo), **Edit text** (edits the title in place; tapping the title does the same: Enter or tap away keeps, Escape cancels) and **Important**, for PC tasks **Waiting** and **Snooze, delete** (the ⋯ sheet), for phone lines **Delete for good**, then **Tags** and **Notes**.
  A closed PC task shows only the reopen button.
- Tags live inside the line text. On a phone line a chip removes its tag, the field adds one (`#tag` is appended); both go through the same path as a text edit, so a line that was already sent gets a new ID. Laptop tasks carry no tags on the phone: the view says they are edited on the laptop.
- **Description**: free text per row (the laptop `description`), saved on every keystroke, kept in `state.notes` under `own:<id>` or `laptop:<id>` (moved along when a sent line gets a new ID). It syncs both ways with the note field of the payloads. A row with a description shows "· description" next to its source label. It is deleted at the next page start when its row is gone.
- **Menu** (drawer from the right, button at the right of the header, order top to bottom): Task list (Brief, Open, Waiting, Done, Deleted, All, Important, each with its count; picking one resets Source, Tag, Due, Importance and Search), Tags (every tag on a phone line with its count; picking one shows All rows with that tag), Laptop (Send to PC with the count, Get from PC), App (Settings, Help, About; pinned at the bottom so they never scroll away). The task list is a two-column grid.
  The scope row under the header is the short way to a tag or person (see Scope row below).
- **Settings** (full screen, from the menu): **Look** (System, Light, Dark; default Dark; System follows the phone; the theme is set before the first paint so a light theme does not flash dark; colours are CSS variables, the light set is `:root[data-theme="light"]`), **Feel** (Celebrate when a task is done, Vibrate on done and drop; both default on), **Start** (the list the app opens on; default Open), **Data** (count of dropped phone lines, **Delete dropped lines** with a confirm). Stored in `state.settings` on the phone only.
- **Help** is phone specific (add a line, open a task, done, delete, find, send, get, notes, data). **About** shows the version (the commit id in the offline cache name), the maker, the AI note and where the data lives.

## Transfer format

- Payload text: first line says the kind (plain text). `v1` phone to laptop: one line per entry, `id TAB seconds(base36) TAB text`. `v3` phone to laptop: the same plus rows `D TAB <laptop entry id>` for entries ticked off. `v4` phone to laptop: like `v3`, with a fourth column in a line row, `id TAB seconds TAB done-seconds(base36, empty = open) TAB text`. `L1` laptop to phone: rows `T TAB name TAB color`, `P TAB name TAB color`, `E TAB id TAB due(seconds, base36 or empty) TAB text`. `v2` is reserved for an encrypted payload (parked, not built). A decoder rejects any head it does not know (the laptop takes `v1`, `v3` and `v4`, the phone only `L1`), so mixed-up or old versions fail loudly instead of importing garbage.
  Row `B TAB database id` (UUID): which laptop database the held tasks came from. `L1`–`L3` carry it to the phone, the phone sends it back in `v6`. The laptop applies task rows only when it matches its own database; older decoders skip the row.
  `id` is 8 random base36 chars. Tabs and line breaks inside a line become spaces.
- Compressed (deflate-raw), base64url, split into frames of 320 data chars (`FRAME_DATA_CHARS`).
- Frame text (plain ASCII, so any QR scanner app shows it): `TB1:<batch>:<n>/<count>:<data>`.
  `batch` = first 8 chars of base64url(SHA-256 of the compressed bytes); the decoder recomputes it and rejects a mismatch.
  `n` is 1-based. Reference code: `phone/frames.js`, tests: `tools/frames.test.mjs`.
- The phone cycles the frames about 3 to 5 times per second until the user stops it.
- The laptop collects frames in any order and finishes when it has all of them.
- Size: 30 short lines fit in 2 frames (about 73x73 modules per code at error correction M).

## Laptop side

- **Scan phone entries** in the **Phone** menu of TinkerBell's top row (next to Send to phone).
  Scanning lives only in TinkerBell, never in Spark.
- The pane (`ui/src/Scan.svelte`) decodes the QR codes with jsQR, shows a progress bar and "N of M codes".
  The view keeps its size in every state.
- The preview is mirrored (selfie view) so moving the phone feels natural. Only the display is mirrored; decoding reads the raw frame.
- Camera turns off as soon as the batch is complete or the pane is closed.
- Import (`ui/src/lib/phoneimport.ts`): each line is read with the same helpers as Spark (`ui/src/lib/spark.ts`, `persons.ts`),
  so `#tag`, `+person`, `#due:`, `#every:`, `#important`, `#private` behave the same. Every phone line lands in Review and carries the tag `FromPhone` (created on first import), whatever tags it has. Removing the tag and Review flag is the review. No tag or person lists ever go to the phone: the phone knows nothing about the laptop.
  The entry keeps its phone time as `created_at`, source `phone`.
- A line is imported by one core call, `Db::import_phone_line`: entry, tags, people, repeat, status (a line with a done time arrives closed), description and the `phone_import` mapping in one transaction. A failure imports nothing.
- Duplicate-safe: lines whose ID was already imported are skipped (a done one closes the imported entry, see above). Scanning the same batch twice does nothing harmful.
- Result toast in TinkerBell: "12 imported, 3 already there". A line that fails to save is not marked, so scanning again imports it.
- Imported phone IDs live in table `phone_import` (migration 008), so the check survives restarts and updates.
  Core: `Db::phone_seen`, `Db::import_phone_line`; an id that is already there writes nothing.
- A line of only tags has no text and is skipped.
- Needs a webcam and Windows camera access for desktop apps (Settings, Privacy & security, Camera).

## Why dropping needs a confirmation

The transfer is one way. The phone cannot know the laptop got the lines.
So the phone keeps them until the user confirms. Thanks to the duplicate check, sending again is always safe.

## Entry sheet (P23)

- Tapping the line (or the small **#** button next to it) opens the **sheet** above the line; it grows up and folds down when the list is tapped. While a line from the list is being edited the sheet stays closed.
- Two rows (reworked 2026-11-30). Top row: what is on for new lines; empty, it shows a dashed slot with # and + (no words); a tap on a chip switches it off. Second row, scrolls sideways (arrows at its left and right end show where there is more): **★**, **Due** (opens a list upward: **Today, Tomorrow, Monday, Date**; the date is picked with the phone's date picker; the chosen day shows as "Due Tmrw" in the top row), **#** (All tags), the tags, **+** (All people), the people, **Private**. A chip that is on moves to the top row; switching it off puts it back in its place. Chips are keyed and only change on a toggle, never on a keystroke. Chips show names, never `#` or `+`. Important is for one line only. Private stays on like a tag (it is counted in the **#** button) and adds `#private`. There is no Review chip: lines from the phone arrive in Review anyway.
- **Remembered:** the tags and people that are on stay on for every new line, also after the app is closed (`compose` in the page's local storage). The **#** button shows how many are on (`#2`), so a remembered tag is never silent. The due day is for one line only: it clears after Add.
- Add saves the typed text plus the sheet's tags, people and due word as plain text (`milk #Shopping #Personal`). A tag typed in the line counts once and for that line only. The transfer format does not change.
- **Order:** in the scroll row, names used on the phone lately come first, then the PC's order from the last scan; people the same way. The order is worked out when the sheet opens and again after each Add (what was just used moves to the front); typing never reorders it.
- **All lists** float above the sheet and move nothing. Tags A–Z, people most recent first. The field on top filters; when nothing matches it offers **Add "name"** (kept on the phone in `mine`). A tap on a name switches it on or off and the list stays open. A tap elsewhere in the footer closes the list; a tap outside the footer closes the sheet too.
- **Tag pop:** after Add, the tags, people and due word of the new row, and the matching chips in the sheet, pop once (scale and a short glow; none with reduced motion).
- Row chips (list and task view) show names without `#` and `+`; typed text keeps them.
- **In the line:** a finished word (followed by a space) that is a #tag or +person gets a pill behind the text, in its colour (the pill is only a background, so the caret never drifts). The finished word also takes the stored casing of the tag or person it names; new names stay as typed. Add checks the whole line again for keyboards that do not report the space.
- **Due words** use the PC grammar (`today`, `tomorrow`, a weekday, `nextfri`, `nextweek`, `2d`, `3w`, `1m`, `in 2 weeks`, `YYYY-MM-DD`). Add saves the date it means on the day of typing (`#due:2026-11-27`), so a line sent a day later keeps its day. Phone lines show their due day in the row (end of that day), like PC entries. Unknown words stay as typed.
- Not on the phone: renaming, deleting, colours, pins (laptop only).

## Swipe hint (P24)

- The word and icon behind a swiped row show from 12 px of movement (green check right, orange delete left).
- One **peek** after install: the first open row slides 64 px right, then left, then back. It runs once (`settings.hinted`); **Help, Show the swipe hint** replays it. Reduced motion skips it.

## LLM batch on the phone (LB3)

Settings, then **LLM batch** (never on the list screen). Copy prompt, paste the LLM answer, chips for every entry (tags, people, Private, Important, due; no Inbox chip, the PC puts every imported open line in its Inbox), one confirmation with the count, Undo for the whole batch (the toast, later **Undo last batch** on the screen), tags in the answer take the spelling of tags you have, a second paste of the same answer adds nothing, failed lines behind **Show what did not work** with Copy fix prompt (kept until the next paste or Clear list). The prompt holds no app data. Entries are normal phone lines (the detail lines are the note) and travel with Send to PC. Reader and prompts: `phone/batch.js`, shared with the PC; shared example pastes: `tools/batch-cases.json`. Details: architecture, LLM batch.

## Chunks

P1–P16, P23 and P24 in `tracker.md`. P10, P21 and P22 (laptop to phone) need the Android app on a phone (debug APK from `android-app`). P1+P2 can be tested alone (any QR scanner app reads the codes). P3+P4 need the app.

## Open questions (numbered, with defaults)

1. **Encryption?** Parked. The format reserves `v2` for it. Until then any QR in TinkerBell's format can be imported, and lines sit unencrypted in the phone's browser storage.
2. **Tag/person autocomplete on the phone?** Built in P22 (owner decision 2026-11-20, replaces 2026-11-19): only tag and person names, and ToPhone entries, go from laptop to phone.
3. **Phone page name?** Default: "TinkerBell Pocket".

## Terms

- Air-gapped transfer: moving data without any network link.
- Animated QR code: one payload split over several QR codes shown in a loop.
- Local-first: the data lives on the device, not on a server.
- Idempotent import: importing the same thing twice has the same result as once.

## Two-way sync (P16)

Every phone line and every changed PC task carries the time of its last change. Both clocks are trusted.

- **Rule.** Only one side changed since the last agreement: that side wins. Both changed and the content differs: the laptop asks (Decide popup). Same content on both: nothing to decide.
- **Laptop side.** `entry.modified_at` against the agreed stamp: the `base` the phone sends for a task, or `phone_import.synced_at` for a line the laptop imported (migration 014). Core: `phone_sync` in `phone_sync.rs` (dry run first, then apply with decisions `phone`, `pc` or `skip`) and `phone_baseline`.
- **What syncs.** Text, state (open, waiting, done, deleted; deleted travels as the old word `dropped`), Important, snooze and the description (payload field `note`).
- **Payloads.** Phone to laptop `v6`: `N` rows for phone lines, `E` rows for PC tasks with `base`, `at`, state and description (field `note`). Laptop to phone `L3`: adds `modified` and the description (field `note`). Older heads (v1, v3 to v5, L1, L2) are still read.
- **Decide popup** (`ui/src/Decide.svelte`). PC version left, phone version right, title and differences highlighted, newer side marked. The whole card is the button. The other card fades, the chosen one blings, glides to the middle, fades up like Spark's saved text, and the next pair moves up. Top row: Keep all PC, Keep all latest (newer stamp, tie goes to PC), Keep all phone. Abort asks: abort the full transfer (nothing imported) or only the mismatched tasks (others go through; undecided ones stay as they are).
- **Phone.** A line stays on the phone after the laptop confirmed it (`line.synced`) and is sent again when it changes. Closed lines are tidied away after 3 days. After a confirmed send the phone treats what it sent as agreed; after Keep PC it takes the PC values at the next Get from PC. The phone answers Not yet after an abort.
- **Out of date notice (owner rule, 2026-11-20).** The laptop is the master copy. The phone sends, in `v6`, a row `S TAB stamp` (the list stamp of the tags and people it last got; `L3` carries it as `S`) and a row `K TAB id TAB modified` per laptop entry it holds. Scanning, `Db::phone_stale` compares them with the laptop as it was before the import: different lists, a ToPhone entry the phone lacks or has an older version of. Then, and after any Keep PC decision, the result says "the phone is out of date: use Send to phone, then Get from PC". Entries the laptop no longer lists do not count (the phone keeps them until confirmed). No stamp (older phone page): no notice, except after Keep PC. Phone lines still import in every case. No migration.
- **PC changes to phone lines come back (P29).** `Db::phone_outbox` lists `lines` (`OutLine`): every imported phone line tagged FromPhone whose `modified_at` is later than `phone_import.synced_at`, done and deleted ones included (state `done`, `dropped`). Private ones follow the Privacy setting. `L3` carries them as rows `F TAB phone line id TAB modified TAB state TAB note TAB text` (text without tags); older phones skip the row. After Get from PC the phone compares them with its lines (`planBack` in `phone/compose.js`) and shows one sheet: "N lines changed on the PC. Update?" with Update and Not now. Last-write-wins: a line the phone did not change is taken from the PC; a line both sides changed goes to the newer change time, a tie to the PC, and the sheet marks which side is newer. The phone keeps its own tag and person words when it takes new text (`retext`). A taken line is stamped changed, so the next Send to PC confirms it and the laptop stops listing it. A phone win goes out with a row `W TAB phone line id TAB modified` (v6): the laptop decides it for the phone while the task is still that version, so the Decide popup does not ask again. Not now: nothing changes, the next Send to phone offers it again. No migration.
- **Not synced.** Tags on phone lines travel inside the line text. Laptop-side tag changes on a phone-made line do not come back; text, state and description do.

## Received box and the Phone screen (owner rule, 2026-11-20)

- No code to compare. The receiver already checks everything (frame checks, whole-batch hash), so a damaged or incomplete scan imports nothing and shows no result.
- The sender shows its count big beside the QR ("Sending 4 entries" on the PC, "3 lines, 2 PC tasks" on the phone).
- The receiver shows a big green **Received: <same count>** the moment everything is applied. The phone shows it in a popup, the PC at the top of the Phone screen.
- Anything left out turns it into a big red **Incomplete** with the reason: tasks left undecided in the Decide popup, or lines that could not be saved. The answer on the sender is then Not yet. A fully aborted transfer shows only the abort message.
- The sender asks afterwards whether the other device said Received with these counts: phone Yes, it did / Not yet, PC Not yet / Yes, keep them here / Yes, delete them here.
- A new scan or send clears the old result, so a stale green box is never on screen.
- Laptop: the Phone tab is a screen (see `ui-ux.md`). After a scan it lists the received tasks under the box.
- The tag phone lines carry is `FromPhone` (was `PhoneDrop`; migration 016 renames or merges).

## Appearance

TinkerBell Pocket offers System, Light and Dark in Settings. The choice is stored on the phone; System follows the Android appearance preference. Both palettes match TinkerBell: opaque coloured labels and selected chips use ivory text, while unselected chips use muted tinted surfaces. Light uses the approved Paper & Vermilion (E) treatment: a light header, paper-framed fairy logo, text tabs with a vermilion selection line, and bright-gold actions with dark ink. Dark keeps obsidian surfaces and a gold navigation line; both modes use thin chip boundaries. Theme choices do not transfer with tasks.

- **Brief on the phone (PF9)**: menu Brief opens a full-screen card deck, using the same `briefGroup` rules as the PC: needs you today, added today, due within 3 days, open and untouched for 14 days; snoozed and reviewed tasks are out. Both the menu count and deck read structured task fields (phone and PC), including snooze and modification time. After 5:00, the first idle foreground open with tasks asks “Brief now?”: Yes now, Not today, In 1 hour; the answer survives a restart. Manual Brief always works. Cards show title, tags, people, importance, due/snooze, description and attachment count. Swipe right = next, left = previous, with button alternatives. Snooze presets, a picked date, or Keep answer once and advance; Keep reviews today only. Done lifts/fades green, Delete drops/fades red; both skip back-navigation. Undo restores the card and task. Unanswered swipes lead to a skipped-task round; All clear celebrates unless celebrations or motion are off. Haptics respect Vibration. Back closes the deck without answering remaining tasks. Daily notification scheduling belongs to PF8.

## Scope row (P28)

- Under the title, one scrolling row: **All N**, then the tags, then the people that have open phone lines, each with its open count, most open first (`renderScope` in `app/filters.js`). It replaces the Open, Waiting, Done and All tabs. The Filter button (funnel) is at its right end and lights only for Source, Due or Important.
- A tap on a tag or person sets `filter.tag` or `filter.person` (one at a time); a second tap clears it. PC tasks carry no tags on the phone, so they show only under All.
- The scoped tag or person is left off the row pills (`richText` with `scoped`). A line added while a tag or person is in view carries it (`scopeAdd`).
- Waiting, Done, Deleted and Brief stay in the menu; the active one shows as a gold chip first in the row, and a tap on it returns to Open.
- Tests: `tools/phone/test.py` (scope block), `tools/phone/scenarios.py` (S2 In the store). Recipe: `docs/recipes/usage-scenarios.md`.

## Sync engine (PF2)

The engine under the one-way Send of PF3. Code: `crates/tinkerbell-core/src/sync.rs` (PC) and `phone/sync.js` (phone), one set of rules, one message format (version 7), one shared fixture `tools/sync-cases.json`. Tests: `crates/tinkerbell-core/tests/sync.rs`, `node tools/sync.test.mjs`.

- **Ids:** every entry, tag, person and folder has a global `uid` (migration 021; a trigger gives new rows one). Every device has a random id and a name (`meta` keys `device_id`, `device_name`). A phone task gets its uid when it is first linked.
- **Linked:** a row in `sync_base` per partner and entry (phone: `syncEngine.partners[id].links`). The PC links on `sync_link` (sent to the phone); a task made on the phone is linked when the first message is made; a task arriving in a message is linked at once. `sync_unlink` ends it.
- **Per partner and entry:** `base` (the fields both sides last agreed on, null before the first answer) and `peer_hash` (what the partner last showed it holds). Per partner: last sent, last received.
- **Message:** `{v, device, name, sent_at, folders, tags, people, entries, summary}`. `entries` are the linked tasks whose hash differs from `peer_hash`. `summary` is every linked uid to its state hash (FNV-1a over the fields joined by U+001F, or `deleted`); this is the sender's ack. The sender changes nothing because it sent.
- **Receive:** lists first (match by uid, else by name, else make), then each entry. Per field, three ways: only one side changed, that side wins; both changed it differently, conflict (ours stays, the partner's value is kept in `sync_conflict`). Tags and people merge per element and never conflict. Deleted on one side, unchanged on the other: the delete travels. Deleted against a change: conflict `deleted`. When the partner's summary hash equals ours, `base` becomes our state. Applying the same message twice changes nothing.
- **Hint:** conflicts plus entries where the sender's copy is older than our change reach 3 (`HINT_AT`): the report says `hint`. The screens show "A transfer back would help", dismissable, with a one-line reason (`hintText`).
- **Private:** private entries stay home on the PC unless the `phone_private` setting is on (as before).
- **Decided:** a "Keep mine" choice travels in the entry state (`decided` fields), so the partner takes that value instead of conflicting again. The choice reaches the other side at the next Send.
- **Repeat:** the field `repeat` is a text rule: `daily`, `weekdays`, `weekly:<0-6>`, `monthly:<1-31>`, or empty. Pause is not synced.

## One-way Send (PF3)

- **Transport:** the v7 message is on the QR frames (`v7` plus one JSON row, `encodeMessage`). Both sides send whatever is new and say what they hold. No receipt, no "did it work?" question; the button on both sides is **Close**.
- **Format by partner:** a Y row (`Y`, 7, device id, name) in the old v6 and L3 payloads announces "I speak v7"; older apps skip it. The PC sends v7 only to a partner it knows speaks it (`sync_last_partner`, set by a received v7 message or a Y row). Otherwise it sends the old format and the old confirm flow stays. The phone does the same with the PC it last heard from.
- **Status line:** "<device>: last sent 09:12, last received yesterday" on the Phone screen and in the phone's Send sheet.
- **Decide:** differences changed on both sides open a Decide window on the PC (Phone screen) and a question per difference on the phone: Keep mine or Take theirs. Nothing is decided without a click.
- **Older imports (owner bug 2026-12-21):** a task imported from the phone in the old format has no `uid` the phone knows. The v7 entry carries `phone_id` (the phone's line id) for phone-made tasks; the PC finds the entry in `phone_import`, gives it the phone's `uid` and links it (`sync_adopt_phone_import`). A task already deleted on the PC counts as a plain change, so the delete reaches the phone. `sync_pending` feeds the Phone screen: what the next Send carries, and how many imports are not linked yet.
- **One-way task (owner rule, 2026-12-21):** on the phone, **Keep my changes on this phone** (task view) sets `link.mine`. The task stays one linked task. PC changes still arrive (a delete too; same field changed on both sides: the PC wins, no question); the phone's own changes are never sent. The message carries `one_way` (uids); the phone's ack reports the last state it got from the PC, so the PC's pending list empties. The PC stores it in `sync_base.one_way`.
- **Removed tasks (owner rule, 2026-12-21):** Remove from phone writes `sync_left`; the message carries `left` and the phone stops linking that task (`noSync`) until Put on phone brings it back.
- **System tags:** ToPhone and FromPhone are system records. The list rows hide them and show the phone mark instead (`sync_states`: both, pending, to_phone).
- **PC list:** a phone mark on rows linked to the phone, an **On phone** filter chip, and **Remove from phone** in the task detail (unlinks, clears its conflicts, drops the ToPhone tag).
- **Phone side:** the engine works on the task views of the phone document (`appDoc`); a task made on the PC lands as a normal laptop entry; Delete on the phone is the soft delete and Undo reverses it.
- **Not done:** attachments (AT2), renames or deletes of tags, people and folders (lists only add). Not run on a real phone or in the exe.
- **API:** `sync_device`, `sync_make`, `sync_send`, `sync_receive`, `sync_link`, `sync_unlink`, `sync_linked`, `sync_stamps`, `sync_conflicts`, `sync_resolve`, `sync_peer`, `sync_note_peer`, `sync_remove_from_phone`. Wrappers in `ui/src/lib/api.ts`.

## Wi-Fi sync (SY1)

Optional, off by default on every device. On the PC: Settings, Wi-Fi sync, Turn on, Show pairing QR. On Pocket: Settings, Wi-Fi sync, enable, Scan pairing QR, confirm the PC name. QR stays available with Wi-Fi off or unreachable. A pairing QR is secret and valid for five minutes; Close invalidates an unused code. A new QR can replace a lost pairing key without affecting other partners.

- **Transport:** `tinkerbell-wifi` owns the random-port IPv4 listener and `_tinkerbell._tcp.local.` announcement; `tinkerbell-app/src/wifi.rs` owns its lifetime and database generation checks. Network interface/discovery failure leaves QR available; pairing includes private addresses and a stable `.local` hostname. Android NSD and iOS Bonjour rediscover a changed address. The listener is closed on off; database switches/protection changes replace its generation before further requests can apply.
- **Pairing and encryption:** core `wifi.rs` and `phone/wifi.js`, common fixture `tools/wifi-cases.json`. A random 32-byte pairing key, per-direction HKDF-SHA256 (`tinkerbell-wifi-v1`, info `from|to`) and XChaCha20-Poly1305. Associated data `tb-wifi-v1|from|to|counter`; a random 24-byte nonce per frame. Counters are safe integers, persisted before transmission/apply, and survive restarts. One authenticated pair request consumes the pending key. Wrong keys, stale counters and wrong recipients are rejected before task changes.
- **Round:** a request and its response each carry an ordinary v7 message, so the existing linked set, field merges, stamps and Decide controls remain the source of truth. No receipt questions. QR formats remain unchanged. The phone syncs on opening and Sync now; while visible, a small authenticated poll observes PC Sync requests, including opening its main window. An offline peer simply retries on next open/Sync. This is foreground sync, not a background phone service.
- **Multiple partners:** keys, counters, linked state and attachment deletion observations are per device. The native listener is currently on desktop; phones are clients. This supports a desktop with several phones without sharing pairing keys. Phone-hosted and desktop-to-desktop listeners/clients are not exposed by this chunk.
- **Attachments:** metadata plus 192 KiB encrypted requests. Content is SHA-256/size checked before publication; retries and duplicates do not create another link. PC incoming chunks are sealed at rest and fed as a stream into the normal attachment store. PC downloads authenticate the intersecting sealed blocks, without decrypting the whole file per range; the phone verifies the final hash. Native phone reads and downloads are also chunked, with a temporary file renamed only after verification. Remove tombstones travel; unchanged remote tombstones do not undo a later local Restore. New attachment IDs are random; old hash-prefix IDs are upgraded before transmission.
- **Settings/storage:** desktop keys/counters in `meta.wifi_config` (protected with the database); phone in `syncEngine.wifi` (local app storage and Preferences). Turning off deletes local keys, stops the PC listener and clears pending PC upload chunks. A phone notifies a reachable PC; an offline other device cannot be forced to erase its old key, which no longer authenticates after local revocation. A restored old backup may need fresh pairing.
- **Native limits:** Windows firewall may ask for private-network access. iPhone asks for local-network access. Guest/company client isolation can block discovery or connection; the UI says to use QR. Browser previews cannot use this native transport. Native device behavior and the Windows firewall must be checked on devices.

Focused checks: `cargo test -p tinkerbell-core --test wifi --test sync`, `cargo test -p tinkerbell-wifi`, `node --test tools/wifi.test.mjs`. These cover interoperability in both directions, authentication, durable replay rejection, key rotation/revocation, loss/retry, duplicate apply, attachment chunk/hash checks, and actual HTTP listener shutdown. UI runs and device checks are separate.

## Sync file (SY2)

Opt-in transport for the PF2 message: one file in a folder the user picks (for example a synced cloud folder). Code: `crates/tinkerbell-core/src/sync_file.rs` (PC), `phone/syncfile.js` (phone). Tests: `crates/tinkerbell-core/tests/sync_file.rs`, `node tools/syncfile.test.mjs`, shared fixture `file` in `tools/sync-cases.json` (the same sealed section opens on both sides).

- **File:** JSON `{"tinkerbell_sync":1,"sections":{"<device id>":{"counter","nonce","data"}}}`, one section per device. A device rewrites only its own section and reads the others. Every run writes the full current message, so there is no receipt and no question.
- **Section:** AES-256-GCM (WebCrypto on the phone, `aes-gcm` on the PC). Key: PBKDF2-HMAC-SHA256 of the user's sync code, 100000 rounds, fixed salt. Associated data `<device>|<counter>`. Body `{name, to: {<partner device>: message v7}}`. A device is met when its section opens; a section with another code is counted as unreadable and left alone.
- **Lost write:** the counter rises with every write and is kept in `meta` (`sync_file_written`) or `syncEngine.file.written`. A file that comes back with a lower counter for us was undone by the cloud app: the run says so and the section is written again. The reader keeps the last counter it applied per device (`sync_file_seen:<device>`) and skips a section it has already taken in.
- **Conflict copies (PC):** files next to it named like `<name> (...conflict...).<ext>` are merged (higher counter per device wins) and removed after a good write. The phone has no folder access: it takes copies only through the file it opens.
- **PC:** Settings, Sync file: path and code (`meta` keys `sync_file_path`, `sync_file_code`), Turn on, Sync now, Turn off. API: `sync_file_get`, `sync_file_set`, `sync_file_run`. Off by default; an empty path turns it off and drops the code.
- **Phone:** Settings, Sync file: code, Sync with file (opens a .json, takes it in, saves it through the share sheet or a download), Start a new sync file. The user saves the result over the old file. No folder permission is kept (needs a native picker plugin).
- **Not done:** attachments (AT2 files stay on the phone), a native Android/iOS picker with persisted permission, background sync and Browse button on the PC. SY1 implements the separate Wi-Fi transport. Not run on a phone, in a browser or in the exe.

## Style and list management (PF5)

Code: `phone/lists.js` (pure, tested by `tools/lists.test.mjs`), wired in `phone/app/settings-lists.js` (Settings) and `phone/index.html`.

- **Style:** `settings.style` is `standalone` or `companion`. Until chosen, a phone that has had lists from a PC counts as companion, any other as standalone. The first start asks once ("How will you use Pocket?"), before the tour; Settings switches it any time. It only decides which controls show; the data never changes.
- **Standalone:** Settings shows Tags and people: per name Rename, Hide or Show, Delete (with a confirm that names the task count), a colour picker for tags, and a folder choice; folders can be added, renamed and deleted (members become unfiled).
- **Companion:** no such controls; the lists still show and a new tag or person can still be typed.
- **Where it lives:** rename and delete change every task, the PC list copy on the phone, names made here and the kept compose names, and mark the tasks changed. Hide, colour and folders are kept per phone in `listInfo` (keyed by lower-case name). A hidden name is not offered when typing; typing it still works.
- **Not synced yet:** renames, deletes, colours, hides and folders stay on the phone (PF2 lists only add). A PC name deleted on the phone returns with the next "Get from PC".

## Phone views (PF6)

Code: `phone/views.js` (pure; `tools/views.test.mjs`), wired in `phone/app/` (`menu.js`, `links.js`, `list.js`); Android shortcuts in `android-app/android/app/src/main` (`res/xml/shortcuts.xml`, manifest filter, strings).

- **Today:** menu entry; the items the list already marks `today` (open, due by the end of today or snoozed until later today). Same set as the first Brief group and the PC's Today.
- **Sort:** menu section, saved in `settings.sort`: Default, Due date, Important first, Name, Newest first. A stable sort before the open-before-done order; the Brief ignores it.
- **End of day:** menu entry with the count. Done, not deleted, not archived tasks closed after their last celebration (`celebrated_at`), grouped by the local day they were closed; private tasks read "Private item". Celebrate sets `celebrated_at` once and shows sparks on the Done rows. Nothing finished: a plain message, no sparks. Reopening and closing again celebrates again.
- **Restore:** a Done or Deleted task shows "Restore to Open" on its task page (before, only the status buttons).
- **Shortcuts (Android):** press and hold the app icon: New task, Brief, Today. They open `tinkerbell-pocket://new|brief|today`; the app reads the link on a cold start (`getLaunchUrl`) and when running (`appUrlOpen`). iPhone has no static shortcuts in this build.
- **Widgets (Android, WG2):** three home-screen widgets. *Quick capture* (one row): a tap opens Pocket with the keyboard up. *Today* (resizable list): tasks due today; the box on a row marks it Done, a tap on the text opens the task, a tap on the title opens Today. *Brief* (small): "Brief: 4 today", a tap opens the deck. Private tasks read "Private item".
  - **How it works:** `phone/widgets.js` (pure; `tools/widgets.test.mjs`) builds a snapshot (today rows, today count, brief count) and `persist()` writes it through the `WidgetBridge` plugin into the widgets' own SharedPreferences, only when it changed. A tick in the widget takes the row out of the snapshot at once and adds `{ key, op: "done", at }` to a queue; the page takes the queue (`takeQueue`) at start and when it comes back to the front, and marks those tasks Done (open tasks only). Row taps open `tinkerbell-pocket://task/own:<id>`.
  - **Code:** `android-app/android/app/src/main/java/app/tinkerbell/pocketspark` (`WidgetStore`, `WidgetBridgePlugin`, `QuickCaptureWidget`, `BriefWidget`, `TodayWidget`, `TodayWidgetService`, `WidgetActionActivity`), layouts `widget_*.xml`, provider files `res/xml/widget_*_info.xml`, manifest entries.
  - **Not built or run on a phone.** The Android build cannot run here. Widget colours are fixed dark, not tied to the app theme. The Quick Settings tile is described below (WG1). iPhone widgets come with the iPhone work.

## Quick Settings tile (WG1)

- **Use:** on Android 7 or later, pull down Quick Settings, open Edit (often a pencil), and add **New task** from TinkerBell Pocket. Tap it to collapse the panel and open capture, with the keyboard ready. The current line and selected tags stay intact. The tile is an action, never an on/off switch. Remove it through the same system Edit control.
- **Locked phone:** Android asks for unlock before Pocket opens. Cancelling unlock does not open the app.
- **Code:** `NewTaskTileService.java`, its permission-protected manifest service, `res/drawable/ic_new_task_tile.xml`; the existing `tinkerbell-pocket://new` link uses `getLaunchUrl` on a cold start and `appUrlOpen` when running. `phone/shortcuts.js` waits for the foreground/frame before focusing and requesting the keyboard. It never writes the draft.
- **Validation:** `python3 tools/test-new-task-tile.py` checks manifest resources and runs the service against Android API doubles for API 24, 33, 34 and 36, locked/unlocked. `node --test tools/shortcuts.test.mjs tools/views.test.mjs tools/widgets.test.mjs` covers focus timing, draft preservation and the shared shortcut/widget routes. These are contract checks, not an Android SDK build.
- **Device review:** add the tile; tap with Pocket closed, running and on a secondary page; check capture/keyboard and a half-typed line; lock the phone and check unlock/cancel; remove and re-add the tile. Native shade/keyboard behavior still needs a phone.

## Phone backup (PF7)

Code: `phone/backup.js` (pure; `tools/backup.test.mjs`), buttons in Settings, Backup.

- **Save backup file:** one JSON file `tinkerbell-pocket-YYYY-MM-DD.json` with the whole saved document (tasks, settings, lists, PC copy). Shared through the system share sheet on Android, downloaded on the web. It holds private tasks as plain text.
- **Restore from file:** pick a file; it is checked first (format, version, readable tasks, older schemas migrated). The app shows task count and date, asks, keeps one copy of the replaced data under `pocketspark.v1.pre-restore`, then replaces everything.
- Not done: the PC's database backup cannot be read by the phone; the PC format here means the same task model, not the `.db` file. Encrypted backups and automatic phone backups are not part of this chunk.

## Phone notifications (PF8)

Code: `phone/reminders.js` (pure plan; `tools/reminders.test.mjs`), scheduling in `phone/app/notifications.js` (`applyReminders`), plugin `@capacitor/local-notifications` (`android-app/package.json`; the build workflows run `npm ci` and `cap sync`).

- **Plan:** after every save (debounced 1.5 s) and at start the app cancels its pending notifications and schedules the plan again. 30 days ahead, at most 60, sorted by time (iOS keeps 64).
- **Rings:** a snooze time ("Back on your list"); a due date with a time ("Due now"); a due date without a time, once at the Due today time (default 09:00); the optional daily brief ("Brief: N today", the count only for today, else "Brief: your tasks for today"). The brief is off until a time is set.
- **Workdays only (default off):** skips Due today and the brief on Saturday and Sunday. A time set by the user always rings.
- **Not raised:** done, deleted, archived tasks, a snooze set to "never", past times. Private tasks show "Private item".
- **Permission:** asked the first time the plan is not empty (Android 13 and later, iPhone). If refused, nothing rings and the app does not ask again; the phone's own settings can allow it.
- **Tap:** opens the task, or the Brief. Alarms are inexact (allowed while idle): a few minutes late is accepted; no exact-alarm permission.
- Not done: an Android reboot keeps the plugin's own restore; repeating tasks ring only for their next copy (the one in the list).

## Phone attachments (AT2)

Code: `phone/attach.js` (pure; `tools/attach.test.mjs`), UI in `phone/app/attachments.js` (`renderAttachments`, `addFiles`, `sweepAttachments`), section Attachments on the task page.

- **Add:** Add file (picker, several at once) or Take photo (camera). The file is copied into the app's data folder at `attachments/<sha256>` (the same file once, even on two tasks). The task keeps a record: uid, name, type, size, sha256, added, file, `local`. Above 25 MB the app asks first. Needs the Android or iPhone app (Filesystem plugin); the web page says so.
- **Open:** tap the name: the system share sheet with the file (open in another app, or share). A real "open with" plugin is not part of this chunk.
- **Preview:** pictures up to 8 MB show a small preview, made on first view and kept for the session; private tasks blur it. Lists show nothing about files.
- **Remove:** takes the record off the task, with Undo. The stored file stays until no task refers to it for 14 days (checked 5 s after start; `state.attachGrace`).
- **Not synced:** QR never carries the files and the PC gets no record. A record that came from the PC reads "On the PC, not synced". The PF7 backup file holds the records, not the files.
- **Not done:** the share target is AT2b below. Nothing in this section is built or run on a phone yet.

## Share to Pocket (AT2b)

Code: `phone/share.js` (pure; `tools/share.test.mjs`), `takeShare` in `phone/app/share-intake.js`; Android only: `AndroidManifest.xml`, `ShareIntake.java`, `ShareTargetPlugin.java`, `MainActivity.java` (all in `android-app/android/app/src/main`).

- **Manifest:** two intent filters on `MainActivity`, `SEND` and `SEND_MULTIPLE`, mime `*/*`. The activity is `singleTask`, so a share to a running app arrives in `onNewIntent`; a cold start goes through the same call (BridgeActivity calls it once with the launch intent).
- **Native copy:** `ShareIntake` copies each `content://` stream into the app cache folder `share/` on a background thread (max 200 MB each; bigger ones are skipped). `file://` streams and this app's own FileProvider are refused. Old copies (24 h) are removed at the next share. The intent action is reset, and a restored activity ignores its old intent, so a share is taken once.
- **Plugin:** `ShareTarget.takeShared()` (registered in `MainActivity.onCreate` before `super.onCreate`) waits for copies in progress and returns `{ items: [{ name, type, path, size }], text, subject }`, then forgets them. No listener: the page asks at start and whenever the page becomes visible or focused again.
- **Page:** nothing open: a new phone task. The title is the subject, else the first line of the text (120 characters), else the file name or "N shared files"; a long text or the link under a subject goes to the notes. A task open in the task view: the app asks "Add to open task" or "New task" (the text goes below the notes once, files become attachments). Files are read from the cache (`Filesystem`, directory CACHE), go through the normal attach path (hash, `attachments/<sha256>`, 25 MB question), then the cache copy is deleted.
- **Not done:** iPhone (needs a Share Extension target in Xcode, its own chunk). Not built or run on a phone. The Java compiles only against stubs of the Android and Capacitor classes (signatures copied from `@capacitor/android` 8).



## iPhone integration (PL3)

The native shell syncs every installed Capacitor plugin through SPM, including Local Notifications. Reminders use the shared 60-pending-notification plan (below iOS's 64 limit), rebuilt on save, start and foreground. Reopen Pocket periodically to refresh the 30-day horizon. Permissions remain user-controlled in iPhone Settings; Focus can suppress delivery. Notification taps open their task or Brief.

The URL scheme `tinkerbell-pocket` opens the shared capture/Brief/Today routes and task links. App-icon shortcuts use a small native bridge: cold launches retain the selected route until the page is ready, warm launches deliver an event. Capture preserves the existing draft.

WidgetKit embeds Quick capture, Today and Brief as `PocketWidgets.appex`, iOS 15+. On iOS 17+, the Today Done button uses an App Intent; earlier iOS versions offer task links. `Shared/WidgetStore.swift` stores one atomic JSON document under the App Group root, with an exclusive file lock around reads and writes across processes. The snapshot contains at most twelve task titles (private titles redacted by `widgetSnapshot`), counts and a time. Widgets show a refresh prompt after the snapshot's day ends. Their count is a snapshot, not a background task selection.

Done appends a UUID action and removes its row from the snapshot. Reads do not consume the queue. The page applies Done idempotently and acknowledges UUIDs only after localStorage and Preferences saves succeed; new concurrent actions survive acknowledgements of older actions. A stale snapshot save filters out pending task rows. Missing group access leaves widgets asking to open Pocket; it never blocks task saves. Both targets use the `POCKET_APP_GROUP` setting in entitlements and Info.plist. A signer must preserve matching profiles and the extension. Apple lists App Groups for free accounts as of 2026-12-16: https://developer.apple.com/help/account/reference/supported-capabilities-ios/.

`tools/ios-contract.py` checks plugins, permissions, privacy declarations, shortcut routes, target embedding and entitlements. The iOS workflow compiles/runs `tools/ios-widget-store-test.swift` against the real store before building the unsigned app, then verifies that its payload contains the extension. Real iPhone signing, widget display/ticks, notification taps, haptics, camera capture, share chooser and local-network permission need a device check. Incoming iPhone Share-to-Pocket still needs a separate share extension; AT2b is Android-only.
