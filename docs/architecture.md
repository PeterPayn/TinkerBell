# TinkerBell — Architecture and Implementation Plan

Companion to `docs/requirements.md`. Both docs are living documents; the working session updates them.

Names: **Spark** is the capture bar, **TinkerBell** is the main window. Window labels and pages stay `bar` and `main` (`ui/bar.html`).

## 1. Stack

- **Language**: Rust (stable, 2024 edition) for the core; TypeScript + Svelte for the UI.
- **App shell**: Tauri 2. Two standalone native windows, each its own taskbar entry and icon. Uses the WebView2 engine that ships with Windows 11, but has no browser tabs, no address bar and nothing shared with Chrome or Edge sessions.
- **Settings**: all in the database, table `settings` (migration 002), one text row per key, loaded at startup (`Db::settings`, `set_setting`, `tinkerbell-core::prefs`). Keys: `hotkey` (default `Super+Y`), `theme` (only `dark` until skins in v1.1; old `light` and `system` values read as dark), `hide_spark` and `hide_main` (eye buttons, default off), `autostart` (off), `review_open_days` (14), `review_waiting_days` (7), `closed_hide_days` (30), `brief_hour` (5), `brief_snooze_minutes` (60), `holiday_state` (`SN`; two-letter state code), `welcome_done` (flag, off; set by the welcome popup's button), `window_state` (JSON). Bad or missing values fall back to the default. The old `tinkerbell.toml` and `data/window-state.json` are read once on the first start after the upgrade to seed an empty table (`hide_from_capture` there sets both eyes); the toml is then unused and a broken one is kept as `.broken`. The one exception is the database path: it cannot live in the database it names, so it stays in `tinkerbell.toml` next to the exe as `database` (empty: `data/tinkerbell.db`; relative to the exe's folder or absolute; written by the Database dialog). The Settings view (N14, `ui/src/Settings.svelte`) edits all of them except the database path, which has its own dialog. Number settings have ranges (`prefs::number_range`); the core refuses values outside them. Commands: `settings_view` and `set_setting` (core API, refresh the live review rules), `set_theme`, `set_hotkey` (keeps the old hotkey when the new one is refused) and `last_backup` (shell). Public holidays (`tinkerbell-core::holidays`, Germany, 16 states) are computed from fixed dates and Easter; the command `holiday_hint(date)` returns the holiday plus the nearest free working days before and after, or null.
- **Skins**: plain CSS theme files, easy to restyle with ChatGPT. Dark look per `docs/styling-spec.md` (N7).
- **Database**: SQLite via `rusqlite` with the `bundled` feature (compiled in, no DLL). v2 swaps to SQLCipher for encryption.
- **Windows features**: Tauri window options for always-on-top and hide-from-capture (`WDA_EXCLUDEFROMCAPTURE`); `windows` crate where Tauri lacks an option.
- **Global hotkey and tray**: Tauri plugin `global-shortcut` and the Tauri tray icon.
- **IDs**: ULID (sortable, unique; safe for imports).
- **Time**: `time` crate, stored as UTC ISO 8601 text.
- **CSV**: `csv` crate. **Errors**: `anyhow` in app, `thiserror` in core.
- **Build**: GitHub Actions on `windows-latest`, release build, portable exe (no installer bundle). Output: `tinkerbell.exe` artifact. WebView2 data folder set inside `data\webview` so nothing goes to AppData.

## 2. Portable layout

```
TinkerBell\
  tinkerbell.exe
  tinkerbell.toml (old settings, read once; unused after)
  data\tinkerbell.db
  data\tinkerbell.log (1 MB, then tinkerbell.log.old)
  data\backups\tinkerbell-YYYY-MM-DD.db
  data\webview\
  inbox-drop\
  skins\ (optional overrides)
```

The exe finds its own folder at start and creates missing folders.

**Database file (N6).** The `database` setting can point somewhere else, for example a second local disk or a USB stick (not a synced folder: `synced_folder` flags OneDrive, Dropbox, Google Drive and iCloud paths and the Database screen shows a quiet warning). Core `dbfile` does the work: `inspect` (missing, empty, TinkerBell, foreign), `open_existing` (refuses foreign files), `create_new` (never overwrites), `move_to` (SQLite online backup, then integrity check, schema version and row counts compared, then switch; the old file stays). A path inside the exe's folder is stored relative, so a copied portable folder keeps working. Switching swaps the `Db` inside the shared lock, writes the setting, and emits `tinkerbell-database-changed`; both windows reload. If the configured file is missing or unusable at start, a message box asks: choose a file, create a new one, or quit. The default file failing is a startup error as before. Daily backups stay in `data\backups\`; a pre-upgrade backup goes next to the opened file. Nothing is written to the registry except the optional autostart entry (HKCU, no admin).

## 3. Crate layout (one Cargo workspace)

- `tinkerbell-core`: domain types, database, migrations, queries, review rules, import/export. No UI. Fully unit-tested.
- `tinkerbell-devserver`: dev and test only (never shipped). Serves `ui/dist` and the same commands over HTTP, seeded and with a fixed clock.
- `phone/` and `android-app/`: Pocket Spark, the phone side (no Rust). `phone/` is a plain HTML/JS page; `android-app/` is a Capacitor shell that ships it inside the Android app `app.tinkerbell.pocketspark`. Built by the manual workflow `android-app` (debug APK, signed bundle with the upload key). Phone and laptop talk only through QR frames (`phone/frames.js`, `tools/frames.test.mjs`); the laptop reads them with its camera and imports through the Spark parser (`phone_import`). Details: `phone-capture.md`, `android-app.md`.
- `tinkerbell-app`: the Tauri exe. Windows, hotkey, tray, timers, commands the UI calls. Calls `tinkerbell-core`.
- `ui/`: Svelte 5 + TypeScript front end built with Vite into `ui/dist` (the exe embeds it). One HTML page per window (`bar.html` now, `main.html` in C4). Theme in `ui/themes/*.css`, imported by each page. `ui/src/lib/api.ts` is the only door to the core.

## 4. Process model

- Resident app: starts once (optionally at login), lives in the tray, both windows preloaded and hidden, so the hotkey shows them instantly. Close closes only that window; the app ends when both are closed (tray Quit ends it at once). A plain start opens only Spark; TinkerBell (built hidden) opens on request. Two windows: **CaptureBar** and **MainWindow**.
- Tray icon: left-click shows Spark; menu has Open TinkerBell, Hide Spark, Quit. Both windows carry the same button group (`WindowButtons.svelte`): hand-over, minimize, close. Hand-over: Spark hides into the tray and TinkerBell opens maximized; TinkerBell is minimized (taskbar button stays) and Spark is summoned. Minimize: Spark hides into the tray, TinkerBell goes to the taskbar. Close closes only that window; closing Spark also removes its tray icon, and the hotkey or hand-over brings it back. TinkerBell has no native frame (`decorations(false)`): a 32 px title strip with a drag region (double-click maximizes) holds the buttons. Keep the exe in one folder so a taskbar pin keeps working.
- Single instance: a second start brings the running app to front.
- Welcome popup (N24): a third small window (`welcome`, page `welcome.html`), built at start only when `Db::welcome_pending` (no entry at all and `welcome_done` unset). Its one button saves `welcome_done`, destroys the window and summons Spark. It sits outside the Spark/TinkerBell "both closed" count.
- One database connection behind a mutex; the UI calls the generic `api` Tauri command, which runs `tinkerbell-core::api::dispatch`; results come back as the command reply or as Tauri events. A worker thread with a channel comes when a command gets slow (import, backup).
- A timer every minute recomputes the due counter and checks the drop folder.

## 5. Data model

- Tags and people carry a hand-made `position` (migration 007). Lists sort by it, then by name; a trigger puts new rows last; `reorder_tag` (siblings only) and `reorder_person` move a row before or after another.
- `entry`: id, text, description, status (open/waiting/done/dropped), handed_to, follow_up_at, private, inbox, important (migration 006), snooze_until, snooze_never, source, created_at, modified_at, closed_at, deleted_at.
- `tag`: id, name, color, pinned, use_count, deleted_at, position, hidden, folder_id. Unique name (any case) among live tags. No nesting (migration 013 dropped `parent_id`).
- `folder`: id, kind (`tag` or `person`), name, position, collapsed, deleted_at. `tag.folder_id` and `person.folder_id` point at it (N33); deleting a folder is soft and clears its members.
- `entry_tag`: entry_id, tag_id.
- `person`: id, name, use_count, deleted_at. Unique name (any case) among live people. `entry_person`: entry_id, person_id (migration 005).
- `history`: id, entry_id, at, field, old, new.
- `import_item`: source, source_key (unique pair), raw, imported_at, entry_id.
- `phone_import`: phone_id (unique), entry_id, imported_at: lines already imported from Pocket Spark (migration 008).
- `person.color` (migration 009). `tag.hidden` and `person.hidden` (migration 010): out of the sidebar and off Spark's chips; typing them still works. Migration 011 removes a hand-made `review` tag (its entries land in Review).
- `meta`: schema_version and app keys.
- Full-text search via SQLite FTS5 on text and description.
- Migrations: numbered SQL files in `crates/tinkerbell-core/migrations/`, embedded in the exe, run at start, backup taken before each migration. Version lives in `meta.schema_version`.
- Dates are Unix seconds (UTC). Deleting entries and tags is soft (`deleted_at`). History rows are written by the Rust functions, not by triggers.

## 6. Key behaviours

- **Review rules** live in `tinkerbell-core::review` as one function, `review_reason(entry)`, with the thresholds in `Rules` (filled from settings at start via `Db::set_rules`). The same rule feeds the counter (`review_count`), the walk-through (`review`, with a reason per row) and Review list (`browse` with `List::Review`). Order: a follow-up date that has come (any open or waiting entry), a snooze that ran out, unchanged for too long, Review. A future snooze or "Don't remind me" hides an entry from all of it. A snooze that ended counts once: touching the entry afterwards settles it.
- **Brief**: `brief(today_end, soon_end)` groups open and waiting entries by follow-up date (due today or overdue, next 7 days) plus open entries untouched for the open threshold. The UI owns the local day, so it passes the day boundaries. The once-a-day prompt keeps `brief_done_day` and `brief_snooze_until` in `meta` (`brief_due`, `brief_answer`); it is asked from `brief_hour` on.
- **Window hand-over**: Spark says where the main window should go with `goto_set("entry:<id>" | "brief")`; the main window takes it once (`goto_take`) on start and on focus.
- **Counter refresh**: no events. The bar re-reads `review_count` every minute and on focus; the main window refreshes on focus. Simpler than events and the same for both transports.
- **Privacy blur**: CSS blur on private text plus a lock icon; reveal removes it and starts a 30-second timer (hard, no restart); window focus loss blurs again. The real text is only sent to the UI on reveal: core `reveal(id)` (private entries only), held in memory in `ui/src/lib/reveal.svelte.ts` and dropped on re-blur.
- **Hide from capture**: per window, off by default. The eye button in each window toggles it; the choice is stored in the database (keys `hide_spark`, `hide_main`) and applied at start.
- **People (N12, `person.rs`)**: flat, no tree. `find_or_create_person`, `find_persons` (prefix first), `chip_persons` (latest use), `person_counts` (`person_counts_for(list)`: only entries of that list count, see Tag tree), attach/detach (history field `person`), soft delete with `restore_person` (a restore fails if the name was taken meanwhile). `browse_with(..., person_ids)`: an entry needs every listed person; `Row.persons` is empty for private entries. `create_entry` takes `person_ids`; `detail` carries `persons`; recurring copies and CSV import/export (`persons` column) carry them. Token parsing (`+Name`, `-Name`) is UI-side in `ui/src/lib/persons.ts`, like `#tags`; the typed `+Name` becomes a person only when Enter saves.
- **Main list**: `browse(list, query, sort)` in the core. Private entries come back with placeholder text; the real text only on reveal. Search matches the real text but rows stay blurred. Done list shows closed entries of the last `closed_hide_days`; "All open" shows every entry that is not done, dropped or deleted (closed ones only when a search text is given).
- **Detail panel**: `detail(id)` returns the entry with its tags (private text withheld like the list until revealed). `hand_off(id, to, follow_up)` sets handed-to and Waiting in one step; `take_back(id)` reopens. A Deleted list shows soft-deleted entries for restore. Fields autosave on blur; snooze times are computed in the UI (`phone/snooze.js`, shared with the phone, local time, Mon–Fri aware, tested by `tools/snooze.test.mjs`).
- **Recurring entries** (`recurrence.rs`, migration 004): table `recurrence` (rule, `next_date`, `paused`, `asked`); copies are normal entries with `entry.recurrence_id`; the first copy is the entry the rule was set on, later copies are made from the newest one (text, description, tags, private). Dates are local text passed in by the UI. `run_recurrences(today)` is called by Spark every minute and by TinkerBell at start (no Windows-only code, safe from both windows). Not one transaction (entry creation has its own): copy first, then advance. `pile_ups` re-arms `asked` when fewer than two copies are open. Detail carries `schedule`.
- **Add to calendar** (`ics.rs`, app command `add_to_calendar`): the core writes the `.ics` (floating local time, CRLF, folded lines) to `calendar` next to the exe and removes files older than a day; the app opens it with `explorer` (Windows) or `xdg-open`.
- **End of day**: `end_of_day()` returns the done, not deleted, not celebrated entries (newest first, private text replaced) and sets `entry.celebrated_at` in the same step (migration 003). `set_status` clears the mark, so reopen and close again is celebrated again. UI: `ui/src/EndOfDay.svelte`, styles in `ui/themes/dark.css`.
- **Saved views**: table `saved_view` (migration 017) keeps a name and a JSON spec: status list, tag, person and folder filters. `list_views` drops members that no longer exist. Applying a view is the UI setting those filters; sort is not stored. Delete is soft (Undo).
- **Tag counts**: `tag_counts` returns every live tag with its entry count; `tag_counts_for(list)` counts only the entries of that list (`list_entry_ids`, the same predicate `browse` uses, no search). The UI passes the selected status and reloads on change. `browse` takes `tag_ids` (an entry must match every one, AND) and `tag_folder_ids` / `person_folder_ids` (a folder matches an entry that carries any tag or person inside it, OR; several folders AND). `folder_nodes(kind, list)` gives each folder with its entry count (each entry once). Undo of a tag delete is `restore_tag`.
- **Chips**: pinned tags first, then by `use_count`, max 8.
- **Import (C9, `import.rs`)**: `import_file(name, content, offset_secs)` picks the adapter by extension (`.txt`/`.md` lines, `.csv`). Each line or row is stored in `import_item` (source `import`, key = file name plus whitespace-collapsed text), so a second run of the same file, or a deleted entry, adds nothing, while a new file may repeat a line. Tagged rows are not inbox entries (like the bar). CSV: header row, columns `text` (required), `description`, `tags` (`;`), `status`, `created_at`, `private`; separator `;`, `,` or tab detected. Dates: Unix seconds, ISO 8601 `YYYY-MM-DD[ T]HH:MM[:SS]` with `Z` or `+HH:MM`, or `DD.MM.YYYY`; a time without an offset is local (`Db::set_local_offset`, passed in by the UI and the shell). Drag and drop is HTML5 in the page (`disable_drag_drop_handler`), a file picker does the same. The `inbox-drop` folder is scanned every minute by a thread in the app (files older than 2 s); files move to `done` or `failed`; the windows get the event `tinkerbell-imported`.
- **Export**: `export_csv_file` writes `export\tinkerbell-export-YYYY-MM-DD.csv` next to the exe (UTF-8 with BOM, `;`, times ISO 8601 in local time with offset such as `2026-11-20T09:00:00+01:00`, private text included, deleted entries left out). The export re-imports.
- **Backups**: SQLite online backup API at first start each day; keep 14.

## 6b. Updates and compatibility

Any old version must upgrade to any newer one in one step (v8 straight to v12), keeping all data and settings.

- **Update = replace the exe.** Data, settings and backups live in `data\`, never inside the exe. No installer, no update step.
- **Chained migrations**: every schema change is a numbered, forward-only migration embedded in the exe. At start the app runs every migration between the file's version and its own, in order, in one transaction. A skipped release changes nothing.
- **Backup first**: before any migration the app copies the database to `data\backups\pre-upgrade-vX.db`. On failure it rolls back, keeps the old file untouched and shows a clear message.
- **Newer data, older app**: if the database is newer than the exe (someone runs an old copy), the app opens read-only and says "update TinkerBell". It never downgrades or damages data.
- **Settings**: missing keys get defaults, unknown keys are kept untouched, renamed keys have a small mapping. A broken settings file is renamed aside, not lost.
- **Release fixtures**: each release adds a sample database of its version to `crates/tinkerbell-core/tests/fixtures/` (`cargo run -p tinkerbell-core --example make_fixture -- <file>`; keep its sample rows stable). CI upgrades every past fixture to the current version and checks the data. A release cannot ship if any old version fails. Add one fixture with every schema change (`v<N>.db` for migration N); the test opens every file in the folder.
- **Version shown** in About and in the window title of the main window. Versions follow semantic versioning; the schema version is separate from the app version.
- **Release notes** per version in `CHANGELOG.md`, so a friend jumping v8 to v12 sees everything in between.

## 7. Risks

- Bar window focus and always-on-top quirks on Windows: covered by spike S0.
- Company policy blocking the exe or WebView2: covered by spike S0.
- Global hotkey taken by another app: hotkey is a setting.
- Memory use around 100 MB because of WebView2: accepted.

## 7b. Testing and screenshots

Goal: an agent can run the app, test it and screenshot it without the owner. Steps: `docs/recipes/run-and-screenshot.md`.

- **One command layer, two transports** (common name: ports and adapters). All UI-to-core calls go through `tinkerbell-core::api::dispatch(name, json) -> json`. The Tauri exe exposes it as one generic command; `tinkerbell-devserver` (a workspace bin) exposes the same function as `POST /api/<name>`, and Tauri events as server-sent events (not needed: the UI polls, see Counter refresh). The UI reaches either through `ui/src/lib/api.ts`. No logic lives in a transport, so tests can call `dispatch` directly.
- **Dev server**: serves `ui/dist` on a fresh temp data folder, seeded from `crates/tinkerbell-devserver/seed.json` (tags, people and entries with ages relative to the clock, so due states are repeatable), with a settable clock (`--now`). Same input, same screenshot.
- **Screenshots**: headless Chrome (Chromium engine, same family as WebView2) through `tools/shots/shoot.py` and `tools/shots/scenarios.json`. The bar is page `/bar.html`, the main window `/main.html`.
- **Tag colors (N7)**: a tag gets a stored color when it is created, and existing uncolored tags get one on open (`palette.rs`, `assign_missing_colors`, idempotent, own colors never touched; no schema change, so no migration). Pick = palette color with the largest distance to its nearest color in use among live tags (max-min); ties go to palette order; `work`, `spec`, `home`, `ideas`, `team-meeting` take their spec color first. Children show the parent's color unless they have their own. Sort, rename, filter and restart never recolor.
- **Narrow main window (N7)**: below 1042 px an open detail replaces the list (Close returns; list, search, filters and scroll stay because the list is only hidden); below 760 px the sidebar is a drawer behind the ☰ button. `node tools/contrast.mjs` (part of `make check`) checks the token pairs.
- **Skins**: all colors are CSS variables. `ui/themes/dark.css` holds the layout and the dark palette; only Dark exists until skins (v1.1). `ui/src/lib/theme.ts` always sets `dark`.
- **Window memory**: settings row `window_state` (core `window_state`). Spark position, main window position, size, maximized. A saved frame is used only if its top-left strip is on a connected monitor; minimized parking positions are never saved.
- **About**: `ui/scripts/gen-about.mjs` writes `ui/src/lib/about.generated.json` (version, licences of shipped Rust and JS packages) before every UI build and check. Opened from the sidebar in the main window.
- **Help**: `ui/src/Help.svelte`, a sidebar view in the main window (`?` opens it). It explains the shortcuts of Spark and the main window and the main workflows. **It must be kept up to date**: every change to a workflow or a shortcut updates Help in the same change.
- **Test mode**: eye buttons off, which is the default (a protected window captures black).
- **Optional real shell on Linux**: Tauri on WebKitGTK under Xvfb (apt: `libwebkit2gtk-4.1-dev`). Proves boot and bridge; the look differs from WebView2. Decided in S0: no UI run on Linux. The libs are still needed to compile the app (`apt-get install libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev`), so `make check` works here. A boot under Xvfb is possible (`WEBKIT_DISABLE_COMPOSITING_MODE=1`) but proves little beyond T2.
- **Windows-only** (tray, hotkey, hide-from-capture, WebView2 look): The owner's laptop, or a `windows-latest` CI smoke test from S0.
- Chrome shots are close to WebView2 but not identical: fonts (no Segoe UI on Linux) shift text by a few pixels. Final look is the owner's call on Windows.

## 8. Implementation plan

Each chunk is small enough for one session and ends with something you can run. Status lives in `docs/tracker.md`.

- **S0 Spike**: workspace, CI build, empty always-on-top bar, hotkey focus, hide-from-capture, runs on the company laptop.
- **C1 Core database**: schema, migrations, entry and tag CRUD, history, tests, upgrade test for release fixtures.
- **H1 Test harness**: `api::dispatch`, `tinkerbell-devserver`, `ui/src/lib/api.ts` with both transports, seed fixture and fixed clock, `tools/shots/scenarios.json`, `tools/shots/run.sh`, `make shots`, recipe verified end to end. Ends with a screenshot of the placeholder bar page.
- **C2 Capture bar**: text line, Enter saves, sticky tags, Esc behaviour, Up arrow edit, inbox auto-flag.
- **C3 Tags on the bar**: 8 chips, `#` type-ahead, one-shot `#tags` applied on Enter, create tag inline, private toggle.
- **C4 Main window shell**: open from bar or tray, list of entries, sorting, text search.
- **I1 Icons and taskbar**: exe icon from `icons/icon.ico` (TinkerBell; `tauri-build` embeds it on Windows), main window and tray use it. Spark is hidden from the taskbar (`skip_taskbar`), so TinkerBell is the only taskbar button. Spark lives behind the hotkey and the tray; the tray icon (TinkerBell) opens the main window. `spark.ico` and `spark.png` stay as art for later use.
- **C5 Detail panel**: edit all fields, status and handing off, history view, soft delete and restore.
- **C6 Tag management**: colors, pinning, filter chips (the tree and parents were removed by N34).
- **C7 Reminders, review and morning brief**: snooze options, review query, due counter on the bar, Review merge, 30-day hiding of closed items, morning brief prompt and view, settings for thresholds.
- **C8 Privacy**: blur and reveal, auto re-blur, private in search. The hide-from-capture setting itself was built in S0.
- **C9 Import and export**: text and CSV import, drag and drop, drop folder, de-duplication, CSV export.
- **C10 Robustness**: single instance (second start opens TinkerBell), daily backup (first start of a local day, checked every minute, keep 14, SQLite online backup), tray icon (TinkerBell icon), `autostart` setting (HKCU Run entry, off by default, chip in TinkerBell), settings file (broken file kept as `tinkerbell.toml.broken`), error and panic log to `data\tinkerbell.log`, startup failures shown in a message box. Startup notes (broken settings, read-only database) show as a banner in TinkerBell.
- **C11 Polish for v1**: default dark skin, window position memory, keyboard shortcuts pass, About with licences. Release v1.0.
- **P1–P13 Pocket Spark**: phone capture, QR hand-off both ways, Android app (see `tracker.md`).
- **Later**: skins pass (v1.1), SQLCipher password (v2), smart folders (v2).
