# TinkerBell — Requirements and Targets

Working name: **TinkerBell**. A little fairy companion: it takes your throwaway lines, sorts them, and rings the bell when something is due. A personal, portable tracker for to-dos, notes and handed-off items on a Windows laptop.

## 1. Goal

Capture a thought in seconds without leaving the current task, then sort, follow up and close it later. Data stays in local app storage unless you export it or enable device sync.

**Optimization target: ease of use.** TinkerBell is a companion to normal work, not a replacement for meeting minutes, email or OneNote. Throwing in one line, or four in a row, must take almost no thought. Later, TinkerBell brings items back at the right time ("two weeks ago you wanted to talk to Alex — done, push back, or now?").

## 2. Hard constraints

- **Portable**: one exe, no installer, no admin rights. Runs from a user folder.
- **Local-first**: all data in one database file next to the exe. No cloud database.
- **Native look**: a standalone app with two separate windows. Only TinkerBell has a taskbar button; Spark is hidden from the taskbar and reached by hotkey or the tray. (owner rule, 2026-12-30) X in either window quits the whole app (standard; a setting can make X close only its own window); _ minimizes and keeps it running (`docs/ui-ux.md`); a plain start opens only Spark. Never a browser tab, never mixed with browser sessions. Dark and warm-paper Light skins, with System following Windows; the look is set in `ui/themes/*.css`.
- **Windows 11, 64-bit** first. Unsigned exe is fine (one SmartScreen click). Linux (AppImage) and macOS (unsigned app) builds follow, with known limits (`plans/pocket-full.md`, R5).
- **English UI.**
- **Same feature, same result** (owner rule, 2026-11-23): similar features give similar results everywhere. The briefing, snooze and Today rules are exactly the same on the laptop and the phone: one rule, written once (`phone/snooze.js`, mirrored in the core with tests), never a phone copy that drifts.

## 3. Concepts

- **Entry**: one thought or task. Has text, optional description, tags, flags and dates.
- **Tag**: color-coded label. A flat list: no tag inside a tag.
- **Folder (N33)**: a named group of tags, or of people, in the sidebar. Not a tag. Clicking its name filters by any tag inside it. Deleting it keeps its members.
- **Person**: a name linked to entries, typed `+Name`. A flat list: no parent, no inheritance.
- **Review**: entries not yet sorted properly.
- **Private**: entry is blurred until revealed.
- **Status**: Open, Waiting (handed off), Done. There is no Dropped (removed 2026-11-24): an entry you will not do is deleted (restorable from Deleted). Old dropped entries moved to Deleted with migration 019.
- **Snooze**: hide an entry from reminders until a date.

## 4. Quick capture bar (named **Spark**; the big window is **TinkerBell**)

- Slim, always-on-top bar, bottom of the screen by default. Draggable; remembers its position.
- Global hotkey **Win+Y** focuses it from any app (setting `hotkey`; Ctrl+Alt+letter clashes with AltGr on a German keyboard).
- It stays on top and keeps showing after you click away. **Esc** clears the line; Esc on an empty line hands focus back to the previous window.
- One text line. **Enter** saves the entry, clears the text and stays focused for the next thought.
- **Sticky tags**: selected tags stay for the next entry.
- **Tag chips**: as many chips as fit the bar's width. Pinned tags first, most-used tags fill the rest; the others are in a "+N" list. Click toggles.
- **One-shot tags**: type `#name` in the line (type-ahead list, Tab completes). It stays in the line and shows as a selected chip as soon as the word is complete; Enter saves the entry with that tag and removes the token from the text. Sticky chips are never changed by it: a chip that was off stays off, one that was on stays on. A new name creates a new tag. Names match without regard to case. A line of only tags saves nothing.
- **People (N12)**: type `+Name` (`+"Two Words"`); prediction starts at the `+`, Tab fills the top match, Enter saves, an unknown name is created. The name stays in the text without the `+`. A typed `+Name` is selected for that entry only; it does not change the remembered selection. Person chips sit after the tags: 2 slots (active ones first, then typed ones, then the most recent), the rest in `+N`; they are sticky like tag chips. `-Name` switches an active person off for that one entry only. A name starts with a letter, so `+5%` and `-3 days` stay text. A person alone does not take an entry out of Review.
- **Private toggle**: on the bar, sticky like tags.
- **Review**: set automatically when an entry has no tags; a Review toggle on the bar keeps a tagged entry in Review; sticky like tags.
- **Clearing**: chosen tags and the toggles stay on until clicked off. Nothing else clears them, not Enter and not Esc.
- **Up arrow** walks back through the newest entries (current text), **Down** forward. Enter saves the fix to that entry; Esc drops it unsaved. Empty Enter does nothing.
- **Save feedback**: small visual only (the saved text flashes in another font and fades). Never a sound or a pop-up.
- Shows a quiet label of due items ("3 due"). The label only informs; due items are handled in TinkerBell's Review (see section 7).

## 5. Main window

- Full management view: list, filters, folders, detail editing, tag management, settings.
- **Folders** group tags (and people) instead of a tag tree, e.g. Projects, Departments, People. A folder filters by any tag inside it (N33). Tags do not nest (N34).
- **Filter chips** and text search.
- **Lists**: Review (unsorted entries plus everything that needs attention), Open, Waiting, Done, All. Review is a list, not a tag.
- **People list** in the sidebar below the tags: flat, with counts; click filters (AND with the tag filter); a plain click keeps only that person and drops every other tag and person selection, Ctrl+click adds or removes; the status stays; rename and delete (soft, Undo). A private entry shows no person names in lists; the filter still counts it. The detail panel has a People row.
- **Sidebar counts**: the numbers next to tags and people count only the entries of the selected status, so Done and Deleted entries count only when that status is selected.
- **Sorting** by created, modified, status, tag. Displayed rows animate to their new positions. New captures temporarily slot into the top position; leaving capture or changing the list, filters or sorter restores normal order.
- **Detail panel** per entry:
  - text and description (plain text, clickable links)
  - tags
  - status, owner (me / handed off)
  - "handed to" free-text field and optional follow-up date
  - private flag, Review flag, important flag (smart tag `#important`; an important entry that is due goes to the top of the lists)
  - created, modified, closed dates (read-only)
  - snooze
  - change history

## 6. Life cycle

- Created → Open. Handing off sets Waiting. Closing sets Done and fills the closed date.
- Every change updates modified and writes a history row.
- Nothing is erased by a user action: delete is a soft delete, recoverable. A migration may merge or remove rows the owner asked to retire (e.g. retired tags).

## 7. Reminders and cleanup

- Snooze choices: Later today, Tomorrow morning, In 3 working days, Next Monday, Pick a date, Don't remind me. The timed choices land on Mon–Fri; a picked date is kept as picked. A snooze date on a public holiday (setting `holiday_state`, default `SN`) shows a quiet hint in the detail panel: "Move to the day before or after?" Day before/after are the nearest working days that are not holidays. Ignoring it keeps the date.
- **Repeating entries**: a fixed schedule (daily, every weekday, weekly on a weekday, monthly on a day; short months use their last day). Set with `#every:day|weekdays|<weekday>|month` or the Repeat field. A copy appears on each date whether or not earlier copies are closed; after a long break one copy, not one per missed date. With two open copies of one schedule, Review asks "Pause this schedule?" (Pause or Keep going; ignoring keeps it running; asked again only after the open count dropped below two). Resume is in the detail panel. Ending a schedule keeps its copies.
- **Add to calendar**: the detail panel writes an `.ics` event (date, time, length; default follow-up date or next working day, 09:00, 30 min) into `calendar` next to the exe and opens it with the default calendar app. Private entries are not sent.
- **End of day**: a button in TinkerBell celebrates every Done entry not celebrated yet, once, item by item with confetti, grouped by the day it was done. Private entries show as "Private item"; deleted ones are skipped.
- The Review also collects:
  - Open entries unchanged for 14 days
  - Waiting entries unchanged for 7 days, or past their follow-up date
  - snoozed entries whose date has passed
  - Review entries
  - Any open or waiting entry whose follow-up date has come
  - A snooze that ended counts once; touching the entry afterwards settles it
- Done entries hide from the Done and All lists after 30 days, never deleted. Search still finds them.
- Due items show as a label on the bar ("3 due"). It is not clickable; due items are handled in TinkerBell's Review. No Windows pop-ups.
- Thresholds are settings.

**Morning brief** (idea, details later):

- The prompt shows on the bar. On the first open of the day after 5:00, TinkerBell asks: "Morning brief now?" with Yes now, Not today, Snooze (default 1 hour, a setting). The prompt fills the bar's card area with three wide buttons and the due, soon and untouched counts. Opening the brief in TinkerBell counts as doing it for the day; Spark drops the prompt (owner rule, 2026-11-20).
- Yes opens the main window on a brief: what is due today (overdue first), what is due in the next 3 days, and what has been sitting untouched for a while.
- "Today" (the detail pane with no entry open) and the brief count the same set: open entries with a follow-up by the end of today, or snoozed until later today, or whose snooze ran out with no follow-up or snooze change since. Only a follow-up or snooze change settles a run-out snooze; editing the text, description or tags does not, so the entry still pops up on the timeline features (Today, brief, Review, due column). Snoozed to a later day: out of Today; a snooze ending within 3 days shows under "Due in the next 3 days". The brief is Today minus what was reviewed today (Next, or snoozed). The phone counts the same way (owner decisions 2026-11-23). **Added today** (owner decision 2026-12-01): a new entry that is still in the Inbox, open, with no follow-up and no snooze shows in Today and the brief on the day it was made, as its own group right after "Due today and overdue". A date, a snooze, Next, Done or Delete takes it out; editing the text does not. Tomorrow it is no longer "added today" (it stays in Review as before). On the phone it covers the phone's own lines. **Counters**: the sidebar buttons read "Morning brief (N)" (entries in the brief right now, minus what was sent on with Next) and "End of day (N)" (done entries not celebrated yet); no number at 0. Both ignore the list filters and refresh with the other list counts.
- On the PC, the brief is a smart list in the normal list view (N45): search, sort, tag and people filters, the same rows with tags. It opens with the first entry selected.
- Working through it is a triage queue: snooze, Done, Delete or "Reviewed, next item" takes the entry out of the brief and selects the next one. Editing keeps it there. Next asks no reason; the entry comes back tomorrow if it still needs attention, and an overdue one stays marked late in the other lists.

- On Pocket (PF9), the same task set is a card deck. After 5:00 an idle foreground open offers Yes now, Not today, In 1 hour; menu Brief always opens it. One-tap snooze or Keep advances; Done/Delete animate vertically and offer Undo. Swiping without answering keeps tasks for a skipped round. All clear uses a celebration, honoring reduced motion. Notification scheduling is PF8.

## 8. Privacy

- Private entries show blurred in every list and in search.
- Click reveals. Blurs again after 30 seconds or when the window loses focus.
- **Hide from capture** (setting, off by default): the app's windows are invisible to screenshots and screen sharing. While on, the app cannot be shown in a Teams share.

## 9. Import and phone capture

- Import plain text (one line = one entry) and CSV.
- **Drop file**: drag a file onto either window, or put it in the `inbox-drop` folder next to the exe. The app imports it into Review.
- Imports never create duplicates when run twice.
- Phone side: the Android app **TinkerBell Pocket** (`phone-capture.md`, `android-app.md`). Lines typed on the phone reach TinkerBell as QR codes the laptop camera reads. TinkerBell hands tags, people and **ToPhone** entries back the same way. QR needs no server or cloud. Optional Wi-Fi sync (SY1) transfers linked tasks and attachments directly on a local network; it is off by default. Next: linked tasks, one-way Send on each side, full editing and a card brief on the phone, attachments, widgets (`plans/pocket-full.md`).
- Android Quick Settings has an optional **New task** tile (WG1), added through the system Edit control. It opens capture with the keyboard ready on cold and warm starts, keeps a half-typed line, and asks for device unlock before opening Pocket.
- Pocket updates preserve existing tasks, descriptions and PC sync state. An unreadable saved document is kept and reported; it must never be replaced with an empty task list (PF1).
- **LLM batch** (TinkerBell and TinkerBell Pocket, not Spark): Copy prompt puts the instructions and the format on the clipboard, never anything from the app (no tags, people, entries or dates: we defend against data leaks). The person adds their material in any LLM and pastes the whole answer back without reading it. One confirmation with the count, then all entries at once, Undo for the whole batch. The answer's own tags, people, due dates and flags apply, plus chips picked at paste time (tags, people, Inbox on by default, Private, Important, due). The phone has the same chips except Inbox (the PC puts every imported open phone line in its Inbox) and reads a paste the PC's way. An unreadable `#due:` or `#every:` word does not cost the entry: the entry is made without that word, and the word is a note in the failed-lines list ("not understood: #due:eow"), one note per word (LB4b). It makes ordinary phone lines, the answer's detail lines become the line's description, and they sync to the PC like typed lines. A second paste of the same answer adds nothing. Failed lines (lines that make no entry, and the notes for left-out words) are listed on demand with a Copy fix prompt for the LLM; the list stays after leaving the screen until the next paste or Clear list. After the toast is gone, "Undo last batch" (time and count, asks first) takes back the newest batch that still has entries. A `#word` in the answer takes the spelling of an existing tag: case, spaces, dashes and underscores do not count (`#rfi`, `#RFI`, `#Project-X`, `#project_x`); a word that matches two tags, a tag with spaces and system words are left as typed. The same new tag typed two ways in one paste is one tag. Curly quotes from a chatbot read as plain quotes. On the phone it stays off the main screen: Settings, then LLM batch.
- Export to CSV: all entries, into the `export` folder next to the exe (never elsewhere). Private text is included. An export can be imported again.

### Task attachments (PC, AT1)

- Any task can hold any file. Add files, drop onto the task's Attachments area, or paste a screenshot inside its panel. Copies live in the app data folder; originals stay unchanged. No hard size limit; show a note above 25 MB.
- Lists read a paperclip count only. Image previews load explicitly and stay hidden with the private task until reveal.
- Open uses the default app; Open with uses the Windows chooser (file manager on other systems); Share selects the file in the system file manager for its Share/send actions. Temporary copies are cleared with Done, on quit, and at next start. External edits do not replace the stored original.
- Remove has Undo. Shared content stays while another task owns it. Detached files and previews stay at least 14 days after the last link is removed. Deleted tasks retain their links for Restore.
- Files and previews are sealed with a stable content key held inside the database; database protection protects that key too. Daily backups copy metadata and keys only; the live attachment store supplies retained bytes. An independent backup or move to another machine must include the complete data folder.
- Phone file controls and transfer metadata are AT2, not AT1.

## 10. Data safety

- Rotating automatic backups of the database (daily, keep last 14).
- Database stays on local disk, never in a synced folder. The optional sync file (off by default) is a separate encrypted file and may live in one (`plans/pocket-full.md`, R3).
- **Protection** (optional, off by default, Settings, Database): the database file is encrypted (SQLCipher). It opens with the Windows login (no typing) or a password asked at start. A recovery key, shown once at setup, opens it if the password is lost. Nobody can open the file without one of the three; there is no back door.
- First start on a new database asks once whether to protect it ("Not now" is the default). Switching later works both ways in Settings.
- Turning protection on deletes old unprotected backups on request; new backups of a protected database are encrypted too. Moving a protected database is not offered: turn protection off first.

## 11. Scope by version

- **v1**: capture bar, main window, tags and folders, statuses and handing off, snooze and Review list, saved views, morning brief, privacy blur and hide from capture, backups, text/CSV import and export, drop file import.
- **v1.1**: Skins: Dark and Light (V1, built). (Phone capture, TinkerBell Pocket, is already built: `phone-capture.md`.)
- **v2**: encrypted database with password or Windows login and a recovery key (V2, built).

Linux desktop packaging (PL1): portable x86_64 AppImage, manually built from a selected ref; data stays next to the image. Wayland uses a user-defined shortcut running `--spark`; GNOME tray integration needs AppIndicator. Linux has no capture hiding or Windows-login protection. Camera compatibility awaits a real-device review.

macOS desktop packaging (PL2): manually built Apple Silicon and Intel app/DMG downloads, ad-hoc signed without notarization. Data lives in TinkerBell Data beside the app. Translocated launches and unwritable destinations stop before database creation. Default shortcut: Cmd+Shift+Y; tray actions live in the menu bar. Windows login protection and autostart are unavailable. Newer capture APIs may ignore window protection. See `recipes/macos-app.md`.

## 12. Non-goals

- No multi-user, no shared data, no server. Automatic sync only as an opt-in switch on every device (Wi-Fi direct or a sync file; `plans/pocket-full.md`, R3), off by default. Coworkers may run their own copy; each copy is private with its own local database.
- No Outlook or Teams integration in v1.

## 13. Success criteria

- From hotkey to saved entry in under 3 seconds.
- App starts in under 1 second; idle memory under 150 MB.
- Runs from a fresh folder on a Windows laptop without admin rights.
- Someone looking at the screen or a screen share cannot read private entries.

## 14. Updates (offline) (owner rule, 2026-11-23)

TinkerBell never goes online to look for updates. Manual Windows, Android and iOS builds publish public prereleases at https://github.com/PeterPayn/TinkerBell/releases. About and Help point to that page; checking and installing remain manual. The app does not contact GitHub to check versions.

- **Staleness nudge (PC)**: the exe knows the day it was built. After one expected release cycle a dot shows on About; About says a newer version is probably out. "Got it" quiets it for one more cycle. A newer exe starts its own count. Cycle by build day: every 2 weeks until 24 Dec 2026, every month until 1 Mar 2027, then every 2 months.
- **Phone**: the Play Store updates the app. Each app build carries the newest PC version released at that time. The phone only remembers it; it says nothing on start-up. When data arrives from the PC (which sends its own version), the phone hints softly if its remembered version is newer ("might be out of date, check for a newer one"). Without a PC version (older PC) it says once per app version that it cannot tell and what the minimum should be. False alarms are fine, a wrong claim is not. A PC version the phone has met replaces the bundled one.
- **Sync**: the phone hands its known version to the PC. When it is newer than the running exe, the scan result says "your phone suggests TinkerBell for PC should be at least x, check that you have it", once per PC version and app version. A code in a format the reader does not know stops with "check that both are up to date", no claim about which side is older.
- **Compatibility** (owner rule, 2026-11-23): the Play Store updates the app on its own, the exe only when someone manually installs a downloaded build. So a new app must keep working with an older exe (QR formats in both directions) for at least 3 months after a PC release, or until the next two PC releases, whichever is later, unless a significant update has to break compatibility; then the break is decided on purpose and the app says the exe needs an update.
