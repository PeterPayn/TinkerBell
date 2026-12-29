# T01: UI/UX check and guidelines

App: TinkerBell, a to-do and quick-note app for desktop and phone (Tauri, Svelte).
This repository is public. Write nothing private.

## Read
- docs/ui-ux.md
- docs/marketing/ (pictures)
- ui/src/*.svelte, ui/themes/, phone/

## Steps (one per run)

1. **Consistency check** -> `results/T01/findings.md`. Check screens against the rules above and against each other: spacing, type sizes, button labels, colours, shared parts that differ, frames or text that get cut, tap targets, hover-only help. Numbered, most important first: screen, problem, why, exact fix, file. At most 25. Say which screens you could not see.
2. **Guidelines** -> `results/T01/guidelines.md`. A proposal of at most 2 pages: spacing scale, type scale, colours (hex), buttons, popups, empty and disabled states, motion times. Keep what the current rules already decide; mark every new or changed rule.
3. **Art and mock-ups** -> the 5 findings that need a picture, as SVG or HTML. List each missing asset with exact size.
