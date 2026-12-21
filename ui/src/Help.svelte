<script lang="ts">
  import { slide } from "svelte/transition";
  import { ms } from "./lib/motion";
  // KEEP IN SYNC: change this page whenever a workflow or shortcut changes (see CLAUDE.md).
  import { onMount } from "svelte";
  import { api } from "./lib/api";

  // `topic`: the help id the help mode was pointed at ("" = no topic). `onclear` shows everything again.
  let { topic = "", onclear }: { topic?: string; onclear?: () => void } = $props();

  let hotkey = $state("Win+Y");
  onMount(() => {
    api.status().then((s) => (hotkey = s.hotkey)).catch(() => {});
  });

  const workflows = $derived([
    {
      id: "macos", cat: "App and data", title: "macOS desktop",
      steps: [
        "Download the unsigned macOS app artifact. Move TinkerBell.app out of the disk image into a writable folder before opening it. If macOS blocks it, use System Settings, Privacy & Security, Open Anyway.",
        "Tasks and backups live in TinkerBell Data beside the app. Close TinkerBell and move that folder together with the app. The default shortcut is Cmd+Shift+Y; the tray appears in the menu bar. Camera scanning asks for camera permission.",
        "Windows login protection and Start with Windows are unavailable. Capture hiding may be ignored by newer macOS recording tools; test your recorder before relying on it. The unsigned app is not notarized.",
      ],
    },
    {
      id: "attachments",
      cat: "Entries and lists",
      title: "Attach and open files",
      steps: [
        "Open a task and choose Add files under Description. Drop files into its Attachments area, or paste a screenshot anywhere in the task panel. Files are copied; the originals stay unchanged. There is no file-size limit; files above 25 MB get a size note.",
        "Lists show only a paperclip count. Preview loads a small image on demand. A private task must be revealed before its file names, previews or Open controls are available.",
        "Open uses the system default app. Open with opens its app chooser (on other systems, choose Open with in the file manager). Share opens the file manager with the file selected: right-click it and choose Share or your preferred sending app. These actions use a temporary copy. Finish in the other app, close the file, then choose Done in TinkerBell to clear the copy. Edits to that copy do not replace the attachment. Remaining copies are cleared when TinkerBell quits or next starts.",
        "Remove detaches the file from this task and offers Undo. Shared copies on other tasks stay. Detached files are retained for 14 days after the last task releases them; deleted tasks keep their files for Restore.",
        "Files and previews are sealed in data/attachments and data/thumbs. Database protection also protects their content key. Daily backups copy the database and keys, while retained attachment files stay in the data folder. Copy the whole data folder when moving TinkerBell or saving an independent backup; a database file alone does not include attachment bytes. Phone attachments are a later chunk; QR does not send files.",
      ],
    },
    {
      id: "linux",
      cat: "App and data",
      title: "Run the Linux AppImage",
      steps: [
        "Make the AppImage executable and start it from a writable folder. Keep data, backups, calendar and inbox-drop beside it when moving or upgrading. Each build name contains its version and source commit.",
        "On Wayland, bind the command \"/path/to/TinkerBell.AppImage\" --spark in your desktop shortcut settings. It opens Spark or brings the running Spark forward. GNOME needs an AppIndicator extension for the tray. Linux has no screen-capture hiding or Windows-login protection; use password protection instead.",
        "Camera QR scanning needs working GStreamer camera plugins and permission. It still needs a real-device check on Linux. FUSE may be required; APPIMAGE_EXTRACT_AND_RUN=1 is an alternative. The build targets x86_64 Ubuntu 22.04 and compatible newer systems.",
      ],
    },
    {
      id: "move",
      cat: "Entries and lists",
      title: "Move entries together",
      steps: [
        "Tick the box left of an entry (Shift+click ticks a range), or tick the box above the list for all.",
        "With entries ticked, a click anywhere on a row ticks or unticks it. The two buttons at the ends of the filter row act on all ticked entries. Point at a row, select it or tick it, and two small buttons glide in: Done on the left, Delete on the right, each for that row only. Tick rows and two tall buttons fade in at the ends of the filter row, in the same gutters as the row buttons: a check mark with \"all\" on the left, a trash can with \"all\" on the right. They act on all ticked rows and ask first. When the selected row leaves the list, the next one is selected. An entry opened from elsewhere (the Today pane, Spark, Undo) is always selected in the list: it scrolls into view, or appears on top of the list, with a pin and a soft glow, when the list does not show it. It leaves again once you select something else. A status can also be set in the entry panel, or by dragging (below) for several. Any change to more than one entry (status, Delete, Restore, moving to a tag, adding a person) asks first and says how many entries change. You can also drag one entry, or any ticked one, onto a Status (Open, Waiting, Done, Deleted), a tag or a person in the sidebar. Drag a tag or a person onto another one to put it before it (upper half) or after it (lower half).",
        "Dropping on a tag takes the entries out of the tag you are viewing. A person is added. Undo stays for 8 seconds.",
        "+ New entry adds one in the list. Under the field sit chips, like on Spark: tags, people, Private, Important and the due date. The tags and people you filter by start switched on. Click a chip to switch it on or off; +N opens all tags or people. Typing works like Spark too: #tag, +Name, -Name, #important, #due:fri, #every:monday. A typed tag or person lights its chip. Tags, people and Private stay on for the next entry until you click them off or close the row; the due date and Important go with one entry. The text lifts into a card, collects its tags and settles at the top while existing entries glide down. Leaving capture or changing the list, filter or sort restores normal order with smooth row movement. Esc drops what you typed (it turns red and falls away); Esc on an empty line, or the ✕ at the end of the field (it opens to \"Cancel and close\" when you point at it), closes the row.",
      ],
    },
    {
      id: "settings",
      cat: "App and data",
      title: "Change a setting",
      steps: [
        "Click Settings in the sidebar. Every change applies at once; there is no Save button.",
        "A Reset link appears next to a setting you changed. It puts the original value back.",
        `To change the hotkey (now ${hotkey}), click it and press the new keys. Hold Ctrl, Alt, Shift or Win with a letter, number or F-key. If Windows refuses the keys, the old hotkey stays.`,
        "Choose System, Light or Dark under Look. System follows Windows; changes apply to TinkerBell and Spark at once.",
        "Reminder times, screen-capture hiding, holidays and the database file (location, import, export) are here too.",
        "\"Done on the right\" swaps the row buttons: Done (or Reinstate) on the right, Delete on the left.",
      ],
    },
    {
      id: "capture",
      cat: "Capture on Spark",
      title: "Capture a thought",
      steps: [
        `Press ${hotkey} anywhere. Spark, the bar at the bottom, takes focus.`,
        "Type the thought and press Enter. It is saved and the bar stays ready for the next one.",
        "Spark is wide and flat: a thin grip on top, the chips in one line, then the field; the window buttons sit in the top-right corner, half up beside the grip and the chips. Drag its edges to resize it; Spark remembers the size you chose. Pull it taller and the line becomes a multi-line field: Enter saves, Shift+Enter adds a line. The first line is the title, the rest becomes the description (greyer); tags and people typed there still apply to the whole entry. Make it shorter again and it is a single line. Tags and people that do not fit fold into +N; click it to open a list of all tags (or all people) above the line. Click an item to switch it on or off. Esc, a click outside, or a second click on +N closes the list. The buttons sit top right in Spark and TinkerBell. Pin (Spark only): the needle keeps Spark on top of other windows; click it to let other windows cover Spark, click again to pin it back. It is remembered. Eye: hides that window from screenshots, screen recordings and Teams sharing (it shows black there); a crossed eye means hidden. Each window has its own eye, and it is remembered. Hand-over (the TinkerBell icon in Spark): Spark calls TinkerBell (full view, Spark hides into the tray); TinkerBell hands over to Spark (TinkerBell minimizes, its taskbar button stays). Minimize: Spark hides into the tray, TinkerBell goes to the taskbar. Close closes only that window; closing Spark also removes its tray icon. The hotkey brings Spark back, and so does Hand-over in TinkerBell. If TinkerBell is open and Spark is closed, the hotkey opens Spark again. The app ends when both are closed; tray menu Quit ends it at once. After that no file of TinkerBell is in use, so the whole folder can be moved.",
        "In a narrow TinkerBell window an open entry fills the window: Close brings the list back with your search and filters intact. When it is very narrow, the ☰ button opens the sidebar.",
        "Esc drops the line: the text turns red, falls and fades. Esc on an empty line hands focus back to the app you came from. If Spark was hidden or minimized when you pressed the hotkey, Esc puts it away again.",
        "Short messages (a dropped file, a failed save) fade in at the right end of the line for a few seconds; your next key press clears them. A problem that stays (the hotkey could not be registered, a startup note) shows as a ⚠ chip next to the due count. Point at it for the full text; click it to open Settings.",
        "Up and Down walk through your newest entries. Change the text and press Enter to save the fix. A private entry stays blurred until you press Enter, Backspace or Space; that key press only unblurs.",
      ],
    },
    {
      id: "smart",
      cat: "Capture on Spark",
      title: "Tag, Private, Important and Review on Spark",
      steps: [
        "Click a tag chip to use it. Chosen tags stay on for the next entries until you click them off. The row shows up to 8 tags: the ones that are on, then the latest used, then the most used. The arrow at its end lists all tags, with a filter, and can create a new one.",
        "Type #name in the line for a tag on this one entry only. After a space it appears selected in the chip row and is applied when you press Enter. Selected chips take priority over popular unselected chips, and tiles glide when their positions change. A chip that was off stays off afterwards; one that was on stays on. Tab completes a name. A new name creates a new tag. When you press space after a word, it takes the casing of the tag or person it names (#PROJ1 becomes #Proj1, +ivan becomes +Ivan, #IMPORTANT becomes #important); a new name stays as typed.",
        "Private and Important are smart tags, on the left of the row. Private blurs the entry in every list and stays on until clicked off. Important is for the next entry only: once it is due, it goes to the top of the lists. The ▾ button next to them opens Review (keeps an entry in Review until clicked off) and the due dates. It lights up while one of them is set.",
        "A due date set from the Due ▾ list is for the next entry only: pick Due today, Due tomorrow or Due Monday, and pick it again to clear it. Or type #due:fri, #due:tomorrow, #due:2026-11-25, #due:2w (in two weeks), #due:3d, #due:1m, #due:nextfri (Friday of next week) or #due:nextweek (next Monday). #inbox, #private and #important work in the line too, for that one entry. When you press space after a #tag or +name, it turns into a coloured tag in the line; Backspace turns it back into plain text.",
        "An entry without any tag goes to Review by itself.",
      ],
    },
    {
      id: "views",
      cat: "Entries and lists",
      title: "Saved views",
      steps: [
        "A view is a named filter: a status plus the tags, people and folders you picked. Set the filters you want, then click + Save current filters in the Views section of the sidebar and type a name. Enter saves.",
        "Click a view to apply it. It replaces the current status and filters, and it stays lit as long as the filters match it exactly.",
        "The pencil ✎ on a view turns the row into a name field. Enter or a click outside saves a new name. ⟳ replaces what the view remembers with the filters that are on now. The bin deletes it, with an Undo. A tag, person or folder that was deleted drops out of the view by itself.",
      ],
    },
    {
      id: "persons",
      cat: "Tags and people",
      title: "People on Spark",
      steps: [
        "Type +Name in the line to link a person to this one entry. A name with spaces goes in quotes: +\"Anna Meier\". Prediction starts at the +, Tab fills the top match, Enter saves. A new name creates a new person on the spot. The name stays in the text, without the +.",
        "The person chips sit right of the tags. Click one to keep that person on for the next entries. The row shows the people that are on, then the ones you typed, then the most recent. A typed +Name never turns a chip on for later entries.",
        "Type -Name to switch an active person off for this one entry. It disappears from the text; the chip stays on for the next entry.",
      ],
    },
    {
      id: "sort",
      cat: "Entries and lists",
      title: "Sort and work through entries",
      steps: [
        "Review holds what is not sorted yet. Open the entry, fix its tags, set a due date, then click \"Reviewed, next item\". The entry fades out and the next one opens, so you can work through Review with few clicks.",
        "Private, Review and Important sit at the top of an open entry as tags. Click one to switch it on or off.",
        "Open an entry to edit its text, description, tags and links. Changes save by themselves.",
        "Done closes an entry; Reopen brings it back. An entry you will not do: Delete it. Delete is soft: use Undo, or Restore from the Deleted list. Changing the status, snooze, tags or people of one entry also shows an Undo for 8 seconds; Ctrl+Z reaches further back.",
        "Click a tag in the sidebar to filter by it alone; this drops any other tag or person selection, and the status stays. A second click on it clears the filter. The numbers next to tags and people count the entries of the selected status. Ctrl+click adds a tag to the selection or removes it from it. Several tags narrow the list. The + in the Tags header opens a menu with + Tag and + Folder; the caret opens or closes a folder, click its name to filter by any of its tags (Ctrl+click adds it to the other filters), drag a tag onto it to file it, and the pencil renames or deletes it (the tags stay, back at the top, with Undo). In the detail panel the tag row works like Spark: common tags as chips, a click switches one on or off, +N opens all tags. Or type in \"Add tag…\": matches drop down under the field (Up/Down to pick, Enter takes it, Tab fills the field, Esc closes). A system word sets its system tag instead of making a tag: important, private, review, due:fri, every:monday.",
        "People on the left list everyone you have used. Click one to filter by it alone (this also drops any selected tags); Ctrl+click adds it to or removes it from the selection. It combines with tags. People are a flat list, not part of the tag tree. The + at the right end of the People header adds a person. The pencil ✎ turns the row into a name field with delete and close in the line; Enter or a click outside saves the new name. Delete has an Undo. On a private entry the list does not show the person.",
        "In the detail panel the People row works like Spark: the most common people are chips, a click switches one on or off, +N opens the full list, and you can still type a name: matches drop down under the field (Up/Down to pick, Tab fills the field, Enter saves, a new name makes a new person).",
        "Folders group people: the + in the People header opens a menu with + Person and + Folder. The caret opens or closes a folder; click its name to filter by any of its people (Ctrl+click adds it to the other filters); the number is how many entries carry one of its people. Drag a person onto a folder to file it, or between rows to put it where that row is. The pencil renames or deletes the folder; deleting keeps the people, they go back to the top. The eye on a folder hides it together with its people; the eye in the header lists hidden ones again. Tag folders work the same way.",
      ],
    },
    {
      id: "tags",
      cat: "Tags and people",
      title: "Tags",
      steps: [
        "Tags on the left is your list of tags. Click the + at the right end of the Tags header: a small name field opens, type the name and press Enter. System words (important, private, review, inbox, due:…, every:…) are not tag names: use their chips instead.",
        "Click the pencil ✎ next to a tag: its row turns into a name field with color, pin, delete and close right in the line. Enter or a click outside the row saves the change; Esc drops it.",
        "Delete tag has an Undo. Pinned tags come first on Spark.",
        "Hide: hover a tag or person and click the eye left of its dot. After 2 seconds it fades away; click the struck eye before that to keep it. The eye left of the + in the header lists hidden ones again (muted); click their struck eye to bring them back. Hidden tags and people are not offered on Spark (chips, +N, or while you type), but typing them still works. On the phone they are left out of the lists too; the All tags and All people lists have a Show hidden button.",
      ],
    },
    {
      id: "autostart",
      cat: "App and data",
      title: "Start with Windows",
      steps: ["Autostart in Settings starts TinkerBell with Windows. Only Spark opens, in the tray."],
    },
    {
      id: "handoff",
      cat: "Reminders and dates",
      title: "Hand off and follow up",
      steps: [
        "Type a name under Hand off. The entry becomes Waiting and shows the name.",
        "Set a follow-up date. When it comes, the entry shows up in Review.",
        "Take back returns it to Open.",
      ],
    },
    {
      id: "reminders",
      cat: "Reminders and dates",
      title: "Reminders and Review",
      steps: [
        "Spark shows a label with how many entries are due. It is only a label: manage the entries in TinkerBell (the Today pane, Review).",
        "The Today pane on the right shows what is due today and soon, with each entry's tags and people. Drag the line between the list and the pane to make the pane wider or narrower, or focus it and use the arrow keys; double-click it to reset. The width stays as you left it, also after a restart.",
        "The small funnel button at the top right of Today shows the same entries as the list: hover it to see its name \"Apply filter\". It removes earlier filters and the search and sorts by Due, like Today. Pick a sort again to re-sort; a tag or person you click afterwards narrows it.",
        "Sort by has five choices: Created, Modified, Status, Tag and Due. Due puts the soonest due date first (the snooze time if there is no due date), then the last change. The menu opens on hover and stays open while the pointer is on it.",
        "An Important entry has a big ! in front of its text, in every list and on the phone.",
        "Snooze: the option closest to the saved time is lit, and it can change on later days (In 3 working days becomes Tomorrow morning). Choices: Later today, Tomorrow morning, In 3 working days, Next Monday, a date, or Don't remind me. The timed choices skip Saturday and Sunday; a date you pick is kept as picked. When the snooze date is a public holiday, a hint offers the day before or after; ignore it and the date stays.",
        "The Review lists unsorted entries, entries whose date has come, ended snoozes, and old open or waiting entries.",
      ],
    },
    {
      id: "repeat",
      cat: "Reminders and dates",
      title: "Repeating entries",
      steps: [
        "Type #every:day, #every:weekdays, #every:mon (any weekday) or #every:month in the line, or use Repeat in the detail panel. On Spark the Due ▾ button lights up and its list shows the repeat; click it there to take it out again.",
        "The schedule is fixed. A new copy comes on each date, whether or not the last one is closed. After a long break you get one copy, not a pile.",
        "When two copies are open, Review asks: Pause this schedule? Ignoring it keeps the schedule running. Resume is in the detail panel.",
        "Choosing Does not repeat ends the schedule. Existing copies stay.",
      ],
    },
    {
      id: "calendar",
      cat: "Reminders and dates",
      title: "Add to calendar",
      steps: [
        "In the detail panel, click the Add to calendar button, pick date, time and length, then Open in calendar.",
        "Your calendar app opens the event (in Outlook: Save & Close). Private entries are not sent.",
      ],
    },
    {
      id: "eod",
      cat: "Reminders and dates",
      title: "End of day",
      steps: [
        "Click End of day in the list on the left. Everything you finished since the last time is celebrated, one by one. The number beside it is how many finished entries are waiting to be celebrated.",
        "Each finished entry is celebrated once. Private entries show as Private item. Deleted entries are not celebrated.",
        "Click the list to show everything at once. Esc closes.",
      ],
    },
    {
      id: "brief",
      cat: "Reminders and dates",
      title: "Morning brief",
      steps: [
        "The first time you open Spark after 5:00, it asks: Morning brief now? The question slides out above Spark and slides back in when you answer. Nothing to show: no question.",
        "Yes opens this window on the brief: due today, added today (new entries without a date yet), due soon, and sitting untouched. A task you add later in the day shows under Added today until you give it a date, snooze it, or send it on.",
        "The number beside Morning brief in the list on the left is how many entries are waiting in the brief. Reviewing one with Next, or planning it, lowers the number. No number: nothing waits.",
        "Not today skips it. Snooze asks again later. Opening the brief in TinkerBell counts as doing it: Spark does not ask again that day.",
        "The brief is a list like any other: search, sort, tag and people filters all work on it. It opens clean, with all filters and the search removed and the first entry selected. A tag or person you click afterwards narrows the brief.",
        "Work through it: snooze, Done, Delete or \"Reviewed, next item\" takes the entry out of the brief and selects the next one. Editing text or tags keeps it there.",
        "On TinkerBell Pocket, Brief is a card deck: swipe right for next, left for previous. Snooze, Pick a date or Keep answers once and moves on. Done and Delete offer Undo. Undo reopens the brief above an open task editor; closing it returns to editing. Skipped tasks get another round; All clear celebrates. After 5:00 the phone asks Brief now?, with Not today and In 1 hour choices.",
        "Next asks no reason. The entry comes back tomorrow if it still needs you; an overdue one stays marked late in the other lists.",
      ],
    },
    {
      id: "pin",
      cat: "Capture on Spark",
      title: "Pin: keep Spark on top",
      steps: [
        "The needle at the top right of Spark keeps it on top of other windows.",
        "Click it to let other windows cover Spark. Click again to pin it back. TinkerBell remembers the choice.",
      ],
    },
    {
      id: "splitter",
      cat: "Entries and lists",
      title: "Divider between list and entry panel",
      steps: [
        "Drag the thin divider to make the entry panel wider or narrower. TinkerBell remembers the width.",
        "Double-click the divider to go back to the default width. With the divider focused, the arrow keys move it.",
      ],
    },
    {
      id: "private",
      cat: "Entries and lists",
      title: "Private entries",
      steps: [
        "A private entry is blurred in lists and search results.",
        "Click it to reveal. It blurs again after 30 seconds or when the window loses focus.",
      ],
    },
    {
      id: "database",
      cat: "App and data",
      title: "Database file",
      steps: [
        "Database is the last block in Settings. It shows where your data lives, and lets you pick another file.",
        "Open another uses an existing TinkerBell database. Create new starts an empty one.",
        "Move to copies the database, checks the copy and switches to it. The old file stays; delete it yourself.",
        "Protection (also in Database) encrypts the file. Choose the Windows login (nothing to type) or a password. TinkerBell shows a recovery key once: print it or save it. If you forget the password, the recovery key opens the database. Without both, nobody can open it, not even us.",
        "If the file cannot be found at start (a USB stick that is not plugged in), TinkerBell asks you to choose or create one. It never starts a new empty database in silence.",
      ],
    },
    {
      id: "wifi-sync",
      cat: "App and data",
      title: "Wi-Fi sync",
      steps: [
        "Wi-Fi sync in Settings is optional and off by default. Turn it on separately on the PC and in Pocket.",
        "On the PC, Show pairing QR. In Pocket Settings, Scan pairing QR, then confirm the PC name. The secret code expires in five minutes; keep it private.",
        "Linked tasks, including private tasks, and attachments travel encrypted directly on the same local network. Nothing goes to an internet service. Tasks marked ToPhone join the linked set; other PC tasks stay on the PC.",
        "Sync runs when Pocket opens. Sync now on either device starts another round while Pocket is open. PC changes also sync when its main window is opened. Existing Decide controls handle real field conflicts.",
        "Turning off forgets pairing keys on that device. A reachable PC is notified when the phone turns off; an offline device may retain an unusable old key until paired again.",
        "Guest and company Wi-Fi can isolate devices. If not reachable, use QR. Windows may ask to allow access on private networks; iPhone asks for local network access.",
      ],
    },
    {
      id: "sync-file",
      cat: "App and data",
      title: "Sync file",
      steps: [
        "Sync file is the block under Database in Settings. It is off until you turn it on; nothing is written before that.",
        "Type the full path of one file, for example in a folder your cloud app syncs, and a sync code. Use the same code on every device. Turn on makes the file and syncs once.",
        "Sync now reads what the other devices wrote and writes this device's part. Tasks tagged ToPhone travel the same way as with Send to phone, with no receipt questions.",
        "On the phone, Settings, Sync file opens the file, takes it in and saves it again: save it over the old one.",
        "Each device only rewrites its own part, sealed with the code. A device with another code is skipped. If the cloud app undoes a write, the next Sync now writes it again. Copies the cloud app makes after a clash (\"conflict\" in the name) are merged and removed.",
        "If the cloud app has not downloaded the file, mark it as available offline in the cloud app. Turn off stops syncing and keeps the file.",
      ],
    },
    {
      id: "about",
      cat: "App and data",
      title: "About",
      steps: [
        "About in the top row opens a full screen with the version, who made TinkerBell, the database file and the open source licences.",
        "A dot on About means a newer version is probably out. Check public prereleases manually at https://github.com/PeterPayn/TinkerBell/releases. TinkerBell does not check online. Got it hides the dot until the next expected release.",
        "One TinkerBell runs at a time. Start a new version while the old one runs, and TinkerBell says where the running one is: close it (X on both windows), then start the new one again.",
      ],
    },
    {
      id: "batch",
      cat: "Entries and lists",
      title: "Many entries at once from an LLM (LLM batch)",
      steps: [
        "Click LLM batch next to + New entry. Optionally type what you want, e.g. only my action items, then click Copy prompt.",
        "Paste the prompt into any LLM and add your material after it: meeting notes, an email, a list. The prompt holds only the format, nothing from TinkerBell.",
        "Copy the whole answer and paste it into the box. You do not need to read it: text around the block is ignored. The line under the box counts what was found.",
        "Pick chips that go on every entry: tags, people, Inbox, Private, Important, a due date. Tags, people and dates written in the answer come on top; an entry's own due date wins.",
        "Click Create and confirm. Undo takes the whole batch back for 8 seconds (or Ctrl+Z). Later, the Undo last batch button on the same screen does it again: it shows the time and count and asks first. Pasting the same answer again skips what is already there.",
        "A line that made no entry, or a #due: or #every: word that was left out (the entry is still made), shows as not understood. Click Show what did not work, then Copy fix prompt, give it to the LLM and paste its answer here again. The list stays when you leave the screen, until the next paste or Clear list.",
        "On TinkerBell Pocket the same flow is under Settings, then LLM batch. Its entries reach the PC with the usual Send to PC.",
      ],
    },
    {
      id: "phone",
      cat: "App and data",
      title: "Capture on the phone (TinkerBell Pocket)",
      steps: [
        "Open TinkerBell Pocket on your phone and type lines the same way as in Spark: #tag, +person, #due:fri. Enter saves a line.",
        "On Android, pull down Quick Settings, open its Edit control and add New task from TinkerBell Pocket. Tap the tile to open capture with the keyboard ready. A half-typed line is kept. If the phone is locked, unlock it first.",
        "On iPhone, press and hold the app icon for New task, Brief and Today. Add Quick capture, Today or Brief from the home-screen widget gallery. Today can tick Done on iOS 17 or later; ticks reach Pocket when it next opens. Open Pocket daily to refresh widget counts. Private titles stay hidden. Widgets need the same App Group in the app and extension signing profiles.",
        "Pocket updates keep existing tasks, descriptions and PC sync state. If saved tasks cannot be read, Pocket keeps the saved data and reports the problem instead of clearing the list.",
        "Both sides send one way, whenever you like. Send to phone and Send to PC each carry what is new and tell the other side what they hold. After the first exchange there is no \"did it work?\" question: just click Close. The Phone screen shows the last sent and last received time. If a task changed on both sides, a Decide window lets you keep yours or take the other. If the phone is far behind, a hint says A transfer back would help; dismiss it or tap Get from PC. The Phone screen lists what the next Send to phone carries. Tasks you got from the phone in an older transfer join the link after the phone's next Send to PC. The phone mark shows how a task stands: circular arrows mean in sync, a gold mark means a change here waits for the next Send to phone, and an arrow to the phone means the phone keeps its own changes (a setting on the phone) while yours still arrive. Put on phone and Remove from phone in a task's detail decide whether it travels at all; a task made on the phone that you remove stays off. Entries on the phone show a small phone mark, the On phone chip filters to them, and Remove from phone in a task's detail takes it off. The steps below describe an older phone or exe, which still use the confirm question.",
        "At the laptop, tap Send to PC on the phone. It shows a QR code, or several in a row.",
        "Open the Phone tab, click Scan phone entries and hold the phone up to the webcam. The camera shows on the Phone screen. When it is done, a big green Received box shows how many lines and tasks arrived, with the new tasks listed below. A red Incomplete box means something was left out. On the phone, answer Yes only after green; after red, answer Not yet. Show in Tasks lists them by the tag FromPhone. The bar fills, then the lines land in your Review, tagged FromPhone, with the time you typed them. Review them, then remove the tag.",
        "TinkerBell says how many lines were imported. The phone asks whether it worked. Say yes. The lines stay on the phone, so a later change on either side syncs again. Scanning the same lines again adds nothing twice. If a task changed on both the laptop and the phone, a Decide window opens: click the version to keep, or use Keep all PC, Keep all latest or Keep all phone. Abort offers to stop the whole transfer or only the tasks you did not decide. On the phone answer Not yet if you aborted.",
        "To the phone: tag entries ToPhone (type #tophone in Spark or pick the tag). Open the Phone tab and click Send to phone. Every open task with the ToPhone tag goes. To try it, click Create test task for phone transfer on the Phone tab: it adds a small test task with the tag. The codes show on the Phone screen with the number of entries. The phone shows a big green Received with the same number when it has everything. TinkerBell shows codes with your tag and person names and the tagged entries.",
        "On the phone tap Get from PC and point the camera at the codes. Your tags and people then appear as suggestions while you type # or +, and the entries join your phone's list (a small label says Phone or Laptop).",
        "Back at the laptop, click Done. TinkerBell asks whether the phone got the entries: keep them here (the ToPhone tag stays, and they go out again next time; the phone ignores a copy that is not newer) or delete them here (they go to Deleted). Not yet leaves them tagged.",
        "The laptop is the master copy. When you scan the phone and its tags, people or ToPhone entries are older than the laptop's, or you chose Keep PC, the result says the phone is out of date. Click Send to phone and tap Get from PC again.",
        "Lines you sent from the phone and then changed here (done, deleted, edited) keep the FromPhone tag. The next Send to phone carries them back: the phone asks whether to update them. Where both sides changed, the newer change wins; the phone shows which side that is before you confirm.",
        "The phone has one list. Tick any row, phone-made or from the laptop. Open (open and waiting), Waiting, Done and All switch what shows; Search finds text in every row; Filter narrows by source, tag (phone-made lines), due and importance. Each row shows its due time in plain words (the follow-up date, else the snooze time); the status dot is blue for Waiting, green for Done and empty for Open. Everything ticked travels back in one Send to PC: phone-made lines arrive here already done (tag FromPhone, not in Review, with the time you ticked them) and laptop entries are marked done here. The phone asks once whether it worked. On yes, everything it sent leaves the phone; laptop entries you did not tick stay. If you want a phone-made task on the phone again, tag it ToPhone here and send it.",
        "On a laptop entry the ⋯ button offers Mark done, Edit text, Waiting, Important, a snooze time (Later today, Tomorrow morning, In 3 working days, Next Monday, or clear it) and Delete task. To finish a row fast: swipe it to the right, tap its box, or open it and tap Mark done. Swipe left to delete it: the row goes grey and Undo is offered. It stays a moment, struck through, with an Undo, then fades out. These changes, the edited text and a deleted task travel back with the next Send to PC and are applied here, like ticks (a deleted task goes to Deleted here, restorable, and leaves the phone once the laptop has it). Phone-made lines get Important by typing #important. Entries ticked off on the phone travel back with the next Send to PC and are marked done here. Private entries stay on the PC unless you turn on Send private entries to the phone in Settings.",
        "On the phone, tap any task, made here or on the PC: the same editor changes title, description, status, Important, Private, Review, tags, people, due and snooze dates, repeat and hand-off. Handing off sets Waiting. Quick changes offer Undo. Repeat can pause or resume and asks after two open copies; PC-owned schedules create their copies on the PC. Add to calendar shares an .ics file with date, time and duration; private tasks cannot be exported. Full-field sync requires the newer sync engine; older formats carry only supported fields. The ☰ menu lists Open, Waiting, Done, Deleted, All, Important and every tag, and holds Send to PC, Get from PC, Settings (dark or light, celebration, vibration, start list), Help and About. A task deleted on the phone goes to Deleted on the laptop after the next transfer.",
      ],
    },
    {
      id: "importexport",
      cat: "App and data",
      title: "Import and export",
      steps: [
        "Import takes .txt (one line is one entry) and .csv. Drag a file onto either window, or put it in the inbox-drop folder next to the exe.",
        "The Import and Export CSV buttons are in the Database block of Settings. Importing the same file twice makes no duplicates.",
        "Export saves all entries as CSV in the export folder next to the exe. Private text is included.",
      ],
    },
    {
      id: "help",
      cat: "App and data",
      title: "Find help",
      steps: [
        "Help is sorted into groups that start closed. Click a group to open it.",
        "Type in the filter box on top: groups with a match open by themselves and show only what matches.",
        "Show the welcome tour again, next to the filter box, replays the first-start tour. It also says whether your to-dos are encrypted; Settings, Database changes that.",
        "The yellow ? in the top right of TinkerBell and of Spark starts help mode. The cursor becomes a question mark and things that have help glow when you point at them. Click one to see only its help; from Spark this opens TinkerBell on that help. Esc or the ? again ends the mode.",
        "If what you click has no help yet, a small box asks what it should explain (in Spark the normal text line asks it). Saving it adds an entry to your Review, tagged help-request, that says to contact the developer about what you wrote and what you clicked.",
      ],
    },
  ]);

  const spark = $derived([
    [hotkey, "Open Spark from anywhere"],
    ["Enter", "Save the entry"],
    ["Up / Down", "Walk through recent entries; the chips show that entry's tags and flags, and a click on a chip changes that entry"],
    ["#name", "Add a tag. Tab picks the top match"],
    ["#important", "Important: goes to the top of the lists once due"],
    ["#due:fri", "Follow-up date for this entry (today, tomorrow, a weekday, nextfri, nextweek, 3d, 2w, 1m, YYYY-MM-DD)"],
    ["#every:mon", "Repeat this entry (day, weekdays, a weekday, month)"],
    ["Esc", "Clear the line, then hand focus back"],
  ]);
  const main = [
    ["/ or Ctrl+F", "Search. A word finds text and tag names; #word finds tags only. The term shows as a chip you can click away"],
    ["Up / Down", "Select the previous or next entry"],
    ["Delete", "Delete the selected entry. Undo stays for 8 seconds"],
    ["Ctrl+Z", "Undo the last change, and again for the one before (up to 50): status, snooze, due date, flags, tags, people, delete, mass changes"],
    ["Esc", "Clear the search, then close the panel"],
    ["?", "Open this help"],
  ];

  type Item = { id: string; cat: string; title: string; steps?: string[]; keys?: string[][] };
  const items = $derived<Item[]>([
    { id: "keys-spark", cat: "Shortcuts", title: "Shortcuts: Spark", keys: spark },
    { id: "keys-main", cat: "Shortcuts", title: "Shortcuts: main window", keys: main },
    ...workflows,
  ]);
  const CATS = ["Shortcuts", "Capture on Spark", "Entries and lists", "Tags and people", "Reminders and dates", "App and data"];

  let query = $state("");
  let openCats = $state<Set<string>>(new Set());
  const needle = $derived(query.trim().toLowerCase());
  const textOf = (i: Item) => [i.cat, i.title, ...(i.steps ?? []), ...(i.keys ?? []).flat()].join(" ").toLowerCase();
  const topicHit = $derived(topic !== "" && items.some((i) => i.id === topic));
  // Filtering (a typed word or a help-mode topic) opens every group that has a match.
  const filtering = $derived(needle !== "" || topicHit);
  const groups = $derived(
    CATS.map((c) => ({
      cat: c,
      list: items.filter((i) => i.cat === c && (!topicHit || i.id === topic) && (needle === "" || textOf(i).includes(needle))),
    })).filter((g) => g.list.length > 0),
  );

  function toggle(cat: string) {
    const next = new Set(openCats);
    if (next.has(cat)) next.delete(cat);
    else next.add(cat);
    openCats = next;
  }
</script>

<section class="content help" data-help="help">
  <h1 class="brief-title">Help</h1>
  <div class="help-top">
    <input class="d-input help-filter" type="search" bind:value={query} placeholder="Filter help" aria-label="Filter help" />
    <button type="button" class="chip" data-help="help" onclick={() => api.showWelcome().catch(() => {})}>Show the welcome tour again</button>
  </div>
  {#if topicHit}
    <p class="help-topic">Help for what you clicked. <button type="button" class="chip" onclick={() => onclear?.()}>Show all</button></p>
  {:else if topic}
    <p class="help-topic">There is no help text for that yet. <button type="button" class="chip" onclick={() => onclear?.()}>OK</button></p>
  {/if}

  {#each groups as g (g.cat)}
    {@const open = filtering || openCats.has(g.cat)}
    <button type="button" class="help-cat" aria-expanded={open} onclick={() => toggle(g.cat)}>
      <span class="caret" class:open>▸</span><span>{g.cat}</span><span class="count">{g.list.length}</span>
    </button>
    {#if open}
      <div class="help-cat-body" transition:slide={{ duration: filtering ? 0 : ms() }}>
        {#each g.list as w (w.id)}
          <h2 class="brief-h">{w.title}</h2>
          {#if w.keys}
            <dl class="keys">
              {#each w.keys as [k, d] (k + d)}<dt>{k}</dt><dd>{d}</dd>{/each}
            </dl>
          {:else}
            <ul class="help-steps">
              {#each w.steps ?? [] as step (step)}<li>{step}</li>{/each}
            </ul>
          {/if}
        {/each}
      </div>
    {/if}
  {:else}
    <p class="empty">Nothing found.</p>
  {/each}
</section>
