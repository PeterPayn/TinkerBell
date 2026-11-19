# UI and UX rules

Binding for every agent and every UI change, current and future. All are the owner's rules (owner rule, 2026-11-19). Colours and looks live in `ui/themes/*.css`.

## Layout stays put

- Interacting with something must not move or resize anything else. Test: would he see something jump that he did not ask to move?
- Examples he hates: a tag gets a check mark and needs more space; "more" on people wraps to a second row and the layout jumps.
- Allowed: a deliberate view change, such as a new pane or a dropdown opening.
- Every current and future feature is checked against this. Reserve the space instead of letting it appear and disappear.

## Tags (all kinds, everywhere)

- Not selected: dark background (dark mode), muted font.
- Selected: fully opaque tag, lighter font.
- Applies to topic tags, smart tags, persons and status chips alike.

## People

- A person is named "Ivan" in tags, lists and chips, never "+Ivan".
- `+` and `-` are only typing commands: add or remove that word as a person.

## Spark

- Groups on the line (smart chips, due date, tags, people) are visibly separated. The due date is separated from the people.

## Filters

- Tag and person filters are additive (AND).
- Status counts as a filter. "Clear" resets everything and jumps to All. All is first in the status list.

## Windows and hotkey

- X closes the window for real. When both windows are closed the process exits and releases every file, so the whole folder can be moved (portable).
- _ minimizes: TinkerBell to the taskbar, Spark to the tray.
- Hotkey with Spark open (also minimized): show and focus Spark.
- Hotkey with Spark closed and TinkerBell open: TinkerBell launches Spark again.
- Both closed: the app is gone and the hotkey does nothing. That is fine.
