# Plan: TinkerBell Pocket as a full app, easy sync, attachments, more platforms

Agreed with the owner on 2026-12-14. Chunks are in `docs/tracker.md` (section "Pocket full app"). Requirements first, then short notes for agents, then chunks.

## Requirements (owner, 2026-12-14)

### R1 Morning brief on the phone: a card deck
1. The first open after 5:00 asks "Brief now?": Yes now, Not today, In 1 hour. Same rule as the PC. The menu still has Brief.
2. The brief is a deck of cards. One task is one card, almost full screen. Tasks still waiting lie off screen on the left. Handled tasks lie off screen on the right. A thin edge of the neighbour cards and a "3 of 9" counter show where you are.
3. A new card always slides and fades in from the left. A handled card slides and fades out to the right. Swipe right brings the next card, swipe left the previous one. The deck stays spatially true: a card you swipe back to comes from where it went.
4. Big answer buttons on the card: Later today, Tomorrow morning, In 3 workdays, Next Monday, Pick a date, and Keep (reviewed, back tomorrow if it still needs you). One tap answers; the card leaves and the next comes in.
5. Done sits at the top of the card and Delete at the bottom. Done lifts the card up while it fades out green. Delete drops it down while it fades out red. Undo brings it back.
6. Tactile feel: the card follows the finger with a spring, snaps back below the threshold, rubber-bands at both ends, and a light haptic tick comes with every card change (a stronger one for Done and Delete). Reduced motion: plain crossfades.
7. The card shows: title, tags, people, Important "!", due and snooze in plain words, the first lines of the description, an attachment count.
8. Swiped past without an answer: the task stays in today's brief. The last card asks "2 skipped: go through them again?". After that: "All clear", with the End of day confetti.
9. Same list rules as the PC brief (needs you today, next 3 days, untouched 14 days, added today).
10. Optional daily notification at a time you pick ("Brief: 4 today"), off by default. Tapping it opens the deck.

### R2 Linked tasks and one-tap exchange
1. A task is **linked** when it was made on the phone or was ever sent to the phone. It stays linked when the ToPhone tag comes off. The link ends with "Remove from phone" on the PC, or when the task is done or deleted on both sides. Done and deleted tasks leave the phone's open lists at once and are tidied away after 30 days.
2. Every sync updates every linked task both ways: text, description, status, Important, Private, due, snooze, repeat, tags, people, handed to, and the attachment list.
3. Low friction: a change made on one side only is taken over without a question. Only a real conflict asks: both sides changed the same field to different values since the last sync, or one side deleted a task the other changed. Different fields changed on each side are both kept.
4. Each device remembers, per partner device, the last time it sent and the last time it received, and the agreed state of every linked task.
5. **Every transfer is one-way and complete on its own.** One **Send** button on each side (phone to PC, PC to phone). No round trip, no receipt, no "did it arrive?" question: real users stop after one scan, and that must be fine. Every transfer screen has Close.
6. The sender never removes or changes anything because it sent. It sends every linked change the partner has not yet shown it has (the partner says so in its own next transfer, whenever that comes). Sending the same thing twice changes nothing on the receiver. Common name: "idempotent".
7. The receiver may show one optional, dismissable hint, "A transfer back would help", only when it finds significant contradictions (for example the sender's copies of many tasks are older than its own changes, or several conflicts). The hint gives the reason in one plain line, for example "The PC has newer changes to 6 of these tasks. Send from the PC to bring the phone up to date." Otherwise it says nothing.
8. Tag, person and folder lists sync both ways by ID. A tag made on the phone arrives on the PC.
9. Deleting a linked task deletes it on the other side too (soft on the PC, restorable; Undo on the phone).
10. The PC shows a small phone mark on linked tasks and has an "On phone" filter. A status line on both sides: "<device>: last sent 09:12, last received yesterday".
11. A new phone app keeps working with an older exe for a while (it speaks the older format when the exe is older).

### R3 Optional automatic sync (secondary, off by default)
1. Two ways, both off by default, both switched on by the user on every device that takes part. The QR sync always stays.
2. **Wi-Fi direct**: devices in the same network talk directly. No internet, no server. Pairing once by scanning a QR code. Everything end-to-end encrypted with the key from the pairing. The PC listens only while the switch is on. Syncs when the app opens and on Sync. Turning it off forgets the pairing on both sides.
3. **Sync file** (common name: "bring your own storage"): each device is told where one sync file lives. On the PC a folder such as a OneDrive, Google Drive or Nextcloud folder that their desktop app keeps in sync. On the phone the system file picker, which offers the same cloud apps. TinkerBell never talks to the cloud itself. The file is encrypted with the pairing key, so the cloud sees only noise. The database itself never goes there.
4. Designed for more than one partner: PC with Android or iPhone, phone with phone, iPhone with iPhone, PC with PC. Every device has its own ID; the same sync rules run over QR, Wi-Fi and file.
5. The settings say plainly what each way does and where data goes. Attachments travel only by Wi-Fi or file, never by QR.

### R4 Pocket as a full app: two styles
1. Every task gets the same editing as on the PC, wherever it was made: text, description, Open/Waiting/Done, Important, Private, due date, snooze (presets plus date and time picker), repeat (fixed frequency, the pause question after 2 open), tags, people, handed to, calendar hand-off.
2. Due and snooze reminders as phone notifications, raised by the phone itself. On by default; permission asked the first time you set a due date or a snooze. Setting "Workdays only (Mon–Fri)".
3. Today, End of day, search, filters, sort, Done and Deleted with restore.
4. **Style setting: "Standalone" or "PC companion".** Onboarding asks it and says plainly: you can switch any time, it only changes which controls you see, never your data.
   - Standalone: full tag, person and folder management (create, rename, colour, hide, delete, folders).
   - PC companion: tags, people and folders are managed on the PC; the phone shows them but has no rename, delete, colour or folder controls. You can still make a new tag or person by typing it; it goes to the PC with the next sync.
5. Backup export and restore to a file you pick, in the PC's format.
6. Onboarding that works without a PC.
7. Long-press on the app icon: New task, Brief, Today.

### R5 Platforms
1. Linux: portable AppImage, data in a folder next to it, manual workflow.
2. macOS: TinkerBell and Spark as an unsigned app, data in a folder next to the app, manual workflow.
3. iPhone: TinkerBell Pocket stays an unsigned sideload `.ipa` (Sideloadly) until there is a paid license; new features are added to it too.
4. Known limits are fine for now and are listed in the recipes (see notes).

### R6 Attachments
1. Attach any file to any task: PDF, pictures, Office documents.
2. PC: Add button, drag and drop, Ctrl+V of a screenshot. Phone: pick a file, take a photo, Share to TinkerBell Pocket from another app (new task, or onto an open task).
3. Opening hands the file to the system's default app; "Open with" and Share too. Image previews; private tasks blur them.
4. Lightweight: files are never loaded until opened; previews are made on first view and cached; lists only show a paperclip count. No hard size limit; a note above 25 MB.
5. Files are copied into the app's own data folder and kept in backups. Encrypted when database protection is on.
6. Over QR only the name and size travel. The other side shows "Document on <device>, not synced". Wi-Fi and file sync carry the file.

### R7 Phone widgets and shortcuts (Android first)
1. Quick capture widget (one row): tap opens Pocket with the keyboard up.
2. Today widget (resizable list): tasks due today, tick to Done from the home screen, tap a task to open it.
3. Brief widget (small): "Brief: 4 today", tap opens the deck.
4. Quick Settings tile "New task" (the pull-down panel).
5. iPhone widgets come with the iPhone work (see question 9).

## Decided points (owner, 2026-12-14: all defaults taken)

1. Brief deck: waiting cards left, handled right; swipe right = next (comes in from the left), swipe left = back. [Yes]
2. Done and Delete leave the deck; swiping back skips them; Undo brings them back. [Yes]
3. PC brief stays a list (same rules), the card deck is phone only. [Yes]
4. "Workdays only" covers the brief notification and "due today" reminders; a reminder time you set yourself always rings. [Yes, on by default]
5. PC companion: hiding a tag is also a PC-only control. [Yes]
6. One side deleted, the other changed the task: ask in the Decide popup. [Yes]
7. Wi-Fi direct first, sync file after. [Yes]
8. macOS hotkey Cmd+Shift+Y (Win+Y has no Mac twin). [Yes]
9. iPhone widgets: try them with the free Apple ID (they need an "App Group"); if Apple blocks that, after the license. [Yes]
10. Order: foundation (PF1–PF3), card brief, editing and styles, notifications, attachments, widgets, Wi-Fi, sync file. Linux and macOS builds any time in a parallel session. [Yes]

## Notes for agents (short)

- **Phone data (PF1)**: one structured entry model on the phone with every PC field; phone-made lines are parsed at save (shared rules, `tools/rules-cases.json`). Migrate stored data (raw lines, laptop entries, `base`, `briefSeen`) without loss; keep a pre-migration copy for one version. Storage stays the JSON document (Preferences plus web storage); files go to the Filesystem plugin. Revisit SQLite only if lists get large.
- **Sync engine (PF2)**: random device ID and name per device; global `uid` for entries, tags, people, folders (new migration, next free number; `main` has 019). Per partner: agreed state per linked entry (`base`, extended to all fields), last sent, last received. Three-way merge per field: local equals base, take remote; remote equals base, keep local; both differ, conflict. Transfers are one-way. A message carries every linked change since the partner's last known state, plus this device's own state summary (its ack, which the partner learns only from a later transfer the other way). Without an ack the sender keeps resending; applying is idempotent. Contradiction hint: count entries whose sender `base` is older than the receiver's change, plus conflicts; hint only above a threshold. Message format is transport-free (QR frames, Wi-Fi, file). Keep reading v6/L3 and keep writing them when the partner's version row says it is older. Core stays UI-free and tested; phone logic in pure modules with JS tests, shared vectors with the core.
- **Wi-Fi (SY1)**: PC listens on a random port only while on, announces `_tinkerbell._tcp` (mDNS), and accepts only paired devices. Pairing QR: addresses, port, PC device ID, a 32-byte secret. Every message is sealed with an AEAD key from the secret (HKDF, XChaCha20-Poly1305: `chacha20poly1305` crate, `@noble/ciphers` on the phone) with counters against replay. Plain HTTP inside the network: Android network security config for local addresses, iOS `NSAllowsLocalNetworking` plus the local network permission text. Windows firewall asks once. Company Wi-Fi with client isolation will not work; the UI says "not reachable, use QR".
- **Sync file (SY2)**: one file, not a folder (iOS greys out folders of third-party cloud apps in the picker). One sealed section per device; a device rewrites only its own section and reads the others. A section counter detects a write lost to the cloud app; the device then writes again. The PC also merges `* (conflict)`-style copies it finds next to the file. Phone: Android system picker with persisted permission; iOS document picker with a bookmark. A cloud file that is not kept offline may fail to open: the error says "mark the file as available offline in your cloud app". Managed company phones may block other apps from opening their cloud files.
- **Notifications (PF8)**: `@capacitor/local-notifications`; Android 13+ asks for notifications. Inexact alarms (allowed while idle) are fine, a few minutes late is acceptable; no exact-alarm permission. Reschedule after every change and at start.
- **Attachments (AT1, AT2)**: new migration, table `attachment` (uid, entry, name, type, size, sha256, origin device, added, deleted). Files in `data/attachments/<sha256>` (same file once), previews in `data/thumbs/` on first view. A file is removed only 14 days after its last task let go of it, so every backup of the last 14 days still finds its files; backups copy only the database. With protection on: files sealed with a key from the database key; opening writes a temporary copy to `data/tmp`, wiped on close and at start. Phone: Filesystem, Camera, a file picker plugin, a file opener plugin (Android FileProvider), and a share-target intent filter.
- **Widgets (WG1, WG2)**: Kotlin `AppWidgetProvider`s in `android-app/android`. A small Capacitor plugin (`WidgetBridge`) writes a snapshot (today, brief count) to SharedPreferences after every change. Ticking Done in a widget writes to an action queue and updates the snapshot; the page applies the queue at its next start. App shortcuts in `shortcuts.xml`; the tile is a `TileService`.
- **Card brief (PF9)**: deck positions from one index, so off-screen cards keep their places; pointer events with a spring; Haptics plugin. Same brief set as now (`briefGroup` in `snooze.js`).
- **Linux (PL1)**: Tauri AppImage on an Ubuntu runner; data folder next to `$APPIMAGE`. Limits: Wayland blocks global hotkeys (add `--spark`, which the user binds as a system shortcut); the tray on GNOME needs the AppIndicator extension; no hide-from-capture; webcam scanning in WebKitGTK needs GStreamer and the media-stream setting, to be tested.
- **macOS (PL2)**: Tauri `.app` in a `.dmg` on a macOS runner (free, public repo). Unsigned: first start via System Settings, Privacy & Security, Open Anyway. Started from Downloads, macOS runs it from a hidden read-only copy ("App Translocation"): detect it and ask to move the app to Applications; data in "TinkerBell Data" next to the app. Tray becomes the menu bar icon. Camera text `NSCameraUsageDescription`. Hide-from-capture uses the window sharing setting; newer macOS capture APIs may ignore it.
- **iPhone (PL3)**: add each new plugin to `android-app/ios`; extend `docs/recipes/ios-sideload.md`.
- `/wf` gets `linux` and `mac` targets once the workflows exist (skill change proposed then).
- Every chunk updates the Help view, the Pocket help and the tours where they show it.

## PF1 implementation

Schema 2 is implemented in `phone/tasks.js`; the only saved task collection is `tasks`. Existing screen/QR access goes through `phone/task-views.js`. Migration keeps all entries, descriptions, sync baselines, brief history and pending-transfer metadata. The exact pre-migration document remains in web storage and Preferences under `pocketspark.v1.pre-pf1` throughout this schema version. No SQLite or PC schema change is needed for PF1. See architecture §6d for field units, recovery and the compatibility views; PF2 owns global IDs and the next sync format.

## PF9 implementation

`phone/brief.js` owns structured-task selection, the daily prompt and round state; `phone/brief-view.js` owns the card surface. Shared `snooze.js` keeps the PC/phone time rules aligned. Prompt answers and reviews survive reloads; answers save before animation, with rollback on failed writes and field-level Undo. The deck integrates with the existing modal/Back stack. Unit tests cover selection, prompt timing and round/Undo behavior; `make phone-test` includes gestures, restart/deferred prompts, picked dates, storage failure, dark/light 320px layouts and reduced motion. Native vibration and finger feel still need a device. Brief notification scheduling stays in PF8.

## PF4 implementation

Both origins use structured task patches through `phone/task-edit.js`, with the same full editor and native date/time pickers. Local repeats advance at open/resume and while the page is running, generate one copy after a gap, and offer the two-open-copy pause question. Imported PC schedules remain PC-owned. Calendar export uses an .ics and native app-cache sharing; browser previews download it. Private tasks cannot be exported. PF2 remains responsible for syncing fields the legacy formats cannot carry.

## SY1 implementation

Opt-in PC listener and pairing QR; native Pocket discovery, foreground sync and chunked attachments. Ordinary v7 messages retain the existing merge/Decide behavior. Pairing keys and durable directional counters are per partner; off revokes local keys. See `phone-capture.md`, Wi-Fi sync, for protocol, tests and native limits. Desktop hosts and phone clients are exposed; phone-hosted and desktop-to-desktop connections remain future work. Browser preview cannot use the native transport.

## WG1 implementation

Android Quick Settings offers New task through the system Edit control. The permission-protected TileService opens the existing capture link, unlocks first, and uses the API 34+ PendingIntent launch where required. Capture waits for foreground focus and requests the native keyboard without clearing a draft. Contract checks cover locked/unlocked API branches and cold/warm focus timing; native shade and keyboard behavior await a phone check. See `phone-capture.md` (Quick Settings tile).

## PL2 implementation

Manual `macos-build` packages Apple Silicon and Intel desktop apps as ad-hoc signed, non-notarized app ZIPs and DMGs. Application data lives in `TinkerBell Data` beside the bundle; translocated launches and unwritable roots fail visibly before database creation. New Mac databases default to Cmd+Shift+Y; tray actions use the menu bar and system hand-offs use `open`. The camera usage description is bundled. See `recipes/macos-app.md` for building, moving, limits and native review. Local launcher/package/settings checks and UI compilation passed; native macOS packaging and device behaviour remain unverified.

## PL3 implementation

The iOS SPM package includes Local Notifications alongside the existing storage, haptics, keyboard, share and status plugins. Scene-based URL routing and app-icon shortcuts open capture, Brief and Today. WidgetKit embeds Quick capture, Today and Brief; iOS 17 adds Done through App Intents. The app and extension share only a redacted snapshot and durable action queue, guarded by a file lock. The page acknowledges actions after both task storage copies save; repeats only set Done. Widgets request a refresh after midnight and ask to open Pocket for a new daily selection. App Group capabilities are available to free Apple Developer accounts in Apple's current table; real signing still depends on the sideloading tool preserving the group and extension. iPhone Share-to-Pocket and a persistent sync-file picker remain separate follow-ups. See the iOS recipe for build and device checks.

## Chunks

| Chunk | What | Needs |
|---|---|---|
| PF1 | Phone: one structured task model with all PC fields, data migration | – |
| PF2 | Sync engine: device IDs, uids, linked set, per-field three-way merge, per-partner stamps, idempotent apply, tags/people/folders by ID, deletes, old-format bridge | PF1 |
| PF3 | One-way Send on both sides, no receipt questions, optional "transfer back would help" hint, Close everywhere, status line, phone mark and "On phone" filter, Remove from phone, Decide for real conflicts only | PF2 |
| PF9 | Card brief: 5:00 prompt, deck, buttons, gestures, haptics, skipped round, All clear | PF1 |
| PF4 | Full task editing on the phone (all fields, pickers, repeat, handed to, calendar hand-off) | PF1 |
| PF5 | Standalone / PC companion style: onboarding question, setting, management controls | PF4 |
| PF6 | Phone views: Today, End of day, sort, Done and Deleted restore; long-press shortcuts | PF4 |
| PF7 | Phone backup export and restore (PC format) | PF1 |
| PF8 | Phone notifications: due, snooze, brief; workdays only | PF4 |
| AT1 | Attachments core and PC: storage, add, open, lazy previews, backups, protection | – |
| AT2 | Attachments on the phone: pick, camera, share target, open, "not synced" note over QR | AT1, PF2 |
| WG1 | Android Quick Settings tile | PF1 |
| WG2 | Android widgets: quick capture, Today with tick, brief count | PF6 |
| SY1 | Wi-Fi direct sync: pairing, encryption, discovery, attachments | PF3, AT2 |
| SY2 | Sync file: pick location, sealed per-device sections, lost-write repair | SY1 |
| PL1 | Linux AppImage workflow, portable data, `--spark`, limits in a recipe | – |
| PL2 | macOS app workflow, translocation check, data folder, limits in a recipe | – |
| PL3 | iPhone: new plugins, recipe; iOS widgets if the free account allows | PF8, WG2 |
| KS1 | Optional Ko-fi icon, coffee invitation and support link on desktop and Pocket About | UX1, UX4 |

## KS1 — optional Ko-fi support on About (owner request, 2026-12-16)

Status: Planned; claim KS1 in the tracker when implementation starts. Apply to both desktop TinkerBell and TinkerBell Pocket About pages, in both existing themes.

- Show a small Ko-fi cup/heart icon, the visible link **ko-fi.com/peterpain**, and this exact text: “This app is free. If you’d like to chip in for a coffee, you can support me on Ko-fi.”
- Destination: **https://ko-fi.com/peterpain**. Keep the invitation quiet and optional on About; do not interrupt task flows or add a paywall. All features remain free.
- Bundle a suitable official icon locally with source/licence information; no remote image loads, embedded checkout, Ko-fi SDK or analytics. Share/reuse the asset between desktop and Pocket where the packaging allows.
- Use TinkerBell's existing theme colors, geometry and typography; do not import Vor-Freude's palette or About layout. Preserve studio credits, version/build metadata, notices, privacy and existing manual-download links.
- Open the support destination through the existing desktop external-link/native Pocket browser mechanism; preserve Back/focus and report failure plainly. Accessible link name, nonduplicated decorative icon semantics, keyboard/touch access, narrow and large-text fit.
- Update desktop Help, Pocket help and any relevant welcome-tour wording with the behavior change. Validate the link destination, launch success/failure and bundled asset paths in focused checks. Follow CLAUDE.md restrictions on UI runs/screenshots and make check; do not dispatch CI for this plan change.
- Reference for the approved support treatment only: [Vor-Freude direction C](https://github.com/PeterPayn/Vorfreude/blob/main/docs/visual-directions/about-settings/chosen-c-about-settings.png). The official production icon must be sourced at implementation, not cut from the generated concept.
