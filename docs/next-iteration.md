# TinkerBell: next iteration (N1–N7)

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

### N3 — Spark layout (per `styling-spec.md` §8)

- Header (~36 px): Spark mark and name left, drag grip, controls right (eye, hand-over, minimize, close).
- Entry row: single-line field, 56 px high. Enter saves and stays open (unchanged).
- Bottom row: tag chips, then Due count, Inbox, Private and the short "Enter save · ↑↓ recent" hint.
- Default 960 × 176 px, minimum width 640 px. When narrow, chips and utilities split into two rows (~208 px high). Height follows the content, never clipped.
- No multiline for now.

### N4 — Tag row (Spark and TinkerBell capture field)

**Visible chips**
- Show up to 8 chips if they fit; the rest goes behind a `+N` chip (spec §8). The window never grows wider for tags.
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

### N7 — Obsidian styling (TinkerBell and Spark)

Spec: `styling-spec.md`. Target picture: `img/styling-concept.png`. The spec wins over older visual notes; functional rules stay.

- **Theme tokens**: the spec's §3 palette as CSS variables in `ui/themes/dark.css`; components use variables only. `light.css` stays as it is.
- **Main window**: one sidebar (240 px), card list, full-height inspector on the right. Below ~1042 px the detail replaces the list (Back restores scroll, search, filters, selection); below 760 px the sidebar becomes a drawer.
- **Cards, sidebar, inspector**: as spec §6–§7. Selected card = 2 px vermilion outline; keyboard focus = gold ring; Done = gold button with dark text.
- **Spark**: N3 layout styled per §8 (gold focus ring on the field, gold Due chip, chip states per §4).
- **Tag colors belong to the tag**: every tag gets its own stored color. Migration: give each tag without a color its own color (the five spec defaults by name, then unused palette hues); new tags get one at creation. User-set colors are never overwritten. Test: sort, rename, filter and restart never change a color.
- **Chip states**: attached, suggestion off, persistent on (checkmark), one-shot `#tag` (1× marker), new tag (dashed gold, "new"). Never color alone.
- **Checks**: contrast per spec §12 (script over the token pairs), `make check`. Screenshots only when the owner says so (repo rule).

Notes for Claude: Svelte + CSS only, no new component library. Fonts: Segoe UI, system fallback. Keep chip and card components shared between both windows.

## Order

N1 → N2 → N3 → N4 → N5 → N7 → N6. (N5 is small and independent; N7 restyles what N1–N5 build; N6 touches migrations, so last. N7 adds a migration too: take the next free number.)

## Open questions (styling, 2026-11-18)

1. Tag colors: the spec says child tags get their own color (spec does not inherit work's cyan). Today a tag without a color shows its parent's. [Every tag gets its own stored color; inheriting stays only as a fallback.]
2. Smart tags (Due, Inbox, Private): N4 puts them left with an accent color; the concept puts them right of the topic tags as utilities. [Follow the concept: topic tags left, smart tags right in fixed positions.]
3. Light theme: keep it as it is, untouched by N7? [Yes, as the spec says.]
4. Screenshots: the spec asks for review shots; the repo rule says only on your request. [N7 asks you at the end of the chunk.]

Decided 2026-11-18: Spark minimize goes to the tray, Spark close really closes, TinkerBell is minimized (not hidden) on hand-over, `#abc` returns to the earlier chip state after Enter, the dropdown can create tags.
