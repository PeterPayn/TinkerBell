# TinkerBell — Architecture and Implementation Plan

Companion to `docs/requirements.md`. Both docs are living documents; the working session updates them.

## 1. Stack

- **Language**: Rust (stable, 2024 edition) for the core; TypeScript + Svelte for the UI.
- **App shell**: Tauri 2. Two standalone native windows, each its own taskbar entry and icon. Uses the WebView2 engine that ships with Windows 11, but has no browser tabs, no address bar and nothing shared with Chrome or Edge sessions.
- **Skins**: plain CSS theme files (dark Windows 11 look by default), easy to restyle with ChatGPT.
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
  tinkerbell.toml (settings)
  data\tinkerbell.db
  data\backups\tinkerbell-YYYY-MM-DD.db
  data\webview\
  inbox-drop\
  skins\ (optional overrides)
```

The exe finds its own folder at start and creates missing folders. Nothing is written to the registry except the optional autostart entry (HKCU, no admin).

## 3. Crate layout (one Cargo workspace)

- `tinkerbell-core`: domain types, database, migrations, queries, review rules, import/export. No UI. Fully unit-tested.
- `tinkerbell-app`: the Tauri exe. Windows, hotkey, tray, timers, commands the UI calls. Calls `tinkerbell-core`.
- `ui/`: Svelte front end, two entry pages (bar, main). Theme in `ui/themes/*.css`.

## 4. Process model

- Resident app: starts once (optionally at login), lives in the tray, both windows preloaded and hidden, so the hotkey shows them instantly. Closing a window hides it. Two windows: **CaptureBar** and **MainWindow**.
- Single instance: a second start brings the running app to front.
- One database connection on a worker thread; the UI calls Tauri commands, which go over a channel to that thread; results come back as the command reply or as Tauri events.
- A timer every minute recomputes the due counter and checks the drop folder.

## 5. Data model

- `entry`: id, text, description, status (open/waiting/done/dropped), handed_to, follow_up_at, private, inbox, snooze_until, snooze_never, source, created_at, modified_at, closed_at, deleted_at.
- `tag`: id, name, parent_id, color, pinned, use_count, deleted_at. Unique name per parent.
- `entry_tag`: entry_id, tag_id.
- `history`: id, entry_id, at, field, old, new.
- `import_item`: source, source_key (unique pair), raw, imported_at, entry_id.
- `meta`: schema_version and app keys.
- Full-text search via SQLite FTS5 on text and description.
- Migrations: numbered SQL files embedded in the exe, run at start, backup taken before each migration.

## 6. Key behaviours

- **Review rules** live in `tinkerbell-core` as one query with settings as parameters. Same query feeds the counter, the due walk-through and the Review list.
- **Privacy blur**: CSS blur on private text plus a lock icon; reveal removes it and starts a 30-second timer; window focus loss blurs again. The real text is only sent to the UI on reveal.
- **Hide from capture**: set on both windows at start, toggled by setting.
- **Tag tree**: recursive CTE over `tag.parent_id`; folder view includes child tags.
- **Chips**: pinned tags first, then by `use_count`, max 8.
- **Drop import**: file dragged onto a window or found in `inbox-drop`. Parsed by the format adapter, written to `import_item` with a content hash as key, then moved to `inbox-drop\done`.
- **Backups**: SQLite online backup API at first start each day; keep 14.

## 6b. Updates and compatibility

Any old version must upgrade to any newer one in one step (v8 straight to v12), keeping all data and settings.

- **Update = replace the exe.** Data, settings and backups live in `data\` and `tinkerbell.toml`, never inside the exe. No installer, no update step.
- **Chained migrations**: every schema change is a numbered, forward-only migration embedded in the exe. At start the app runs every migration between the file's version and its own, in order, in one transaction. A skipped release changes nothing.
- **Backup first**: before any migration the app copies the database to `data\backups\pre-upgrade-vX.db`. On failure it rolls back, keeps the old file untouched and shows a clear message.
- **Newer data, older app**: if the database is newer than the exe (someone runs an old copy), the app opens read-only and says "update TinkerBell". It never downgrades or damages data.
- **Settings**: missing keys get defaults, unknown keys are kept untouched, renamed keys have a small mapping. A broken settings file is renamed aside, not lost.
- **Release fixtures**: each release adds a sample database of its version to `tests/fixtures/`. CI upgrades every past fixture to the current version and checks the data. A release cannot ship if any old version fails.
- **Version shown** in About and in the window title of the main window. Versions follow semantic versioning; the schema version is separate from the app version.
- **Release notes** per version in `CHANGELOG.md`, so a friend jumping v8 to v12 sees everything in between.

## 7. Risks

- Bar window focus and always-on-top quirks on Windows: covered by spike S0.
- Company policy blocking the exe or WebView2: covered by spike S0.
- Global hotkey taken by another app: hotkey is a setting.
- Memory use around 100 MB because of WebView2: accepted.

## 8. Implementation plan

Each chunk is small enough for one session and ends with something you can run. Status lives in the tracker in `CLAUDE.md`.

- **S0 Spike**: workspace, CI build, empty always-on-top bar, hotkey focus, hide-from-capture, runs on the company laptop.
- **C1 Core database**: schema, migrations, entry and tag CRUD, history, tests, upgrade test for release fixtures.
- **C2 Capture bar**: text line, Enter saves, sticky tags, Esc behaviour, Up arrow edit, inbox auto-flag.
- **C3 Tags on the bar**: 8 chips, `#` type-ahead, create tag inline, private toggle.
- **C4 Main window shell**: open from bar or tray, list of entries, sorting, text search.
- **C5 Detail panel**: edit all fields, status and handing off, history view, soft delete and restore.
- **C6 Tag management and tree**: parents, colors and inheritance, pinning, folder tree navigation, filter chips.
- **C7 Reminders, review and morning brief**: snooze options, review query, due counter on the bar, due walk-through (Done / Push back / Do now), Review list, 30-day hiding of closed items, morning brief prompt and view, settings for thresholds.
- **C8 Privacy**: blur and reveal, auto re-blur, private in search.
- **C9 Import and export**: text and CSV import, drag and drop, drop folder, de-duplication, CSV export.
- **C10 Robustness**: single instance, backups, tray icon, autostart setting, settings file, error logging to `data\tinkerbell.log`.
- **C11 Polish for v1**: default dark skin, window position memory, keyboard shortcuts pass, About with licences. Release v1.0.
- **Later**: phone producer (v1.1), skins pass (v1.1), SQLCipher password (v2), smart folders (v2).
