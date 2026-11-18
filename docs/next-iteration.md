# TinkerBell: next iteration (N1–N6)

Status of every chunk: see `tracker.md`. Builds on I1 (Spark off the taskbar, tray icon) and C12 (Spark buttons, one-shot tags); N1–N4 extend those, they do not redo them.

## Names used in this plan

| Term | Meaning |
|---|---|
| **Spark** | Small always-on-top capture bar. |
| **TinkerBell** | Full app window. |
| **Notification area** | The small icon area at the right of the taskbar (common name: "system tray"). |
| **Topic tags** | Normal user tags (`#projectx`). |
| **Smart tags** | The non-normal tags: due date, Inbox, Private, and any future rule-based tag. Common names: "system tags" or "smart tags". This plan uses **smart tags**. |
| **Tag chip** | One clickable tag pill in the row. |
| **Capture exclusion** | Hiding a window from screenshots and screen sharing (Teams, Snipping Tool). Windows API name: `SetWindowDisplayAffinity` with `WDA_EXCLUDEFROMCAPTURE`. |

## Chunks

### N1 — Taskbar and tray presence

- TinkerBell has a normal taskbar button with the app icon.
- TinkerBell can be pinned to the taskbar and started from the pin.
- Spark has **no** taskbar button. It lives in the notification area only (tray icon).
- Starting TinkerBell from the pin also starts Spark if it is not running (one process, two windows).
- Tray icon left-click: show/focus Spark. Right-click menu: Open TinkerBell, Hide Spark, Quit.
- TinkerBell's taskbar button never disappears while the app runs, even after a hand-over (see N2).

Notes for Claude: Tauri `skipTaskbar` on the Spark window; tray via Tauri tray plugin; app-user-model ID set once so the pin survives updates of the portable exe (pin needs a stable exe path — document "keep the exe in one folder").

### N2 — Window buttons (mirrored)

Both windows get the same three-button group, top right, same order and size:

| Button | Spark | TinkerBell |
|---|---|---|
| Hand-over | "Call TinkerBell" (TinkerBell icon) | "Hand over to Spark" (Spark icon) |
| Minimize | Hide into the tray | Minimize to the taskbar |
| Close | Really close: Spark exits and its tray icon goes away | Close window (Spark keeps running) |

- Hand-over from Spark to TinkerBell: Spark hides into the tray, TinkerBell opens maximized ("full view").
- Hand-over from TinkerBell to Spark: TinkerBell is **minimized, not hidden**. Its taskbar button stays, and a click on it brings TinkerBell back with focus. Spark opens at its saved position (and is started again if it was closed).
- Quit everything via tray menu → Quit.
- Plus the eye button from N5, left of this group, in both windows.

### N3 — Spark layout: two rows only

- Row 1: tag chips + controls (eye, hand-over, minimize, close).
- Row 2: single-line entry field. Enter saves and stays open (unchanged).
- Nothing below row 2. No multiline for now.

### N4 — Tag row (Spark and TinkerBell capture field)

**Visible chips**
- Always show 8 chips.
- Fill order: (1) every currently active tag, (2) then most recently used, (3) then most used, until 8.
- Design assumption: never more than 8 active at once, so active tags always fit. If a 9th is activated anyway, the oldest-used inactive chip drops out; no wrapping, no scrolling.

**Topic tags vs smart tags**
- Same chip shape and size.
- Smart tags differ by: a small icon (calendar, inbox, lock) and a different accent colour, and sit in their own group at the left, divided by a thin separator.

**Activate a tag**
- Click a chip → toggles on/off.
- Dropdown button at the end of the row → list of ALL tags (smart tags group first, then topic tags A–Z, with a filter box at the top). Click → activates it and puts its chip in the row.
- Type `#abc` in the entry → see below.

**Typing `#abc`**
- The `#abc` text stays in the line while typing. It is never removed before Enter.
- When the user types a space (or Enter) right after `#abc`:
  - Existing tag → its chip shows as active right away.
  - Unknown tag → a new chip appears, marked "new", active right away.
- On Enter: entry is saved with those tags; a new tag is created for real only now. Deleting `#abc` before Enter removes the preview chip.
- Scope (from the earlier rule): a typed `#abc` applies to this one entry only. After Enter the chip goes back to its earlier state.
- Smart tags by text too: `#inbox`, `#private`, `#due:fri` / `#due:2026-11-25` (exact syntax decided in N4, kept short).

### N6 — Database file menu (TinkerBell only)

Menu entry **File → Database…** with:
- Show current file path (with "Open folder").
- Open existing database… (file picker, checks it is a TinkerBell DB, runs migrations if older).
- Create new database…
- Move database to… (copies, verifies, switches, keeps old file).
- The chosen path is stored in a small settings file next to the exe, so the portable copy remembers it.
- Spark always uses the same database as TinkerBell; switching reloads both.

### N5 — Invisible eye (capture exclusion)

- Eye button in both windows, in the control group.
- Toggle on: window is hidden from screenshots, screen recording and Teams sharing (it shows as black/empty there). Icon becomes a crossed eye.
- Toggle off: normal again.
- One setting for each window separately; remembered across restarts. Default: off.
- Works on Windows 10 2004+ and Windows 11. On older systems the button is greyed out with a short tap popup saying why.

## Order

N1 → N2 → N3 → N4 → N5 → N6. (N5 is small and independent; N6 touches migrations, so last.)

No open questions. Decided 2026-11-18: Spark minimize goes to the tray, Spark close really closes, TinkerBell is minimized (not hidden) on hand-over, `#abc` returns to the earlier chip state after Enter, the dropdown can create tags.
