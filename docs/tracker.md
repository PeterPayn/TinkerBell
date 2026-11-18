# Chunk tracker

Statuses: Planned · In progress · Implemented (awaiting review) · Reviewed · Rejected (note).
Owner: the agent working the chunk (Claude, Codex), empty otherwise. Only the owner sets Reviewed or Rejected.
Chunk goals: `docs/architecture.md` §8.

| Chunk | Title | Status | Owner | Note |
| --- | --- | --- | --- | --- |
| S0 | Spike: CI, bar, hotkey, hide from capture | Implemented (awaiting review) | Claude | Branch `claude/s0-spike`, merged. Windows build runs in CI (exe artifact made). The owner tested Win+Y, typing, Enter, Esc: works. Still open: hide from capture, company policy, drag strip. |
| C1 | Core database | Implemented (awaiting review) | Claude | Branch `claude/c1-core-database`. Schema, migrations, entries, tags, history, search, v1 fixture. `make check` green. |
| H1 | Test harness: dev server, fixtures, screenshots | Implemented (awaiting review) | Claude | Branch `claude/h1-test-harness`. `api::dispatch`, devserver, seed, `ui/src/lib/api.ts`, Svelte bar page, `make shots`. `make check` green. |
| C2 | Capture bar | Implemented (awaiting review) | Claude | Branch `claude/c2-capture-bar`. Enter saves, Up/Down walk recent entries, Esc order, inbox auto-flag, save ghost. Chips and `#` come in C3. `make check` green. |
| C3 | Tags on the bar | Implemented (awaiting review) | Claude | Branch `claude/c3-tags-on-bar`. Chips, `#` type-ahead, inline tag create, private and inbox toggles. Core, UI and devserver checked; the Tauri crate (Spark height 196) is only built in CI. |
| C4 | Main window shell | Implemented (awaiting review) | Claude | Branch `claude/c4-main-window`. Core `browse` (list, search, sort, private text withheld), main page, tray, Main chip on Spark. Core, UI and devserver checked here; the Tauri crate (window, tray) is only built in CI. Folder tree and chips are C6. |
| I1 | Icons and taskbar | Implemented (awaiting review) | Claude | Branch `claude/i1-icons-taskbar`. Spark hidden from taskbar; exe, main window and tray use the TinkerBell icon. Windows-only: The owner checks the taskbar (one button) and the exe icon. |
| C5 | Detail panel | Implemented (awaiting review) | Claude | Branch `claude/c5-detail-panel`. Core `detail`, `hand_off`, `take_back`, Deleted list; panel with autosave fields, tags, status, hand-off, snooze, flags, history, delete with Undo, restore. Core, UI and devserver checked here; Tauri crate only built in CI. Private text stays hidden until C8. Links open via the webview: check on Windows. |
| C6 | Tag management and tree | Implemented (awaiting review) | Claude | Branch `claude/c6-tag-tree`. Core: `tag_tree` (counts, inherited color), `set_tag_color`, `restore_tag`, `browse` tag filter (AND, folder includes children). Main window: folder tree, tag editor (name, parent, color, pin, add child, delete with Undo), filter chips. Core, UI and devserver checked here; Tauri crate only built in CI. |
| C7 | Reminders, review and morning brief | Implemented (awaiting review) | Claude | Branch `claude/c7-reminders`. Core `review` (rules, brief, prompt state, goto), Review list, bar counter and due walk-through, brief prompt on the bar, brief view, thresholds in `tinkerbell.toml`. Core, UI and devserver checked here; Tauri crate only built in CI. Windows-only: the real minute timer and the first-open-after-5:00 prompt. |
| C8 | Privacy | Implemented (awaiting review) | Claude | Branch `claude/c8-privacy`. Core `reveal` (private only), click-to-reveal in list and panel, 30 s or focus-loss re-blur, search finds private text but rows stay blurred. Core, UI and devserver checked here; Tauri crate only built in CI. Windows-only: check hide-from-capture in a Teams share. |
| C9 | Import and export | Implemented (awaiting review) | Claude | Branch `claude/c9-import-export`. Core `import.rs` (text, CSV, de-dup, drop folder, CSV export), `import_file` API, Main window Import/Export buttons, drag and drop on both windows, minute timer on `inbox-drop`. Core, UI build and type check done here; Tauri crate (timer, drop, export path) only built in CI. |
| C10 | Robustness | In progress | Claude |  |
| C11 | Polish, v1.0 release | In progress | Claude |  |
