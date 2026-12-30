# UI and UX rules

Confirmed rules are checked every night: `tools/uirules/check.py` (`make ui-rules`), the phone part in `make phone-test`, filters in `tests/api.rs`. A rule change updates its check in the same change.

Binding for every agent and every UI change, current and future. All are the owner's rules (owner rule, 2026-11-19). Colours and looks live in `ui/themes/*.css`.

## Corners (owner rule, 2026-11-30)

- Two corner sizes, both tokens in the skin files, never a hand-set number: `--radius-s` (6px) for small things (tags, chips, icon buttons, the ✕ box, Apply filter, Done and Delete, menu items, window buttons, the yellow ?) and `--radius` (10px) for containers (rows, cards, inputs, text areas, popups, menus, toasts). No pills. TinkerBell Pocket uses the same two tokens in `phone/style.css` (UX4); the theme choice is System, Light, Dark in that order on both (selected button has `aria-pressed`).
- True circles only for real circles: status dots, logos, the bell icon.
- The window buttons are one set in Spark and TinkerBell: eye, pin, ?, logo, minimize, maximize, close are all the same 28 px box with a 6px corner and the same resting panel and border, 4 px apart. The ? is the same box filled yellow, the logo sits in the same box, close turns red on hover. They sit in the very top-right corner, 4 px from the top and the right edge, like Windows control buttons. In Spark they sit half up, like a superscript: they span the grip row and the top of the chip line, and the grip, chips and flags stop left of them; in TinkerBell they sit over the title bar's top-right corner and the grip leaves room for them. Nothing overlaps them.

## Spark pin

- (owner rule, 2026-11-24) Spark's top-right buttons start with a pin needle. Pinned (default): Spark stays on top of other windows. Unpinned: it is a normal window that other windows can cover. The needle tilts when unpinned. Saved in the database (`spark_pinned`); the list and brief popups follow it.

## Layout stays put

- Interacting with something must not move or resize anything else. Test: would he see something jump that he did not ask to move?
- What it means: no extra line, no button showing up, no scrollbar appearing because of a click, a selection or typed text. Exception: responsive layout. Resizing the window may change the layout (owner rule, 2026-12-07).
- Examples he hates: a tag gets a check mark and needs more space; "more" on people wraps to a second row and the layout jumps.
- Allowed: a deliberate view change, such as a new pane or a dropdown opening.
- A list of "all of them" (all tags, all people) never replaces the line or the row it came from. It opens as a popover: a vertical list on the "+N" button. In Spark it is its own small window (`popup.html`) above Spark's top edge, below Spark's bottom edge when there is no room above. Spark's window never changes size or moves for it, and the popup never takes focus, so typing stays in the line (owner rule, 2026-11-20).
- (owner rule, 2026-11-24) The morning brief prompt is the same kind of popup: it slides out of Spark's top edge, as wide as Spark, and slides back in when answered (also when it is answered in TinkerBell). Spark itself never changes size for it. With reduced motion it appears and goes at once.
- (owner rule, 2026-11-25) The morning brief is a child extension of Spark. At start Spark always comes to the front first, whatever the pin or hide-from-screenshot settings say; the brief slides out about 1 second later. The brief never shows without Spark on screen: with Spark hidden in the tray or minimized it is hidden too, comes back with Spark while still unanswered, follows Spark when it moves or is resized, and uses Spark's pin state. Technically Spark owns the list window (Windows owner window), plus a visibility check in `list_place`.
- Every current and future feature is checked against this. Reserve the space instead of letting it appear and disappear.
- Scope (owner rule, 2026-11-30): list rows and the phone entry sheet keep a fixed size whatever is in them. Other parts stay adaptive (TinkerBell and Vor-Freude). Dungeon Draft's strict "a row's size never depends on what is in it" is not copied here. Revisit if something visibly jumps.

## Transitions are always smooth (owner rule, 2026-11-19)

- Anything that appears, disappears, swaps or changes state (icons, rows, popups, hover controls) fades in and fades out. Never a hard cut.
- Quick but smooth: short, about 150 to 250 ms. A removal fades first, then the space closes smoothly, so the layout does not jump.
- A delayed action (for example hide after 2 seconds) shows its pending state first and stays cancellable until it fades.
- Timings live in `ui/themes/*.css`: `--fade` for every fade, plus `--motion-row` (a row's Done/Delete effect), `--motion-tab` (title bar tab line and colours), `--motion-layout` (a panel moving its rows between one and two rows), `--motion-wave-out` (row buttons and row tint leaving), `--motion-pop` (tick, confetti), `--motion-glide` and `--motion-glide-out` (row buttons in and out; `--motion-lag` and `--motion-wave` are their hover-leave delay and left-to-right offset) and `--motion-fly` (phone transfer). Code reads them only through `ui/src/lib/motion.ts` (`ms()`, `token()`, `timing()`); no duration numbers anywhere else in `ui/src`. Messages that stay for a while (undo, notices, "Copied") are display times, not motion.
- Dialogs (Confirm, End of day, Decide, Scan, Send) all use `Modal.svelte`: backdrop, frame, fade, Esc and focus trap in one place. Focus moves in on open and back to the opener on close; with two open, Esc and the backdrop act on the top one only. Forms in Protection fold open and closed; its mismatch hint keeps a reserved line.
- Reduced motion (Windows "Animation effects" off): one global rule in `dark.css` ends every transition and animation at once, loops play once, and `motion.ts` returns 0, so nothing moves and every change is instant.
- Tasks, Settings, Phone, Help and About crossfade in one reserved screen cell. The entry panel and Today crossfade in their reserved column; the panel enters from the row side. Brief group headers fold with their rows and surviving groups glide. Filter chips fade within a fixed-height row. The startup warning overlays the list until dismissed; transient errors use the notice toast. Today refreshes with list changes and focus and uses the same plain due labels and column width as list rows. A notice glides above Undo, and replacement Undo labels crossfade.

## Tags (all kinds, everywhere)

- Not selected: dark background (dark mode), muted font.
- Selected: fully opaque tag, lighter font.
- Applies to topic tags, smart tags, people and status chips alike.
- (owner rule, 2026-11-24) Typing a system word (`#important`, `#private`, `#review`, `#due:…`, `#every:…`, and similar) anywhere switches the system tag on. It never creates a personal tag of that name.

## People

- A person is named "Ivan" in tags, lists and chips, never "+Ivan".
- `+` and `-` are only typing commands: add or remove that word as a person.
- (owner rule, 2026-11-19) Every person has their own color, picked like a tag color (distinct from the other people) and shown on person chips, list tags and the sidebar dot.

## Spark
- (owner rule, 2026-11-19) Selected tags clearly differ from unselected ones. A selected tag is always in the visible row; when there is no room, "+N" lights up to show that something selected is inside. Every item on the top line sits on the same middle line.
- (owner rule, 2026-11-19) "+N" on tags and "+N" on people each open their own vertical list above Spark, outside its window (tags A-Z, people most recent first). Clicking an item switches it on or off, the list stays open. It closes with Esc, a click outside, or a second click on the same "+N".
- (owner rule, 2026-11-19) Up (an earlier entry) shows that entry's tags, people and flags as on or off. A click on a chip there changes that entry at once.

- (owner rule, 2026-11-19) The field has clear space above it (6 px) so its highlight is fully seen. Spark loads its tag chips at start and retries until the database answers.
- (owner rule, 2026-11-19) A finished word (space after it) takes the casing of the tag, smart tag (always lower case) or person it names, also for `-Name`. New names stay as typed.
- (owner rule, 2026-11-20) Spark remembers only the size the user dragged. Automatic height changes (a card, a popover, folded chips) are never saved, and the window has no empty chin: it is as tall as its content unless the user pulled it taller.
- (owner rule, 2026-11-23) First start (no saved size): Spark is one line tall and as wide as about 4 tags and 3 people need (measured once). A restart keeps the user's last size, multi-line, very large or very small. Only a height the user chose makes the input multi-line; Spark does not grow for anything automatic (the brief is a popup above it). When Spark runs short, tags and people give way together at about 2 tags to 1 person, in doubt for the tags (owner rule, 2026-12-07; was 3 people slots kept before tags fold). A known tag, person or keyword (`#tag`, `+person`) takes its colour in the line while it is being typed, before the space.
- (owner rule, 2026-11-20) Pull Spark taller and the input becomes a multi-line field that fills the space; with less room than two lines it is a single-line input again (the lines are joined with spaces). Enter saves, Shift+Enter adds a line. The first line is the title, the rest the description, drawn greyer (no italics: the field underneath is not italic, so its caret would drift from the drawn text). Tags and people typed in the description count for the whole entry.
- Groups on the line (smart chips, due date, tags, people) are visibly separated. The due date is separated from the people.
- (owner rule, 2026-11-23) The empty line always shows the same hint with key caps: "Type a thought, remember on [Enter], [Esc] returns to the previous program". It fades out with the first letter.
- (owner rule, 2026-11-24) Spark never changes its height or shoves chips on its own. Short messages (drop result, failed save, help note saved) fade in over the right end of the field for 4 s; the next key press clears them. Standing problems (hotkey not registered, a startup note) are a fixed warning chip ("⚠ Hotkey", "⚠ Note") in the flags group, full text on hover; a click opens TinkerBell Settings. There is no message row.
- (owner rule, 2026-11-24) A typed `#every:…` lights the "▾" chip (dashed, like a typed due date) and shows "Repeat: every Monday" in its list; a click there takes the word out of the line. No Repeat chip in the row.
- (owner rule, 2026-11-24) Every swap fades: the suggestion row and the chip row crossfade in one slot; chips that fold or leave fade out where they stand (the others glide), "+N", the people separator, the warning chip and "N due" fade in and out; the "+N"/"▾" list fades its box in and out, and its window hides after the fade.
- (owner rule, 2026-11-24) Spark tells its own resize from a drag by size, not by time: the layout's resize is the exact height it asked for; any other size is the user's and is kept (and saved).

## Mass actions (owner rule, 2026-11-19)

- (owner rule, 2026-11-20) Checkboxes are switches everywhere (muted when off, the accent when on, the knob in the middle for "some ticked"); no square boxes.
- (owner rule, 2026-11-20) There are no status buttons above the list: a status is set in the entry panel (one entry) or by dragging onto a status in the sidebar (several). Ticked rows are acted on with the two gutter buttons in the filter row (see Row actions). The All box sits exactly above the boxes in the rows. Rows keep inner padding.
- A change to one entry in the detail panel (status, snooze, due date, flags, tags, people) shows the Undo toast for 8 seconds, like delete. Every offered Undo also goes on an undo history (last 50); Ctrl+Z (outside text fields) steps back through it, newest first, with a short "Undone: ..." note. Text typing keeps the field's own undo. No confirm popup.
- Every change to more than one entry (status, Delete, Restore, drop on a tag or person; buttons or drag) opens a confirm popup first. It names the action and the number of entries; Cancel has the focus, Esc cancels. One entry acts at once, with Undo.

## Tags and people in the sidebar (owner rule, 2026-11-19)

- Tags are called tags, never folders. A folder is its own thing: it groups tags (or, separately, people).
- Drag a tag or person onto another to put it before (upper half) or after (lower half). Tags change places among all tags. The order is kept in the database.

- (owner rule, 2026-11-19) No nesting: a tag never sits inside a tag (gone from the database since N34); folders group tags. Adding is a "+" at the right end of the section header (Tags, People); it opens a small menu ("+ Tag" or "+ Person", and "+ Folder"), and picking one turns it into a name field over the list that takes the focus; Enter adds and closes it.
- (owner rule, 2026-11-19) The pencil turns that one row into an edit row, same height: name field, delete and close in the line (tags also color and pin). A click outside the row closes it and saves a changed name; Esc drops the change.

## Folders (owner rule, 2026-11-20)

- Folder names are normal weight. The section headlines (Status, Tags, People) are the bold, bigger level and sit further left than the folders (owner rule, 2026-11-20).
- A folder has the same hover eye as a tag or person: 2 second pending state, fade, then hidden. A hidden folder takes its tags or people with it; the eye in the section header lists it again, muted. Its members keep their own hidden state. Spark chips follow the tag's own state only (owner rule, 2026-11-20).
- Folders live inside the Tags and People sections. A tag or person sits in at most one folder; tag folders and person folders are separate sets. Entries are never attached to a folder. The caret opens or closes it (the state is kept). Clicking the name filters by any tag (or person) inside it (OR); it combines with the other filters (AND). Like tags: a plain click selects only that folder, Ctrl+click adds it to the other filters. It shows as a folder-icon chip in the filter row. The "+" in the Tags and People headers opens a small menu: "+ Tag" (or "+ Person"), a divider, "+ Folder". The menu stays inside the window.
- Tags are a flat list: no tag inside a tag, nowhere in the UI.
- A folder row shows its name and a count: entries of the selected status that carry at least one member, each counted once. Same status rule as the tag numbers.
- Add: "+ Folder" in the "+" menu of the section header (same name field as a tag). Rename and delete are inline (pencil), no dialog. Deleting a folder deletes no tag or person: they go back to the top level, with Undo.
- Folders come first, loose tags and people after. Drag a tag or person onto a folder to file it; dropping it between rows takes the folder of that place (none at the top level). Folders reorder by drag.
- (owner rule, 2026-11-24) Adding an entry in TinkerBell (+ New entry) offers all tags and people to click, like Spark (chips, "+N" for all); typing `#tag` and `+name` is a shortcut, never the only way.
  The New entry row has a strip of fixed height under the field: tags, then people, then Private, Important and the due date (Today, Tomorrow, Monday, a date). The open filters start switched on; picks stay for the next entry until clicked off or the row closes (the due date and Important go with one entry, like Spark). A typed tag or person lights its chip; clicking a lit typed chip takes the word out of the text.
- (owner rule, 2026-11-25) Esc works the same in New entry and in Spark. First Esc with text in the line drops it: the text turns red, falls, goes grey and fades (the opposite of the saved-text ghost), and the row or Spark stays open. Esc on an empty line closes the row (New entry) or hands focus back (Spark). New entry also has a ✕ at the right end of the field: it sits in a reddish bordered box that is always visible (owner rule, 2026-11-30) and the box opens to the left into "Cancel and close ✕" on hover (in quick, out slower with the usual hover-leave delay), drops the typed text with the same fall, then closes the row. The two apps keep the same behaviour for keys like this.
- (owner rule, 2026-11-25) Adding a tag or person never needs the mouse: Enter in the "Add …" field, or in the Filter field of the "+N" list, on a name that does not exist creates it and attaches it (an existing exact name is attached or toggled). The field says so first: a dashed "＋ New tag: “name” ↵" chip. Names that look like the typed one (a typo, a missing letter) are listed under "Did you mean"; a click attaches that one. Same for people.
- (owner rule, 2026-11-25) Handed to has two quick dates next to the follow-up field, Tomorrow and Next Monday; they fill the field, Hand off still decides. Buttons that do something (Add to calendar, Hand off) are drawn as action buttons (accent outline and tint, filled on hover), never like a tag that is not set.
- Entry panel: the Tags and People rows work like Spark: a fixed row of the most common ones, a click switches one on or off, selected ones always show, "+N" opens the full list. The order is read once per entry, so nothing jumps. Filing into folders happens in the sidebar (drag), not in the entry panel. Typed tag and person names get their suggestions as a dropdown under the field (a pane over the content, it fades; Up/Down, Enter, Tab fills, Esc closes it), never a row that pushes the panel. A typed system word is listed first as a smart chip and sets the system tag (Important, Private, Review switch on; `due:…` sets Due, `every:…` sets Repeat). The sidebar's "+ Tag" and tag rename refuse a system word with a short line in the field. Groups of the entry panel (status, text, tags and people, dates, actions) are split by a thin fading divider.

## List header (owner rule, 2026-11-19)

- (owner rule, 2026-11-23) Sorting is one chip, "Sort by <mode> ▾". Hovering it (or a click, Enter) opens the options below it, the current one marked with an arrow. A click never closes it (owner rule, 2026-11-30); it stays open while the pointer is on the button or the options, and a short grace (0.4 s) covers a slip out. Picking one closes the menu, keeps it shut until the mouse leaves, and the list resorts with gliding rows. Sorts: Created, Modified, Status, Tag, Due (due date, else snooze date, like Today; then last change).
- Import and Export CSV live in the Database block of Settings; Autostart lives in Settings. The list header holds only search, New entry and sorting.

## Screens and help (owner rule, 2026-11-19)

- TinkerBell title bar menu order, left to right: Tasks, Settings, Phone, Help, About (owner rule, 2026-11-20). Phone opens a small menu with Scan phone entries and Send to phone; there is no Phone block in the sidebar. The Database is the last block of Settings, not its own screen.
- Settings, Help and About are full in-app screens in the main area, never popups. Popups are for confirmations and small pickers.
- (owner rule, 2026-11-23) About uses the full width. With the licences open, only the licence list scrolls: the top part and the filter line stay in view. If the list would get a third of the window or less, the whole screen scrolls instead.
- Help is sorted into groups that start closed. The filter box on top opens every group with a match and shows only matching items.
- Help mode: the yellow ? in the TinkerBell title bar. Cursor becomes a question mark; things with a `data-help="<help id>"` glow under the pointer. A click opens Help filtered to that help id and ends the mode (Esc or the ? ends it too). A new feature with a help text gets its `data-help` in the same change.
- The yellow ? is in the window buttons of both Spark and TinkerBell. In Spark a click opens TinkerBell's Help on that topic (through the goto channel, `help:<id>`).
- Everything that has a help text carries `data-help`. Where there is none, TinkerBell shows a small pop-in; saving it adds a Review entry tagged help-request ("Contact the developer: please explain <what was clicked> ... I wrote: <note>"). In Spark the normal text line is the note field: its placeholder asks what should be explained and Enter saves the same Review entry.
- The hand-over button in TinkerBell uses the Spark icon.

- The Phone tab is a screen (owner rule, 2026-11-20, updated 2026-11-20): an explainer with roomy spacing, the QR code that opens the phone app's Play Store internal-test page (centered, with space all around), the buttons Send to phone and Scan phone entries, and a small button "Create test task for phone transfer". The explainer names the two tags as real tag chips: Send to phone carries every open task tagged ToPhone, Scan phone entries tags new tasks FromPhone. The stage on the right is only as big as its content and fades in when Send or Scan is chosen; idle shows no empty box. Scan and Send do not open popups. After a scan the received tasks are listed on the stage under a big green Received box with the counts (a red Incomplete box with the reason when something was left out; the phone shows the same Received) and a Show in Tasks button (filter FromPhone). The camera is off when the import is done or the stage is closed.
- The test task button adds the next of 20 whimsical test tasks, tagged ToPhone, and cycles through them (position kept in the browser storage).
- Everything that would be white is ivory `--ivory` (#f1ead8): text, icons, QR code backgrounds (the library's own white is overridden), rings, confetti, the phone page's panels. No pure white anywhere, and the main text colour is the same ivory (owner rule, 2026-11-20).
- Only the current tab is yellow: Phone is a tab of its own and Tasks is not lit while it is open.
- Transfer animations (owner rule, 2026-11-20): Send: task chips lift from the left side toward the QR code and fade out. Receive: the tasks materialize on the stage, then copies fly to the FromPhone tag in the sidebar.

- (owner rule, 2026-11-19) Hide: hovering a tag or person row shows a small eye left of the dot (neutral colors). Pressed, it turns into the struck eye and the row stays for 2 seconds, still cancellable by pressing the struck eye. Then the row fades out and its space closes smoothly, and only then the item is saved as hidden. The same eye (struck) unhides a hidden row. An eye left of the + in the Tags and People headers lists the hidden ones again, muted. Hidden tags and people are not offered on Spark (chips, +N, type-ahead), but typing them works as always. On the phone they arrive flagged, stay out of the chips, the All lists, type-ahead and the batch screen, and the All tags and All people lists have a Show hidden button (muted names, off again each time a list opens) (owner rule, 2026-12-01).

## List rows (owner rule, 2026-11-19)

- (owner rule, 2026-11-19) The default state gets no marking. Entries shown in a list are mostly Open, so Open has no dot (the slot stays, rows keep their alignment); Waiting and Done keep theirs. The same holds for any other state that is the default. Audit N27 (2026-11-20): the entry panel says "Status" without a value while Open; open-entry dots carry no tooltip; Spark smart chips and counts are real choices or numbers, not default marks.
- A row shows no created date. It shows when the entry is due, in plain words ("in 2 hours", "tomorrow", "in 5 days", "overdue"), in a fixed-width column at the end, so the tags sit in the same place on every row. The due time is the follow-up date, else the snooze time; a snooze that ran out is settled once the follow-up or snooze changed after it ended (`timing_at`), and then shows nothing; text, description or tag edits do not settle it (owner decision 2026-11-23, `shownWhen` in `phone/snooze.js`).
- The snooze option closest to the saved time is lit; it can move on later days.
- All tag and chip text is centered.

## Empty lists

- An empty list shows a small outlined check mark and one friendly line for that list (Review, Open, Waiting, Done, Deleted, All open); search and filters say what found nothing. It fades in; it leaves at once so it never overlaps the rows that replace it.

- (owner rule, 2026-12-02) The find bar matches text and description (each word as a prefix) and whole tag names, ignoring case; every word must match. `#word` matches tag names only (a search operator). A lone `#` filters nothing. (owner rule, 2026-12-03) A typed search term also shows as a removable chip after the filter chips; clicking it clears the search line, clearing the line removes it, and Clear resets the search too.
- (owner rule, 2026-12-02) When a list with active filters (status, tag, person, folder) comes up empty, the active filter chips blink red twice, briefly, so a forgotten filter gets noticed. Colour only: nothing changes size. Off under reduced motion.

- (owner rule, 2026-12-02) Row chips (list rows and Today): free room is used. When the next chip does not fit whole, it shrinks with an ellipsis down to 5 letters, then "+N" follows. The "+N" chip is reserved at its real width. In a space conflict tags and people share the room at about 2 tags to 1 person, in doubt for the tags (owner rule, 2026-12-07), and the hand-off chip is kept before the first person; the row keeps its own order on screen. Code: `ui/src/lib/fitchips.ts`.

- (owner rule, 2026-12-02) Planning an entry takes it out of Review: setting a new follow-up date, a snooze or "never remind" clears its Inbox flag, so one action is enough (no extra "Reviewed"). Editing text alone does not. An entry made by an LLM batch keeps the Inbox flag it was asked for. Code: `update_entry` in `entry.rs`.

## Row actions: Done and Delete (owner rule, 2026-11-20)

- Every row keeps an open zone left and right. On a selected or ticked row a small icon button glides in from outside: Done (green, check) on the left, Delete (red, trash can) on the right (owner rule, 2026-11-30: a Settings switch, "Done on the right", swaps the sides). They glide out when the selection moves on. Each button acts on its own row only. Animations live in `ui/src/lib/rowfx.ts`; styling in the theme. Animations stay small and quick, low-statement (soft tints, no opaque run-over).
- (owner rule, 2026-12-03) The gutter beside a row counts as the row: hovering it lights the row and brings the buttons exactly as hovering the row does, and a click there acts at once (Done on the Done side, Delete on the other), even while the button is still gliding in. The look stays as is; only the click zone is instant.
- Done (owner rule, 2026-11-25: resolve quickly, about 0.55 s in all): the other button fades, a soft green wash passes over the row left to right, and while it passes the row's select box fades and a check mark pops in its slot (never half in the box, which would look like a missed tick) with a tiny confetti, then the row fades and folds away. Delete: the other button fades, the row glides right into the trash can, which grows a little; then both vanish. Rows below glide up.
- In Done the left button is Reopen; in Deleted it is Restore and there is no right button.
- (owner rule, 2026-11-23) A row's Done (left) and Delete (right) buttons glide in when the row is hovered, selected or ticked, and glide out when the hover leaves, so moving the mouse along the list flows in and out and every row is one click from Done or Delete. (owner rule, 2026-11-25) The row's colour morphs with it: hover and selection turn the card a touch darker (`--bg-row-hover`, the same colour for both, drawn as an overlay that only changes opacity, so the wave runs on the compositor; the selected row adds the vermilion frame), and the colour morphs back when the hover leaves. In is quick (buttons about 0.26 s, the right button 40 ms after the left), out is slower (about 0.7 s, `--motion-wave-out`, eased out) and starts 50 ms after the mouse has left, so rows the mouse just passed are still fading while the next ones come in: a wave down and up the list. The gap between row and button keeps the hover. Fast mouse moves skip no row: `ui/src/lib/hoversweep.ts` reads every pointer sample (coalesced ones too) and gives the rows between two samples the class `.swept`, which the CSS treats like `:hover` for a moment (the row jumped over still lights up and trails off in the wave). A row the mouse just left keeps the hold only briefly (about 0.5 of `--fade`, then 50 ms before the fade-out): a quick pass still shows the buttons move in, halt and move out, without finishing: the buttons still pull a little inward, but start leaving soon (owner rule, 2026-11-30). Rows jumped over keep the full hold.
- "Done all" (left) and "Delete all" (right) are two tall, narrow buttons (icon over "all") in the left and right row-button gutters at the ends of the filter row. They fade in only while entries are ticked; nothing moves. In Done it reads "Reopen all" and in Deleted only "Restore all" shows. They act on all ticked entries, ask first, then play the same animations on every row, the starts staggered from the top.
- Whenever the selected row leaves the list (done, deleted, filter, search), the next row below is selected, or the one above when it was the last. Blurred private rows are skipped.
- (owner rule, 2026-11-23) Hard rule: the entry panel always shows the selected row of the list, never an entry the list does not show. An entry opened from anywhere else (Today pane, Spark "Do now", Undo) is selected in the list: if the list already shows it, it scrolls smoothly into view; if not, it fades in on top of the list (in the brief above the groups) while the rows below glide down. While it sits there it wears a pin in front and a soft glow. It leaves again (first the pin slides out and the glow fades, then the row fades out and the rows glide back up) as soon as another row is selected or the panel closes, so the list always fits its filter again; changing the list, filters, search or sort also drops it.
- (owner rule, 2026-11-30) The Undo box stays while the pointer is on it; its 8 s display time starts again when the pointer leaves.
- Rows below always glide into place; no jumping when the list gets shorter. With reduced motion everything is instant.
- (owner rule, 2026-11-25) Nothing in a list ever changes size by animation: a row, or a single row left after a filter, is always its normal size. Rows and groups move with `glide` (`lib/motion.ts`, position only); never Svelte's `flip`, which also scales an element from its old size to its new one (that stretched a lone row over the whole old list height).

## One panel, one row layout (owner rule, 2026-11-25)

- A list panel (the middle list, Today) shows every row in the same height and the same layout. The panel decides, never a single row.
- One row: icons, title, tags, due date in a line (45 px). Two rows (62 px): icons on the left over both lines, tags on the upper line, title on the lower line, due date on the right over both lines. A row without tags keeps the title on the lower line, so rows look alike.
- (owner rule, 2026-11-30) Today has an "Apply filter" button at the top right, icon in its own box; on hover or focus the box grows to the left and shows its name, timed like the ✕ in New entry: it opens the list as the brief (today and the next few days), removes earlier filters and the search, and sorts by Due, exactly like Today. A re-picked sort re-sorts it; further filters add on top. It does not open an entry, so Today stays.
- (owner rule, 2026-12-01) In its date groups (Due today and overdue, Due in the next 3 days) Today names each day in a small header above its first row ("Today", "Tomorrow", "In 2 days"), with a gap before it. Rows under a day header have no due text, so tags and title use the full width. Overdue rows have no day: a yellow "2d overdue" chip comes first in the tag line and never folds into "+N". No row in a date group has a due column.
- Today is always two rows. The middle list switches to two rows when it is narrow (below 640 px, back above 680 px; `lib/rowlayout.ts`) and back when it is wide again. All rows change together: they grow or shrink (`--motion-layout`), and icons, tags, title and due date glide to their new places. Reduced motion: instant.
- In the two-row layout the tags have the upper line to themselves and fold into "+N" only when that line is full. The due column is a fixed width in a panel (80 px in two rows), so titles end at the same place on every row. Today's "Sitting untouched" rows show just the number of days; the group header says the rest.

## Title bar tabs (owner rule, 2026-11-20)

- The tabs are Tasks, Settings, Phone, Help, About. Tasks brings you back to the main screen. The current tab is yellow, normal weight.
- (owner rule, 2026-11-25) The line under the current tab is one element that slides to the new tab while the tab colours fade (yellow to grey and back, `--motion-tab`). It moves like a Bézier curve and stretches on the way: the leading edge is quick, the trailing edge follows slowly, so the line grows while it travels and then shrinks to the new tab's width (`lib/tabink.ts`, curves in the theme). Resizing places it without animation.
- Anything that wants to show itself (an import result, a drop, an Undo) moves you from Settings, Help or About to the tasks.

## Filters

- Tag and person filters are additive (AND). In the sidebar a plain click selects just that tag or person and drops every other tag and person selection; the status stays (a second click on the only one clears it); Ctrl+click adds it to or removes it from the selection (owner rule, 2026-11-19). The ✕ chips above the list always remove.
- The numbers next to tags and people count only the entries of the selected status (done and deleted only count when selected) (owner rule, 2026-11-19).
- Status counts as a filter. "Clear" resets everything and jumps to All open. All open is first in the status list.
- (owner rule, 2026-11-20) Row checkboxes are hover-reveal like Gmail: shown on hover, on ticked rows and on all rows once any is ticked; the slot stays reserved. On touch they are always shown.
- (owner rule, 2026-11-19) With entries ticked, a click anywhere on a row ticks or unticks it. Act on ticked entries with the two gutter buttons in the filter row (only while entries are ticked); dragging them onto a status or Deleted works too.

## Windows and hotkey

- (owner rule, 2026-12-30) X in either window quits the whole app and releases every file, so the folder can be moved (portable). An open edit is saved first. This is the standard of the setting `x_quits_all`; with it off, X closes only its own window and the app ends when both are closed.
- _ minimizes: TinkerBell to the taskbar, Spark to the tray.
- Hotkey with Spark open (also minimized): show and focus Spark.
- After X the app is gone and the hotkey does nothing. That is fine.

## Entry panel and Review (owner rule, 2026-11-19)

- (owner rule, 2026-11-23) The entry panel is visibly tied to its row: a red pointer on the panel's left border sits level with the selected row: a small arrow plus a lit stretch of the border that fades out over a few rows above and below (never past the panel) and glides when the selection or the rows move (scrolling moves it at once; a row out of view leaves it waiting, dimmed, at the list's edge). The header echoes the row: status dot, pin when pinned, the start of its text, fading over on change. On a new selection the panel content slides in from the side of the new row (from below when it is further down). The selected row does not stretch into the panel (rejected: the Delete button sits there).
- The panel always shows the selected row: an answer for an entry that is no longer open is dropped, and a new entry starts clean (calendar form, typed tag and person text, suggestions and the error line are reset; "More" stays as it was).
- Delete (the panel button and the Delete key) and the Done status chip take the same path as the row's own buttons: same effect (the bin, the Done effect) and the same Undo toast. Only an entry that is not in the list is changed without an effect.
- Undo from the panel puts back: status, Review/Private/Important, due date, snooze, tags, people, hand-off (Hand off, Take back, follow-up date), repeat (rule, next date and pause) and Restore (deletes again), in one atomic call. Text and description are outside snapshot Undo: use Ctrl+Z while typing.
- Links in the text open in the default browser (https only, plain characters, as the shell accepts them). Anything else shows as text with a small "Only https links open." note.
- Content that appears in the panel (holiday hint, private note, links, calendar form and note, More/Less, the error line) folds and fades in and out. The error line has a close button and goes away on the next entry.
- Private, Review and Important are smart tags (selected or not), never checkboxes; their place is in the entry panel order below. The due date (Today, Tomorrow, Monday, a date) sits in the Due row.
- (owner rule, 2026-11-20) The button shows for every entry that is in Review, whatever list or filter is open, and fades and folds smoothly in and out when moving between entries with and without it. In Review list, a large inline button reads "Reviewed, next item". It fades in. A click removes Review flag, fades the row out, closes the gap smoothly and opens the next entry, so Review is worked through with few clicks.
- Every checkbox (a switch, see Mass actions) looks and acts the same: hover, focus ring, fade, and the label next to it toggles it too. The fade time is `--fade` in `ui/themes/dark.css`.

- (owner rule, 2026-11-23) The divider between the list and the panel on the right (Today or an entry) is a splitter: drag it, or focus it and use the arrow keys (Home/End for widest/narrowest); a double-click resets it. The panel's border is the resting line; a thin accent line lights after a short hover and while dragging. Panel 320 to 720 px, the list keeps at least 420 px; a smaller window narrows the panel further and the chosen width comes back when it grows. The width is saved in the database and kept across views and restarts. Hidden below the narrow-window breakpoint (the panel then replaces the list).
- (owner rule, 2026-11-23) The Today pane rows show tags, people and hand-off like the list rows (same colours, same "+N" folding).
- (owner rule, 2026-11-23) Important shows as a big "!" between the status dot and the text (phone: in front of the tick box, centred in the space before it; with a status dot both share that space), never as a tag among the tags. Same look everywhere: entry list, Today pane, entry panel header, TinkerBell Pocket list and focus card (the typed #important word is not shown there). It takes no width of its own: it sits in space the row already has (PC: the left padding between tick box and status dot; phone: the space before the box), so rows and texts never move. Keep room there for a possible second state marker. Colour token `--important`.

## Scrollbars and entry panel (owner rule, 2026-11-20)

- A scrolling pane always reserves its scrollbar (`scrollbar-gutter: stable`), so a scrollbar that appears never shifts the layout. Every new scrolling pane gets it.
- Scrollbars use the skin tokens `--scroll-thumb`, `--scroll-thumb-hover`, `--scroll-track` everywhere, never the OS look.
- In the morning brief, a half-height row sits under "Reviewed, next item": "✓ Done" (green outline) and "🗑 Delete" (red outline), side by side. They act on the open entry like the panel buttons do (owner request, 2026-12-01).
- Entry panel order: "Reviewed, next item" button, Snooze, Status, Private/Review/Important, Text, Description, Tags, People, Due (quick dates and date field), Handed to, Repeat, one row with Add to calendar and Delete, then More (metadata only: created, modified, closed, history).
- The show-hidden eye in the Tags and People headers is the struck eye while hidden ones are hidden, and the open, lit eye while they are listed.
- End of day shows no confetti when nothing was finished.

- (owner rule, 2026-11-25) A typed `#word` or `+name` counts when the space after it is typed (not before): then its chip switches on and, as an activated tag, glides forward in the row if there is room. While the word is still being typed only the suggestion row reacts. Esc drops the line, and the chips go back to what was set before (sticky ones stay, typed ones go); the row folds back to its earlier size.
- (owner rule, 2026-11-25) Enter finishes a word being typed the way a space does, in Spark, the New entry row and TinkerBell Pocket. An existing tag, person or system word (and `#due:…`, `#every:…`) lights its chip and the entry saves one fade later, so the lit chip shows in the save. A brand-new word only finishes (its chip appears; the second Enter saves). A partial word with suggestions is still completed by Enter, like Tab. The Add fields of the entry panel already create on Enter.
- (owner rule, 2026-12-15) Tab in the New entry row completes the `#tag` or `+name` being typed, like Spark (an exact name first, else the top match). It never jumps to the Cancel button while a word is being typed; with no word being typed Tab moves on as usual.
- (owner rule, 2026-11-25) The "+N" fly-outs of tags and people start with a dashed "＋ New tag" / "＋ New person" row. It names the new word when one is being typed ("＋ New tag: “xyz”"). A click finishes that word (a space after it) or starts one (# or +) in Spark's own line, whose suggestion row then shows the look-alikes; the list closes and the focus stays in the line. The new tag or person is created with the entry, so an abandoned line leaves nothing behind.
- (owner rule, 2026-11-20) Spark's top row keeps only Private and Important as smart chips. Review and the due date sit behind one "Due ▾" chip that opens a list above Spark (Review, Due today, Due tomorrow, Due Monday). The "▾" lights up while one is set or typed. (owner rule, 2026-11-25) A typed system word (`#important`, `#private`, `#review`, `#due:…`) switches its chip fully on, the same as a click, never the dashed "once" look; a click on a chip lit by a typed word takes the word out of the line. This frees room for tags and people; the row never changes width with a selection.
- (owner rule, 2026-11-20) One overflow button per group, each at the end of its own group: the smart tags end in "▾" (a dropdown of options), the tags in "+N" (all tags, N = those not shown), the people in "+N" (all people). Nothing else in the row opens a list.

- (owner rule, 2026-11-20) Switching tag, status or search: rows that go fade out where they stand, rows that stay glide, new rows fade in. No hard cut.

## Protection (owner rule, 2026-11-21)

- Settings, Database: a "Protection" block. Off: "Protect with Windows login" (Windows only) and "Protect with a password…". On: change password, switch mode, turn off (asks first).
- After turning on, the recovery key is shown once in large type with Copy and an "I saved the recovery key" check; Done stays disabled until it is ticked. Done then deletes old unprotected backups.
- A locked start shows one small unlock window: password field, "Forgot password?" switches to the recovery key. Nothing else (Spark, tray, hotkey) exists until it is unlocked. Closing it ends the app.
- Passwords need 8 characters or more and are typed twice when set.
- First start on a new, empty database: the tour ends with its one button ("Enter Never-forgetagain-Land"); then "But first…" asks about the optional encryption: three large stacked buttons, "Link to my Windows login" (Windows only), "Use a password…", "Not now" (picked by default). The picked one turns yellow, the others go passive grey (colour only, nothing moves). Windows login encrypts at once; a password opens its small form below (two fields, a reserved hint line, "Encrypt with this password"). Both then show the recovery key once with Copy, "I saved the recovery key" and Done. Not now, or Done, says goodbye. Existing databases get no prompt.

## Welcome tour and replay (owner rule, 2026-11-23)

- Light theme: the fairy mark is the same artwork as Dark, everywhere. The big logo has only a feathered gold glow that starts at its gold ring (no hard ring around it).
- PC: the Welcome popup introduces TinkerBell and her capture companion Spark (the user may not know either name). The intro lists the hotkey (Spark opens on top of everything), Enter and Esc as keys, the eye (spy mode: every window can hide from screenshots and screen sharing), the TinkerBell and Spark buttons that switch between to-do manager and capture window, help mode (the yellow ?, then the thing; Help opens on it), and last the encryption line (first start: optional, with a password or linked to the Windows login).
- Goodbye (owner rule, 2026-11-23): the panel shrinks smoothly into the fairy logo (the window is see-through), the fairy flutters towards the tray at the bottom right, then Spark opens. The first Spark is the plain input line: no morning brief on the day of the first start. Reduced motion: the popup just fades.
- Help has "Show the welcome tour again" next to its filter box. The replay is the same popup without the encryption question; one line says whether the database is encrypted (Windows login or password) and that Settings, Database changes it. No decision is asked.
- Phone (TinkerBell Pocket): a coach-mark tour over the real controls on the first start of an empty install (welcome, entry line, tags for new lines, swipe, Send/Get from PC, menu). Skip ends it. Help, "Show the welcome tour again", replays it.
- The phone app is called "TinkerBell Pocket" everywhere the user sees it. Package id and storage keys keep `pocketspark`.

## TinkerBell Pocket entry sheet (owner rule, 2026-11-21; reworked 2026-11-30)

- The phone remembers the tags and people that were on for the last entry, also after the app is closed.
- Tapping the entry line opens a sheet above it with exactly two rows, each one chip high. Top row: what is on for new lines (tap a chip to switch it off); when nothing is on it stays an empty slot, a dashed chip with # and +, no words. Second row: one line that scrolls sideways with ★, a Due button, the tags and the people that are not on; the # and + chips in it open the All lists. Arrows at the left and right end show where there is more. Due opens a list of days that grows out of the Due chip itself (pop animation, a pointer to the chip, the chip stays lit): Today, Tomorrow, Monday, Date. Less text: short labels, no row titles. Tapping the list folds the sheet down again.
- A new entry's tags pop once, so a wrong tag is easy to see.
- A keystroke never touches the sheet. It changes only when a chip is switched on or off. Chips keep their size; they move between the rows with smooth position animations.

## TinkerBell Pocket scope row (owner rule, 2026-11-30)

- The row under the title replaces the Open, Waiting, Done and All tabs: one slim line of the tags and people that have open tasks, each with its open count, most open first. First chip: All. Scroll arrows at its ends; the Filter button (funnel) sits at its right end.
- One tap on a tag or person shows only its open tasks; a second tap on it shows all. One view at a time. The tag or person in view is not repeated on every row.
- A line added in a tag or person view carries that tag or person.
- Waiting, Done, Deleted and Brief are in the menu. While one of them is on, a chip with its name leads back to the open tasks.
- The row never changes size; chips glide into new places.

## TinkerBell Pocket card brief (PF9; approved plan `plans/pocket-full.md`)

- Waiting cards live to the left; handled cards to the right. Swipe right advances, swipe left revisits. A card enters from its spatial side; Done lifts/fades green and Delete drops/fades red. Closed cards are skipped on back-navigation; Undo brings them back from their exit direction.
- Almost-full-screen cards have neighbour edges, a counter, large snooze/Keep answers, Done at the top and Delete at the bottom. Previous/Next buttons provide a gesture alternative. Short drags spring back; the ends rubber-band. Respect vibration and reduced motion (crossfades, no confetti).
- Skipping without answering keeps a task in today's brief. The final card offers a skipped round; an answered round shows All clear. Content scrolls within the card when text or screen height requires it; navigation stays reachable.
- The 5:00 prompt waits for idle foreground use and no draft. Not today and In 1 hour persist; the menu remains available. Prompt and deck follow the shared focus/Back/inert discipline.

## TinkerBell Pocket Back and footer

- Back closes the topmost layer first: confirm, drawer, action sheet, filter, settings, about, help, task card, scan, send sheet, tour, All popover, entry sheet. Then an unchanged edit; a changed one asks "Discard your change?" with Keep editing (first) and Discard change (UX3). The Cancel button still discards at once. On the plain list Back minimizes the app. Escape does the same in a browser.
- The editing caption floats above the input line like the suggestions and the Sent chip and fades in and out; the footer never changes height. Suggestions cover the caption, the caption covers the Sent chip.


## TinkerBell Pocket full pages (UX1, plan `docs/plans/ui-convergence.md`)

- Settings, Help, About, the task view, LLM batch, Send to PC and Get from PC are full pages (`overlay full`, `card page`). Each has the same `.page-head`: ← Back at the left (it closes the page like the system Back), the page title in the middle, an optional note at the right (the task view shows where the task is from). The header stays at the top while the page scrolls; there are no Close buttons at the page end. Help and About no longer repeat the logo kicker; About keeps the app and studio identity, licences and support link.
- While a full page is open, the header, filter row, search, list and capture footer behind it are `inert`: no focus, no taps. Opening or leaving a page never touches the half-typed line, the list filters or the list position. A page opens at its top. The code is `syncLayers` in `phone/app/layers.js` (UX2 grew it from `syncPages`); it only watches the layers' `hidden` state, so every close path keeps working.
- Send and Get keep their stages and the "did the PC take it" question; Back on Send asks it, Back on Get stops the camera. Back order (`phone/back.js`) is unchanged.
- Narrow phones: the page header and the page must not scroll sideways at 320 px (the Open/Waiting/Done/Deleted row shrinks its buttons for that).

## Capture and selection motion (owner rule, 2026-11-22)

- Completed typed tags immediately appear selected in the input menu in every app. Typed selections apply to the current entry; sticky choices remain remembered separately.
- Selected tags and people have priority over every unselected suggestion, regardless of popularity. Overflow is for unselected chips first; if selected chips alone exceed capacity, the All/+N control exposes the rest.
- Chip changes glide between tile positions and new selected chips pop in. Reduced motion applies everywhere.
- New captures become a card above the input, collect the selected chips, travel to the first list position and settle into the slot. Existing rows glide down to reserve that slot.
- Capture temporarily places new entries first. Leaving capture, returning to the list, or changing a view/filter/sort restores normal sorting. Every displayed row glides to its new position during a resort in every app.
- The phone input, mirror and capture sheet stay below menus and modal pages.

- (owner rule, 2026-12-01) "More choices behind a click" has one icon: a small "▾" (class `dd`) after the label, used on Spark's "Due ▾", "Sort by … ▾" and the detail panel's "More ▾" (turns up when open).  Pocket's Due chip in the entry sheet uses it as well. New buttons that open a list or reveal more use it too.

## TinkerBell Pocket dialogs, sheets and focus (UX2, plan `docs/plans/ui-convergence.md`)

- One stack: the layer order is `BACK_ORDER` in `phone/back.js`. Back, Escape, inert and focus all read it; there is no second stack. The pure rules are in `phone/overlay.js` (tested by `tools/overlay.test.mjs`); the wiring is `syncLayers` in `phone/app/layers.js`.
- Modal layers are the confirm, menu, action sheet, filter sheet, LLM batch, Settings, About, Help, task view, Get from PC and Send to PC. Only the top one is live. Everything under it (open layers below, and the header, filter row, search, list and capture footer) is `inert`. The tour, the capture pop-ups (All, Due) and the edit are not modal.
- When a layer opens, focus moves into it unless it already did: the Back button of a page, the first control of a sheet, and Cancel on a confirm (the safe target). Tab and Shift+Tab wrap inside the top layer. When it closes, focus returns to the control that opened it, unless that control is gone or covered; then focus stays in the layer that is live now. A text field is not refocused on a touch screen (it would open the keyboard). Closing a layer drops its keyboard.
- Cleanup follows the layer, not the button: the camera stops whenever Get from PC is hidden, by any path.
- Confirmations: a title, one explanation, Cancel and a primary button that names the action and its count ("Delete 3 lines", "Remove 12 entries", "Add 12 entries"). A destructive confirm (Delete for good, Remove the last batch) has a "!" in its title and a heavy outline on its primary button, so it does not rely on colour. Escape or Back on a confirm is Cancel and closes only the confirm.
- Pickers: the date input in the Due pop-up applies a date only when it returns one; a dismissed or cleared picker changes nothing. Closing the Due pop-up returns focus to the Due chip. Native pickers and the visible quick days stay.

## TinkerBell Pocket saving, drafts and feedback (UX3, plan `docs/plans/ui-convergence.md`)

- Audit result, form by form. Capture line (new or edit): Back/Escape with a changed edit asks Keep editing or Discard; the Cancel button discards at once; the new-line text survives Back-to-home as before. Task title: saves on Enter or tapping away (also when Back closes the page), Escape cancels; the save is named and has Undo. Task description: saves while typing. LLM batch: the pasted answer is the form (the wishes only feed the prompt that Copy prompt takes); Back with a paste not yet added asks "Leave this page?" (Keep editing first); nothing is added before Add. Settings: every switch applies at once, no Save button. Quick actions (done, delete, important, status, snooze) apply at once.
- A failed write (storage full or blocked) never reports success. Adding or saving a line keeps the typed text in the box and the edit open, and the message says what happened ("Could not save on this phone... What you typed is still on screen."). `persist()` returns whether it saved.
- Undo names the outcome and the task (`taskName` in `phone/compose.js`: tags and people left out, cut at 32 characters): "Marked done: ...", "Deleted: ...", "Set to Waiting: ...", "Marked important: ...", "Snoozed (Tomorrow morning): ...", "Title changed to ...". Undo puts the old value back (`change()` keeps it). With celebration on, the done toast keeps its friendly word and adds the task name. Changes without an inverse (Send, Get, Delete for good) offer no Undo.
- Desktop is unchanged: text saves on blur, settings apply at once, the Undo bar and its history stay as they are.
