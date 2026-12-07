# Review issues (2026-11-24)

Deep review of all three apps (TinkerBell, Spark, TinkerBell Pocket) on `main` at `af38eb2`. The owner accepted every point and the defaults below.
**How to use:** one session takes one group (RV…) or one refactor (RF…), in the order of the tracker rows. Do every item of the group, then tick it here and set the tracker row. When a group is done and reviewed, delete it from this file (git keeps it). Item numbers are the review numbers: #1–#45 first review, #46–#59 second-pass review (see Decisions).
File and line references are from `af38eb2` (#1–#45) and `ab068a5` (#46–#59); grep if they moved.

## Decisions taken (2026-11-24)

- Drop is removed (decision of 2026-11-21 confirmed): no Dropped status in the UI anywhere. Existing dropped entries move to Deleted (restorable). See RV7.
- Tag and person suggestions in the entry panel become a dropdown under the field (an allowed "new pane" pattern), not a row that pushes content. See RV3.
- Spark messages never add a row or resize Spark: short messages fade over the field row; standing problems show as a fixed warning chip. See RV5.
- New (#44, #45): typing a system word (`#important`, `#private`, `#review`/`#inbox`, `#due:…`, `#every:…`) anywhere switches the system tag on; it never creates a personal tag of that name. See RV3 (UI) and RV7 (core guard, cleanup).
- Second-pass review (ChatGPT, checked against the code, 2026-11-24): the review was UI-heavy; data safety comes first. Accepted #46–#59: new groups RV2b (stale writes, Undo, reveal) and RV10 (data safety), additions to RV8 and RV6. Skipped: clock/fingerprint rework for phone conflicts (the laptop only compares its own clock), a separate lifecycle-test group (instead: every race fix ships a delayed-answer test), runtime validation at the API boundary (UI and core ship in one exe), a shared capture pipeline for phone imports (#53 covers the real gap).
- New (#43): adding an entry in TinkerBell ("+ New entry") gives access to all tags and people by clicking, not only by typing `#tag` / `+name`. See RV3.

## Order and dependencies

| # | Group | Needs first | Watch |
|---|---|---|---|
| 1 | RV1 Motion foundation | – | Every later motion uses its tokens. |
| 2 | RV2 Entry panel correctness | RV1 | – |
| 3 | RV3 Tag picking (panel dropdown, New entry chips) | RV2 | Shares `ChipPick.svelte` with RV2. |
| 4 | RV2b Stale writes, Undo, reveal | RV3 | – |
| 5 | RV8 Core calls and speed | – | Moved up: transactions and the async model are data safety. |
| 6 | RV10 Data safety and recovery | – | #49 (database ID) first; #50 and #54 use it. |
| 7 | RF1 Split Main.svelte | RV2, RV3 | Pure refactor, no behaviour change. |
| 8 | RV4 List view motion | RF1 | Open branch `claude/brief-smart-list` (N45) touches the brief groups: bring it in first. |
| 9 | RV5 Spark | RV1 | – |
| 10 | RV6 Dialogs, settings, small PC pieces | RV1 | – |
| 11 | RV7 Data model cleanup (Drop, seeds, fixtures) | – | Migration: take the next free number after checking open branches. |
| 12 | RV9 Pocket | – | – |
| 13 | RF2 Split Bar.svelte | RV5 | Pure refactor. |

---

## RV1 Motion foundation

Goal: one place for timings, one reduced-motion switch, so every later fix reuses them. Small group, do first.

- [x] **#19 One reduced-motion switch on the PC.** Add a global rule in `ui/themes/dark.css` like Pocket's (`phone/style.css:194`): under `prefers-reduced-motion`, all transitions and animations 1 ms. Keep `--fade: 0ms`. Remove the per-selector duplicates that the global rule covers. Check the hard-coded ones it now catches: row buttons 320/400 ms (`dark.css:812–813`), row tick boxes 110 ms (`:873`), help-mode glow (`:517`, stop it, keep the outline), `materialize` (`:849`).
- [x] **#20 Timings into the theme.** New tokens in both themes (no other new names): `--motion-row` (row Done/Delete effects), `--motion-pop` (pops, confetti), `--motion-glide` (row buttons, 400 ms), `--motion-fly` (phone transfer). Read them in `ui/src/lib/rowfx.ts`, `phonefx.ts` and `Phone.svelte` (its stage uses a fixed `200`, use `ms()`) through one helper in `lib/motion.ts` (`token(name, fallback)`, 0 under reduced motion; same idea as `phone/motion.js:2`).
- [x] **#21 Styling out of logic.** The pin needle's inline `transform`/`transition` (`WindowButtons.svelte:63`) becomes a class (`.pin.off svg { transform: rotate(45deg) }`) in the themes.

Test: `npm test`/`tools/js-test.sh`; switch Windows "Animation effects" off: nothing moves, nothing breaks. Done when: no duration number left in `ui/src/**` except through `motion.ts`.

## RV2 Entry panel correctness

Goal: the panel always shows the selected row, starts clean for each entry, and every change it makes can be undone. Today's hard rule (ui-ux.md "Hard rule: the entry panel always shows the selected row").

- [x] **#33 Stale answers.** `Detail.svelte` `load()` (59–81) gets a sequence guard like `Main.svelte:139` (drop an answer whose id is no longer current). Same for `run()` and the holiday hint (already guarded).
- [x] **#32 State bleeds between entries.** On id change reset: `showCal`, `calNote`, `tagText`, `suggest`, `personText`, `personSuggest`, `error`. Keep `showMore` (intended). Do it in the id `$effect` next to `load()`.
- [x] **#24 Undo gaps.** Hand off, Take back, Repeat and Restore use `runUndo` (Detail 138, 407, 187, 316). Extend `snap()` with `handed_to`, `follow_up_at` and the schedule (rule + paused); the undo puts them back (`takeBack`/`handOff`, `setRecurrence`). Restore's undo deletes again.
- [x] **#23 One delete path.** Panel Delete (`Detail.svelte:250`) and the Delete key (`Main.svelte:1085`) call the same function as the row button (`rowAct(r, "delete")`), so the "swallowed by the bin" plays everywhere. Same for the panel's Done status chip: it plays the row's Done effect when the row is in the list. Pass a `ondelete`/`ondone` callback into Detail instead of calling the api there.
- [x] **#27 Links.** Panel links call `openUrl` like About (`Detail.svelte:362`, `api.ts:529`). The link finder matches only what `open_url` accepts (https, its character set); an http link shows as text with a small "only https links open" note.
- [x] **#7 (part) Panel content that appears.** Holiday hint, private note, link list, calendar form and its note, More/Less, the error line: fade and fold in and out (`slide` + `fade` with `ms()`), never a hard cut. The error line gets a close ✕ and goes away on the next entry.

Test: arrow-key through 20 rows fast, the panel matches the selected row; open the calendar form, click another row, the form is closed; hand off then Ctrl+Z restores status and name. Add a vitest or node test where the logic is pure (snap/undo diff). Done when: ui-ux.md "Entry panel" section mentions the delete/done path and the undo list.

## RV2b Stale writes, Undo, reveal

Goal: a change always lands on the entry it was made for, Undo puts back exactly what was there, and private text never comes back after it was hidden. Follow-up to RV2, which guarded reads only.

- [x] **#46 Stale writes.** Handlers that `await` before writing read `id` after the await, so a fast row switch writes to the newly selected entry. Affected in `Detail.svelte`: `snooze` (209, awaits `now()`), `setRepeat` (216–217), add tag (235–247), add person (257–274), the calendar form (224–229). Fix: capture `const eid = id` and every input (`tagText`, `personText`, choice, spec) as the first line, before any await; write only to `eid`. `runUndo` passes its captured id into the change: `runUndo(label, (eid) => api.…(eid, …))`, never a closure over `id`. After the write, `load()` only if `id === eid`. Industry name: stale closure (a lost-update race).
- [x] **#47 Undo restores the old state, in one call.** Today Undo rebuilds Repeat from today's date (`Detail.svelte:196`) instead of the old next date, and replays several api calls, so a failure halfway leaves a half-restored entry. Core: `restore_entry(id, EntrySnapshot)` puts back status, flags, dates (due, snooze, follow-up), hand-off, schedule (kind, weekday, month day, `next_date`, paused; none = remove), tags, people and deleted, in one transaction. `snap()` stores the full schedule (`Schedule`, `recurrence.rs:125`); the `case` loop in `runUndo` (183–200) becomes that one call. Text and description stay outside Undo (the fields have their own Ctrl+Z while typing): say so in ui-ux.md "Entry panel". Industry name: memento (snapshot and restore).
- [x] **#48 Reveal race.** `reveals.show`/`refresh` (`lib/reveal.svelte.ts:21–33`) store the answer even if `hide` ran while it was on the way (focus lost, 30 s timer), so private text shows again. Fix: a generation number per id; `hide`/`hideAll` bump it; `show` and `refresh` drop an answer whose generation changed. `refresh` also drops it when the id is no longer shown.

Test: vitest/node with a fake api whose answers resolve late: switch the id during `snooze`, add tag and add person, the write hits the old id; hide during a pending reveal, nothing shows. Core test: set Repeat, change it, `restore_entry` gives back the old `next_date`. Done when: ui-ux.md "Entry panel" lists what Undo covers and what it does not.

## RV3 Tag picking: panel dropdown and New entry

Goal: picking tags and people works the same in Spark, the entry panel and the New entry row: chips to click, "+N" for all, typing as a shortcut. Uses one component.

- [x] **#7 (part) Suggestions as a dropdown.** The tag and person suggestions in the panel (`Detail.svelte:373–389`) open as a dropdown under the "Add tag…/Add person…" field (absolute, fades, keyboard: Up/Down, Enter, Tab, Esc), never a row that pushes the content. Build it as `lib/Suggest.svelte` (or a mode of ChipPick) so RV3's New entry uses the same.
- [x] **#43 New entry with all tags and people.** The "+ New entry" row (`Main.svelte:1239–1252`) gets a chip strip under the input, Spark-style: tags then people, the most common in fixed slots, selected ones always shown, "+N" opens the full list (ChipPick's popover), a click switches one on or off. Start selection = the current filters (as today). Typed `#tag` and `+name` still work and light their chip. Give `ChipPick.svelte` a draft mode: no `entryId`, `attached` held by the caller, `onattach`/`ondetach` only change the draft; the pool key becomes a prop (`poolKey`) instead of `entryId`. Also Private, Important and the due date chips (same set as the panel's quick row). The strip has a fixed height; the row slides open and closed as today.
- [x] **#44 System words switch system tags (UI).** Wherever a tag can be typed, a system word sets the system tag instead of making a personal one. Use `smartOf` (`ui/src/lib/spark.ts:9`) everywhere:
  - Entry panel "Add tag…" (`Detail.svelte:211` `tagEnter`, today `findOrCreateTag` makes a tag "important"): `important`/`private`/`review`/`inbox` flip that flag (with Undo), `due:fri` sets the due date, `every:mon` sets Repeat. With or without the `#`. The dropdown lists the matching system tag first, styled as a smart chip.
  - New entry row (#43): parse the line like Spark (tokens, smart words, `+name`), today it sends the raw text (`Main.svelte:644`).
  - Sidebar "+ Tag" and tag rename (`AddPopover`, `FolderRow`/`Folders`): a system word is refused in the name field with a short line: "important is a system tag. Use the Important chip." (needs RV7's core guard for the error code; until then check in the UI).
- [x] Help text for New entry and the panel's tag row in `Help.svelte`; ui-ux.md gets the rule (owner rule, 2026-11-24, see the Folders/Entry panel bullet "Tags and People rows work like Spark").

Test: New entry with no filters, pick two tags and a person by clicking, Enter: the entry has them; the strip keeps them for the next entry until clicked off or the row closes. Done when: no part of the panel moves while suggestions show.

## RF1 Split Main.svelte (refactor, solo)

Goal: smaller files, cheaper agent sessions, no behaviour change. `Main.svelte` is 1352 lines.

- [x] **#40 (Main)** Move out, keeping names and behaviour:
  - `lib/undo.svelte.ts`: undo toast state, stack (50), `offerUndo`, Ctrl+Z.
  - `lib/listState.svelte.ts`: list, sort, query, filters (tag, person, folders), `context()`, `load()` with its sequence guard, pinned/forced/marked rows.
  - `lib/massActions.ts`: dropStatus/Delete/Restore/Tag/Person and their apply functions.
  - `EntryList.svelte`: filter row, rows, empty state, new-entry row.
  - `Splitter.svelte` and `PanelPointer.svelte`.
  - Screens become one value: `let screen = $state<"tasks" | "settings" | "phone" | "help" | "about">("tasks")` instead of four booleans (`Main.svelte:102–105, 320`).
- [x] Update `docs/architecture.md` §3 with the UI file map.

Test: full manual pass over the ui-ux.md list sections plus `npm test`; suggest `make check` to the owner (yes/no, no default). Done when: Main.svelte under 400 lines, no visible change.

## RV4 List view motion

Goal: every swap in the list view is smooth, nothing jumps. ui-ux.md "Transitions are always smooth" and "Layout stays put".

- [x] **#1 Screen switch.** Tasks, Settings, Phone, Help, About crossfade: the old screen fades out while the new fades in, stacked in one grid cell so nothing jumps (`Main.svelte:1154–1304`; today only some fade in, `dark.css:224`). With RF1's `screen` value use one `{#key screen}` with `fade`.
- [x] **#2 Panel ↔ Today.** Closing an entry fades Today in; opening one fades Today out while the panel slides in (`Main.svelte:1313–1317`). Both sit in the same reserved column.
- [x] **#3 Brief group headers.** When a group empties, its header fades and folds, and groups below glide (`Main.svelte:1263–1265`). Use `|global` on the row fade or give the group block its own `slide`, and `animate:flip` on groups. Bring in `claude/brief-smart-list` first.
- [x] **#4 Filter chips.** Chips and Clear fade in and out; the row keeps its fixed height (`Main.svelte:1209–1234`).
- [x] **#5 Alert banner.** Becomes an overlay toast-style bar that does not push the list; it fades; it has a ✕; mass-action errors go to the notice toast instead (`Main.svelte:1164`, writes at 430, 462, 494, 516, 578, 588, 622, 658). Startup notes (`api.status().note`) keep the bar until closed.
- [x] **#6 Today pane.** Reloads when the list changes (Main passes a `version` that `refresh()` bumps) and on focus; rows use the list's `in:fade`/`out:rowOut`/`animate:flip` (`Today.svelte:23, 39`).
- [x] **#29 Today dates.** Due sections use the list's plain words (`dueLabel`, e.g. "tomorrow", "overdue"); "Sitting untouched" shows "untouched 9 days". Same column width as the list.
- [x] **#12 Toasts.** The notice glides up and down when Undo shows or goes (transition on `bottom`); a new Undo crossfades its label (`Main.svelte:1343–1352`).

Test: run through each list with the owner's eyes, reduced motion on and off. Done when: no `{#if}` in the list view swaps visible content without a transition, except the empty state's instant exit (by design).

## RV5 Spark

Goal: Spark never changes size or shoves chips on its own; every swap fades. ui-ux.md "Spark".

- [x] **#14 Messages.** Short messages (drop result, save errors, `flash()`) fade over the right end of the field row for 4 s and never add a row (`Bar.svelte:464–475`, `.hint:empty` in `dark.css:90`). Standing problems (hotkey not registered, startup note, `Bar.svelte:404–410`) show as a fixed-slot warning chip in the flags group; a click opens TinkerBell Settings (add a `settings` target to the goto channel, `Main.svelte:702`). Remove the hint grid row.
- [x] **#15 Repeat chip.** Typing `#every:…` lights the "▾" chip (dashed, like a typed due date) and lists "Repeat: every Monday" inside its popup, instead of inserting a chip that shoves the tags (`Bar.svelte:882`).
- [x] **#13 Suggestions.** The suggestion row crossfades with the chip row (both stacked in the same slot) instead of a hard swap (`Bar.svelte:944–977`).
- [x] **#16 Chips out.** Chips that fold or leave fade out (`out:fade` with flip), "+N", the people separator and "N due" fade in and out in fixed slots (`Bar.svelte:962–981`).
- [x] **#17 List popup.** The +N/▾ list window fades its box in and out like the brief card (`Popup.svelte:103`, `.list-box`); hide the window only after the fade.
- [x] **#41 User resize detection.** Replace the 600 ms timer guess (`Bar.svelte:768–779`) with a flag the shell sets: `set_spark_height` marks the next resize event as automatic (in `main.rs`, emit `spark-auto-resize` done) so a real drag is never lost.

Test: drop a file on Spark, type `#every:monday`, type `#ta`, fold the window narrow: Spark's height never changes, no chip moves sideways except by the flip. Windows-only parts (tray, hotkey) ask the owner. Done when: ui-ux.md Spark section lists the message and Repeat behaviour.

## RV6 Dialogs, settings and small PC pieces

Goal: every dialog and small control follows the same look and the same fade.

- [x] **#8 Dialogs.** End of day, Decide (open), the help-note pop-in and the window note fade in and out like Confirm (`EndOfDay.svelte:89`, `Decide.svelte:126`, `HelpNote.svelte`, `WindowButtons.svelte:87`). One shared `Modal.svelte` (backdrop + frame + fade + Esc + focus) used by Confirm, End of day, Decide, Scan and Send modals. Focus moves into the modal on open and back to the element that opened it on close; with two modals open, Esc and the backdrop act on the top one only. Industry name: focus trap and focus restoration.
- [x] **#9 Protection.** Forms fold and fade open and closed; the "passwords don't match" line has a reserved line like FirstLock (`Protection.svelte:98, 121`); messages fade.
- [x] **#10 One eye.** The title-bar eye uses `EyeButton.svelte` (strike line fades), not two swapped SVGs (`WindowButtons.svelte:54`).
- [x] **#11 Phone stage.** Send, Scan and Received crossfade inside the stage (`Phone.svelte:146–169`).
- [x] **#26 Settings bug.** Remove the `phone_private` reset link from the Theme row (`Settings.svelte:177`). On/off settings read "Reset to on/off".
- [x] **#28 Lock icon.** Replace the 🔒/🔓 emoji in rows (`Main.svelte:1289`) with line icons in the theme style (lock / open lock SVG, `--muted`).
- [x] **#30 Maximize.** The button shows the "restore" icon while maximized (listen to the window's resize/maximized state).
- [x] **#22 Settings into the database.** Sidebar section open/closed (`Section.svelte:14`), last phone transfer and the test-task position (`Phone.svelte:28, 78, 106`) move to `settings` (new keys in `prefs.rs`; the key lists at `prefs.rs:12`). The theme cache in localStorage stays (it only avoids a flash; the database stays the source).
- [x] **#59 Spark keeps the draft on a failed save.** When a save fails, the text, tags, people, flags, due date and repeat all stay as typed; only the error shows. While a save is on its way, Enter and the save action do nothing (no double entry). Check `Bar.svelte`'s save path first; tick whatever already works.
- [x] **#25 Help.** Help texts for the Spark pin needle and the splitter (own help ids); fix `data-help="protection"` (add the topic or point to `database`); the splitter's `data-help` points to its own topic.

Test: open and close each dialog with reduced motion on and off; restart: section states come back. Done when: no `localStorage` use in `ui/src` except `theme.ts`.

## RV7 Data model cleanup

Goal: the data model matches the decisions; upgrades stay safe.

- [x] **Drop removed (decision 2026-11-24).** New migration (next free number): entries with status `dropped` get `deleted_at` (their `closed_at`, else now) and status `done`; `closed_at` stays. PC UI: remove the Dropped chip (`Detail.svelte:341`) and the "Drop N" confirm text (`Main.svelte:411–414`). Core: `Status::Dropped` stays parseable for old phone payloads and maps to delete (compatibility rule, architecture §6b); nothing produces it any more. Pocket: user-visible "drop" words go ("Undo drop" → "Undo", "Clear dropped" → "Clear confirmed"); internal keys keep their names. Update requirements.md (Status line, §"Done and Dropped"), ui-ux.md (Mass actions), phone-capture.md.
- [x] **#31 ToPhone seed.** Seed the ToPhone tag in the same migration (like FromPhone in 016); remove `findOrCreateTag("ToPhone")` from `Main.svelte:265`.
- [x] **#42 Fixtures.** If a build with schema 18 went to testers (check the 0.2.16/0.2.17 release commits), add `tests/fixtures/v18.db`; add one for the new schema at its release (recipe in `build-release.md` if missing).

- [x] **#45 System words are reserved (core).** One list of system words in the core (`important`, `private`, `review`, `inbox`; prefixes `due:`, `every:`), compared case-insensitively. `create_tag`, `rename_tag` and `find_or_create_tag` (`tag.rs:58, 85, 275`) and text/CSV import (`import.rs`) refuse them with a typed error (`DbError::ReservedName`); import maps them to the flag instead. The same migration as Drop: existing personal tags with a system name are folded in: entries carrying them get the flag (`review`/`inbox` → Review, `important`, `private`), then the tag is deleted. Pocket: its two copies of the list (`phone/compose.js:5`, `phone/app.js:276`) become one export and gain `review` (Spark already reads `#review`, the phone makes a topic tag of it). The word list goes into RV8's shared test cases (#39) so PC and phone stay the same.
Test: `cargo test -p tinkerbell-core` (migration test with a dropped entry, fixture upgrade); a phone payload with a dropped mark still imports. Done when: `grep -rn -i dropped ui/src` finds nothing user-visible.

## RV8 Core calls and speed

Goal: fewer round trips, nothing blocks the windows, batches are all-or-nothing, PC and phone rules provably the same.

- [x] **#36 One counts call.** Core `list_counts(filters…) -> {all, inbox, open, waiting, done, deleted}` with COUNT queries; `loadCounts` uses it with a sequence guard (`Main.svelte:238–242`). Bundle `tag_counts` + `folder_nodes` (tags) and the people pair into one call each, or one `sidebar(list)` call. Goal: one action → at most 4 calls.
- [x] **#37 Off the UI thread.** `api`, `export_csv`, `add_to_calendar`, `protect_database`, `change_protection`, `unprotect_database` become `#[tauri::command(async)]` (`main.rs:116, 128, 142, 619…`). Check the `Mutex` guard is not held across an await.
- [x] **#34 Batches in one transaction.** Core `set_status_many`, `delete_many`, `restore_many`, `attach_tag_many`/`detach_tag_many`, `attach_person_many`, each one transaction, returning what changed (for Undo). Mass actions use them (`Main.svelte:427, 459, 491, 584, 620`); a failure changes nothing.
- [x] **#56 Recurring copy in one transaction.** `run_recurrences` (`recurrence.rs:231–305`) makes the copy, then advances `next_date` in a second step; a crash in between makes a duplicate. Make both one transaction: an inner `create_entry_in(&Transaction, …)` that the public `create_entry` and the recurrence run share. Remove the "crash could repeat a copy" note.
- [x] **#57 Execution model for #37.** An async command that holds the `Mutex<Db>` still blocks a runtime thread. Run each command's database work inside `tauri::async_runtime::spawn_blocking`, taking the lock inside the closure. Switching, protecting, changing protection and unprotecting hold the lock for their whole run (nothing else gets in between). `AppState` gets a database generation number, bumped on switch and protection changes; a command captures it when it starts and fails with "The database changed. Try again." if it differs once it has the lock, so a delayed call never runs against another database.
- [x] **#58 Benchmark with 10,000 entries.** A core test (ignored by default, `cargo test -- --ignored bench`) seeds 10,000 entries with tags, people, schedules, done and deleted ones, and times list, counts, sidebar and brief. Run it before and after #36. Default target: one refresh (all its calls) under 100 ms. Industry name: load test.
- [x] **#39 Shared test cases.** One JSON file (`tools/rules-cases.json`) with cases for Today/brief membership, due label and `shownWhen`; run by `cargo test` (review.rs `in_today`, browse grouping) and the node tests (`phone/snooze.js`). Industry name: golden test vectors.

Test: `cargo test`, `tools/js-test.sh`; time a refresh before and after in the dev server. Done when: architecture.md §4 notes async commands, the execution model (#57) and the batch calls.

## RV9 Pocket

Goal: Android habits work; nothing in the footer jumps.

- [x] **#35 Back button.** Add `@capacitor/app`; Back closes the top layer first (popover, sheet, scan, focus card, settings, about, help, drawer, tour), and only on the plain list leaves the app. Support Android's predictive back (`android:enableOnBackInvokedCallback`).
- [x] **#18 Editing caption.** The footer "editing" row (`.mode`, `style.css:59`, `app.js:470`) fades and slides in a reserved slot instead of `display:none` pushing the footer.

Test: `make phone-test` for the caption; Back needs a phone (ask the owner, or an emulator if available). Done when: help mentions Back where it lists gestures.

## RV10 Data safety and recovery

Goal: every database has its own backups, an encrypted backup can really be restored, a failed step never leaves the app writing into thin air, and phone transfers only touch the database they came from.

- [x] **#49 Database ID.** Each database gets a random ID (UUID v4) in `settings` (key `db_id`), written on first open when missing. No migration (key-value table). A read-only database (newer schema) gets none and skips #50/#54 features. Core `Db::database_id()`. A copied file shares the ID: it is the same database. Industry name: database instance ID.
- [x] **#50 Backups per database.** Today all databases share `data/backups/` and one file name per day (`safety.rs:40`), so a second database opened the same day gets no backup. New folder `data/backups/<db_id>/`; `daily_backup`, `prune` and `latest_backup` work per folder; `backup_today` (`main.rs:725`) and `crypt::remove_plain_backups` (`main.rs:720`) pass the current database's folder. Old flat files in `data/backups/` stay as they are. Test: two databases opened on one day both get a backup.
- [x] **#51 Encrypted backups carry their keys.** An encrypted backup is useless without `tinkerbell.keys` (`crypt.rs:96`) as it was that day; turning protection off and on makes a new data key. When the database is encrypted, copy the keys file next to the backup as `tinkerbell-DATE.keys`; prune them together. New recipe `docs/recipes/restore-backup.md` (index line in `docs/README.md`): which two files, where they go, password or recovery key. Test: a backup opens with its keys file and the password, and with the recovery key, also after protection off → on.
- [x] **#52 A failed protection step never leaves a stand-in database.** `protect_database` and `unprotect_database` (`main.rs:639–648`, 698) swap in an in-memory database; if reopening fails, the `?` returns early and the app keeps writing into memory, lost on exit. Fix: on a failed reopen, try the file plain and with the old key; if nothing opens, the stand-in is read-only (writes fail with "The database could not be reopened. Restart TinkerBell; your data is in <file>."), and the status note shows the same line as a standing banner. Core test for the read-only stand-in; the app part needs a forced failure (test hook).
- [x] **#53 Phone import in one transaction.** `phoneimport.ts:78–88` creates the entry, then sets repeat, status and note in separate calls; a failure in between leaves a half entry that duplicate detection then counts as imported. Core `import_phone_line(line) -> id`: create, schedule, status and closed time, note and the `phone_import` mapping in one transaction. `phoneimport.ts` calls only that. Test: a line with a bad repeat imports nothing and no mapping; a retry then imports it.
- [x] **#54 Transfers carry the database ID.** Laptop task IDs are plain numbers, so a phone payload from database A could act on database B. Send to phone adds a row `B TAB db_id`; the phone keeps it with its laptop tasks and sends it back. On scan, `D` (ticked off) and `K` (versions) rows apply only when the ID matches; on a mismatch the phone's new lines still import, the laptop-task rows are skipped, and the result says "These phone tasks came from another database." No `B` row (older phone): as today. Check whether the decoders skip unknown row kinds; if not, bump the heads (`L4`, `v7`). Update phone-capture.md "Transfer format".
- [x] **#55 Stale confirmations (check first).** Check two paths: the PC confirmation after Send to phone (does it act by id on entries edited after the QR was made?) and Decide (does "Keep phone" apply without re-reading the PC version that may have changed while the dialog was open?). Where it is stale: carry the `modified_at` seen at QR time or dialog open, and skip or re-ask when it differs. Industry name: optimistic concurrency control. Tick if both are already safe.

Test: `cargo test -p tinkerbell-core`, `tools/js-test.sh`, `make phone-test` for #54. Done when: architecture.md (safety and phone sections) and phone-capture.md describe the database ID, per-database backups and the keys copy.

## RF2 Split Bar.svelte (refactor, solo)

- [x] **#40 (Spark)** `Bar.svelte` (986 lines) into: `lib/sparkDraft.svelte.ts` (sticky tags, people, flags, typed tokens), `lib/sparkSize.svelte.ts` (fit, fold, user size), `SparkChips.svelte`, `SparkLine.svelte` (input, mirror, ghost, hint). No behaviour change. Test as RF1. Done when: Bar.svelte under 300 lines. Watch: `NewEntry.svelte` `save()` (RV3) reads the line the same way as Bar's `save()`; move the shared part into one helper so they cannot drift. Both save paths use `readCaptureLine` and `resolveCaptureTokens` in `lib/spark.ts`.

## LB LLM batch (LB1 to LB5 done)

Plan and rules (owner, 2026-11-27): Copy prompt, paste the answer without reading, many entries at once. Not in Spark. Nothing from the app is ever copied out (no tags, people, entries, dates): "we defend against data leaks". Failed lines get a button and a Copy fix prompt. On the phone it stays hidden away: the main screen stays extremely clean.

- [x] **LB3 Pocket** (implemented, awaiting review). Settings, then LLM batch: Copy prompt, paste, chips (tags, people, Private, Important, due; the PC puts every imported open phone line in its Inbox), one confirmation with the count, Undo for the batch, problems list with Copy fix prompt (stays after Add). Details become the line note. The phone reads a paste like the PC (bad `#due:`/`#every:` words are problems). The owner tests on the phone.
- [x] **LB4 Review** (implemented, awaiting review). The owner's decisions (2026-11-27): last batch only for Undo, keep the failed lines, match tags loosely. Built: "Undo last batch" on both batch screens (time and count, asks first); failed lines kept after leaving the screen, with Clear list; `#word` tags take the spelling of an existing tag (case, spaces, dashes, underscores ignored; one spelling per paste); curly quotes read as plain quotes. Inbox on PC import checked: every open or waiting phone line, batch lines with a note included, lands in the Inbox (core test exists).
- [x] **LB4b Unreadable due/repeat word** (implemented, awaiting review). The owner's decision (2026-11-27): the entry is made without the word, and the word is a note in the failed-lines list ("not understood: #due:eow"), one note per word. One shared rule (`dropBadWords` in `phone/batch.js`) for PC and Pocket; fixture `tools/batch-cases.json` has `reasons`.
- [x] **LB5 Screenshots** (done 2026-11-27). PC Dark and Light and Pocket, with the failed-lines list open. Scenarios `batch-dark`, `batch-light` in `tools/shots/scenarios.json`.

Done when: the same paste gives the same entries on PC and phone, `tools/js-test.sh` and `cargo test -p tinkerbell-core` pass, and Help, requirements §9 and architecture are current.

## AP Anti-pattern review (2026-12-07)

Review of `main` at `d078ba0` for app anti-patterns. The owner accepted all points and defaults. Branch `claude/ap-anti-patterns`.

- [x] AP1 Pocket start-up (hydration race): saves wait until the app copy (Preferences) is read; a late copy is taken over and lines typed meanwhile are kept. Test: `tools/phone/test.py`, "Slow app copy" block.
- [x] AP2 Second copy started (for example a new version): a message names both folders. Autostart already re-points to the running exe at every start, so that half of the finding was not a bug.
- [x] AP3 Push, not pull: `tinkerbell-entries-changed` after any write; an unfocused main window refreshes at once.
- [x] AP4 Atomic writes: `Db::atomic` (savepoints, nestable) in all core write steps; Spark's and New entry's capture is one `create_entry` call with repeat and description.
- [x] AP5 Minute job in the backend thread: recurrences, then `tinkerbell-minute` for Spark's counter and brief.
- [x] AP6 Due words: `tools/due-cases.json` runs in `smart.rs` and `tools/compose.test.mjs`.
- [x] AP7a Pocket safety-net save when the app goes to the background.
- [ ] AP7b Split `phone/app.js` (2,400 lines) into modules with one store that saves on change. Pure refactor; needs a full `make phone-test` run.
- [x] AP8 Release tags `desktop-vX.Y.Z` / `android-vX.Y.Z` on the exact built commit.
- [x] AP9 Minute job and daily backup survive a poisoned database lock (logged).
- [ ] AP10 The confirmed UI rules of `docs/ui-ux.md` become checks in the nightly `make check`. Plan (waiting for the owner's OK):
  - Core rules as Rust tests: filters add up (tag AND person AND status), the status counts as a filter, "All open" is open and not deleted.
  - Page rules in one headless PC test on the dev server (`make ui-rules`, same tools as `make shots`): unselected tags dark and muted, selected opaque and lighter (computed colours); people shown without "+"; Clear filters goes to All open; every mass action shows a confirm with the count; the sidebar heading says Tags and tag rows can be dragged; layout stays put (selecting a tag, a person or a row adds no line, no button, no scrollbar: element boxes measured before and after; window resizing exempt).
  - The phone test gets the same tag and people checks; `make check` runs `make phone-test` too.
  - Rule "X closes, _ minimizes, hotkey reopens Spark" is Windows only: stays a manual check.

Open for the owner (Windows only): the AP2 message box, and live refresh of TinkerBell on a second screen while typing in Spark.
