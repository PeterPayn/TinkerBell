# TinkerBell + Spark styling specification
## Obsidian, Vermilion & Gold — approved visual direction
Date: 18 November 2026

## 1. Instruction to Claude

**Owner overrides (2026-11-18):** Spark is wide and flat, resizable, with layouts by space (not 960 × 176 / 208 px).

Implement the approved desktop appearance in the existing TinkerBell project. Inspect the repository instructions, UI framework, current theme and component structure before editing. Use the approved concept, `docs/img/styling-concept.png`, as the visual reference.

The design combines **04's layout** with **05's obsidian and neutral-grey surfaces**, restrained **vermillion/coral accents**, and the original **warm yellow**. Tags use visibly different category colors and are a primary scanning aid.

This is an implementation specification, not a request for further design exploration. Centralize reusable theme tokens and component styles using the project's existing framework. Preserve existing data, scheduling, shortcuts, capture parsing and business behavior.

This document supersedes the visual tokens, layout dimensions, selection styling and chip appearance in the earlier “TinkerBell-UI-Spec.md”. Keep that document's functional behavior unless explicitly superseded here. The exact values below are deliberate implementation decisions derived from the approved concept; they are not pixel measurements extracted from the generated image.

Priority: explicit user requirements, this specification, approved image, older visual guidance. Repository constraints still apply. Report genuine incompatibilities instead of silently changing behavior.

## 2. Visual character

A quiet, polished desktop productivity tool: near-black background, charcoal cards, slightly lighter fields, fine warm-grey borders (greys carry the ivory hue) and warm off-white text. Surfaces should remain neutral so colored tags are immediately recognizable.

Use flat fills. The concept's incidental raster gradients, texture and shading are not requirements. Avoid decorative glow, glass blur, bevels, large shadows and purple/brown color casts.

Yellow identifies branding, the primary completion action, due-count emphasis and keyboard focus. Vermilion identifies current navigation, selected entries and Open status. Tag hues identify categories. These roles must remain distinct.

Reuse the existing approved fairy and Spark assets. Do not redraw the brand marks or substitute emoji. The concept title above the windows and its desktop backdrop are presentation elements, not application UI.

## 3. Theme tokens

All values are opaque sRGB hex unless stated otherwise. Reference semantic tokens from components; do not scatter literals through component code.

| Token | Value | Usage |
|---|---|---|
| background.desktop | #101113 | Concept backdrop only |
| background.app | #17181A | Main application base |
| background.sidebar | #1C1D20 | Navigation |
| background.panel | #1C1D20 | Inspector and Spark |
| background.card | #282A2E | Task cards |
| background.cardHover | #303338 | Hovered buttons on cards (the task card uses rowHover) |
| background.rowHover | #212326 | Hovered task card and selected task card (a touch darker than the card; light skin #F0ECE2) |
| background.cardSelected | #212326 | Same as rowHover |
| background.field | #222428 | Inputs, selects, secondary buttons |
| background.controlHover | #303338 | Hovered neutral controls |
| background.controlPressed | #383B41 | Pressed neutral controls |
| border.subtle | #3E3C37 | Pane dividers and quiet separators |
| border.default | #4A4842 | Card and panel edges |
| border.control | #807D73 | Editable/control edges |
| text.primary | #F2EEE7 | Main text |
| text.secondary | #B3ADA0 | Dates, labels, metadata |
| text.disabled | #8D897E | Disabled elements only |
| accent.gold | #FFC94D | Brand, primary action, focus |
| accent.goldHover | #FFD56F | Primary action hover |
| accent.goldPressed | #E5B139 | Primary action pressed |
| accent.onGold | #191B20 | Text and icons on gold |
| accent.vermilion | #DE6855 | Selection border and Open status |
| accent.vermilionHover | #EB7D6A | Hover accent |
| accent.vermilionSoft | #45302D | Active navigation background |
| accent.onVermilion | #191B20 | Text on a solid vermilion fill |
| focus.ring | #FFC94D | Keyboard focus |
| status.open | #DE6855 | Open dot |
| status.waiting | #6AA9FF | Waiting dot |
| status.done | #80C896 | Done indicator |
| status.dropped | #A29D91 | Deleted rows on the phone (token keeps its old name) |
| status.due | #FFC94D | Due count |
| status.overdue | #FF9B3C | Overdue icon and label |
| feedback.error | #F18B8B | Error icon and text |
| feedback.errorSoft | #3D272B | Error background |
| shadow.window | #00000040 | Small window shadow if supported |

Gold-filled controls use dark text, never white. Active navigation uses off-white text on the soft vermilion fill. Destructive actions use error styling rather than the normal selection accent.

Thin decorative separators may have lower contrast; interactive boundaries, text and focus indicators must meet the contrast checks in section 12. If a border is too faint in the actual framework, use border.control, not a new improvised color.

## 4. Tag identity and selection

### Approved example mapping

| Tag | Token | Fill / sidebar icon |
|---|---|---|
| work | tag.work | #62B8E8 |
| spec | tag.spec | #B79CF2 |
| home | tag.home | #80C896 |
| ideas | tag.ideas | #FFC94D |
| team-meeting | tag.teamMeeting | #E986B1 |

Tag chip text and close icons: **#17181A**. Use the exact same tag identity in list cards, sidebar tag icons, inspector chips, inline capture tokens, suggestions and overflow menus.

The default metadata chip is filled, compact and clearly colored, as in the approved concept. Sidebar text remains off-white; only its tag glyph/color indicator takes the category color. Do not tint whole task cards by tag. Multiple tags remain individually visible.

Color assignment belongs to each tag's stable identity, not its position in a sorted list. Reordering, renaming or changing usage counts must not reassign its color. Preserve existing explicit user color choices. Seed the mapping above for matching default tags without overwriting user customizations.

For additional tags, provide distinct swatches such as orange #F2A66F, teal #65D1C1 and periwinkle #92A6FF. Prefer an unused hue among frequently co-visible tags. A finite palette cannot make unlimited tags unique; retain labels, allow explicit color choice and never claim color alone identifies every tag. Nested tags keep their own identities: spec does not inherit work's cyan.

### Chip states

Color represents tag identity, not whether a toggle is on.

| Context/state | Appearance |
|---|---|
| Metadata / attached tag | Solid category fill, dark label |
| Spark suggestion off | Category fill at 18% over panel, 1px category border, category-colored label |
| Spark persistent selection on | Solid category fill, dark label, checkmark |
| One-entry typed token | Category-tinted fill, category border/label, small 1× marker |
| Persistent on plus typed token | Solid category fill, checkmark and 1× marker |
| New unsaved tag | Neutral fill, dashed gold border and literal “new” marker |
| Keyboard focus | External gold focus ring, independently of category color |

The concept's Spark chips communicate the palette; the state rules above clarify behavior the static image cannot show. Never use filled color alone to imply persistent selection.

Visual chip height 22–24px; horizontal padding 8px; gap 6px; radius `--radius-s` (6px). Interactive chips have at least a 32px hit height. Show a close icon only where removing the association is supported. Clicking that icon must not activate the parent row.

Default maximum chip width 160px in main views and 120px in Spark. Ellipsize long labels and expose full text through tooltip and accessible name. Wrap attached tags in the inspector. Use +N overflow where a task card cannot fit its metadata. Keep chip order stable during editing.

## 5. Typography, geometry and icons

Measurements are logical pixels at 100% application scale. Use the existing platform's DPI scaling once.

| Element | Specification |
|---|---|
| Font | Segoe UI on Windows; system sans-serif fallback |
| General text | 14px / 20px, regular |
| Task title | 15px / 21px, semibold |
| Inspector heading | 20px / 28px, semibold |
| Section heading | 15px / 22px, semibold |
| Metadata / tag label | 12px / 16px |
| Spark input | 20px / 28px, regular |
| App name | 20px / 28px, semibold |
| Spacing scale | 4, 8, 12, 16, 24, 32px |
| Main pane inset | 16–20px |
| Container radius (`--radius`: cards, rows, inputs, popups, toasts) | 10px |
| Small-thing radius (`--radius-s`: buttons, chips, tags, icon buttons, checkboxes) | 6px |
| Main / Spark outer radius | `--radius` (10px) where the platform permits; circles only for real circles (dots, logos, the bell) |
| Standard control height | 36px |
| Compact button / icon target | Minimum 32 × 32px |
| Normal border | 1px |
| Selected card border | 2px |
| Keyboard focus | 2px gold outline, 2px offset |
| UI icons | 18–20px, consistent 1.5–2px stroke |
| Status dot | 12px |

Use one consistent line-icon family. Align icons optically with text. Do not enlarge all type to match the image's presentation scale. Small counters use tabular numerals when available.

## 6. TinkerBell main window

### Structure and sizes

Use **one sidebar, a central task-card list, and a full-height right inspector**. Do not implement the 05 table layout, a second navigation rail, or a bottom detail panel.

Default outer window: approximately 1440 × 820px, subject to available desktop work area. Minimum supported window remains 640 × 420px. Native title-bar dimensions are platform-controlled; a custom title bar may target 44px.

At widths that allow all three panes:

- Sidebar: 240px, fixed.
- Remaining width: approximately 47% list / 53% inspector.
- List minimum: 380px.
- Inspector minimum: 420px.
- Pane boundaries: 1px border.subtle.
- Toolbar stays entirely inside the list pane.
- List and inspector scroll independently; no horizontal application scrollbar.

Show the docked inspector only when the actual available client width can accommodate these minima and dividers, approximately 1042px. With no selected entry, retain the pane with a neutral “Select an entry” placeholder; do not invent a dashboard.

From 760px up to the docking threshold, selecting an entry replaces the list with detail while retaining the sidebar. Show a clear Back action and restore the list's scroll, search, filters and selection on return.

Below 760px, use an accessible sidebar drawer and full-width list/detail replacement views. Preserve existing minimum-size behavior. No squeezed three-column layout.

### Sidebar

Single vertical navigation: Morning brief, Review, Review, Open, Waiting, Done, All, Deleted. Use existing names, ordering and counts if the product already differs.

Each row: 36px minimum height, icon at left, label, right-aligned count. Active row: vermilionSoft fill, `--radius-s` corners, primary text and a visible selected state accessible to assistive technology. Hover on inactive rows: controlHover.

Below a separator, show the flat tag list (folders group tags) with category-colored glyphs and right-aligned counts. Keep long names ellipsized. Help/About stay near the bottom when space permits and remain reachable when the sidebar scrolls.

### Search and filters

Top row: expanding search input and 32px overflow action. Search placeholder “Search tasks…”, with a visible existing shortcut hint where supported.

Second row: Sort, Tag and Status filters, with their labels and current selections. Preserve actual supported sort/filter options. On narrow panes wrap the row or use compact labelled menus; do not reduce search to an unlabeled icon.

### Task cards

Vertical cards separated by 8px. Minimum height 64px; grow for supported text scaling. Padding 12px.

First line: status dot, title, date at the far right. Reserve a date column approximately 56–72px wide. Second line: category chips and optional “→ Christian” hand-off metadata, aligned under the title.

Default fill card; hover rowHover (darker, morphs in quickly and back slowly); selection cardSelected with a 2px vermilion outline. Selected and focused may coexist: retain the vermilion outline and add the external gold keyboard ring. Border changes must not move content.

Keep titles to one line by default with ellipsis and a full-title tooltip. Do not let long titles displace dates or status. The inspector exposes full content.

Concealed private titles use a lock and fixed masking marks. Never leak real text into tooltips, accessibility text, hidden DOM or search snippets while concealed; preserve the existing privacy policy for other metadata.

## 7. Right inspector

Header: entry status dot, readable entry title, overflow menu at the far right. Full-height panel with 20px insets. Separate major groups with subtle horizontal rules and 16–24px vertical spacing.

Order:
1. Text field.
2. Multiline Description.
3. Attached category-colored Tags and Add tag.
4. Done primary button, current status selector.
5. Follow-up section: Handed to, Hand off action, Date and Snooze.
6. Private and Review controls.
7. Collapsed Details & history.
8. Existing subdued Delete action where applicable.

Field labels remain visible. At wide sizes use a 96px label column and flexible input column. At narrow sizes stack labels above fields. Description minimum height 88px; permit vertical growth.

Done uses gold fill and dark text. Current status combines its colored dot with a label. Hand off is an actual button.

Checked checkboxes use vermilion with a dark check; unchecked boxes use a visible neutral border. Keep the independent meanings of Private and Review. Follow-up/history sections retain existing expand/collapse behavior.

If action rows overflow, wrap with an 8px gap. Do not shrink labels or clip fields to maintain the composition.

## 8. Spark companion

A separate compact, horizontal native window using the same neutral surfaces and branding. The approved concept places the **input above the suggestions/utilities**. Spark is independently positioned by the user; it is not permanently attached to TinkerBell.

Sizes and rows (N3, N13 in `tracker.md`): default 960 × 90, one two-row layout at every width, resizable).

Structure:
- Header/grip region, approximately 36px: gold Spark mark and name at left, drag grip, Open TinkerBell / Minimize / Close at right.
- Capture field: 56px high, 16px horizontal window insets.
- Bottom area: colored tag suggestions, Due count, Review, Private, and short save/recent hints.
- 8px vertical gaps; at least 12px bottom inset. Measure actual content rather than clipping to a hardcoded height.

The focused capture field receives a gold ring. Unfocused input has a neutral control border. An inline #spec token remains lavender according to its identity; surrounding plain text is off-white. Keep the caret visible and scroll long input horizontally.

Due uses a gold count chip with dark text. Keep flags and Due in stable positions while suggestions change. At wide sizes one shared bottom row is allowed. At narrow sizes suggestions get their own row; utility controls never get pushed offscreen.

Show up to eight suggestions if they fit, pinned before most-used. Remaining items use +N overflow. Do not make the window permanently wider to accommodate tags.

Keep existing capture behavior: persistent tag defaults separate from transient typed tokens; Enter applies their union once and restores persistent selections; newly typed tags become persistent data only after successful save; errors preserve drafts. Do not reorder text or tokens while composing.

Preserve existing shortcuts and suggestion priority: Enter saves; Up/Down traverse suggestions when open and recent entries otherwise; Tab completes; Escape dismisses suggestions or cancels recent editing as applicable. Respect IME composition. Preserve Win+Y if already supported.

Suggestion popup: same panel/field palette, tag colors and keyboard focus. Anchor below the input, reposition above near the screen edge. Use a popover/native mechanism or temporary window expansion supported by the framework without moving the existing input. Do not clip at window boundaries.

Recent editing uses a dashed field border plus a visible editing hint. Keyboard focus remains identifiable. Save feedback may rise 8px and fade over 450ms; reduced motion uses a stationary fade. Avoid sound, shake and disruptive popups. Preserve current tray/minimize/close semantics; the mockup does not authorize changing them.

## 9. Shared interaction states

| State | Rule |
|---|---|
| Default neutral control | Field fill, control border, primary label |
| Hover | controlHover fill; preserve text and category identity |
| Pressed | controlPressed fill |
| Keyboard focus | Gold ring on every actionable component |
| Disabled | Disabled text, neutral fill; remove interaction and explain unavailable actions where useful |
| Selected navigation | Soft vermilion fill plus semantic selected state |
| Selected entry | Neutral selected fill plus vermilion outline |
| Validation error | Error border, icon and concise text; keep entered values |
| Empty state | Plain heading and helpful next action using existing behavior |

Use transitions around 100–150ms for hover/selection where appropriate. No layout animation on routine selection. Honor reduced motion. For menus/dialogs reuse the same tokens, radii and control states.

Open, Waiting and Done must have visible labels in detail and accessible names in compact views. Category colors and status colors may overlap; shape, position and text distinguish their meanings.

## 10. Other screens and existing light mode

Morning brief, Review, Help, About, dialogs and settings reuse these typography, spacing and surface rules. Reuse the same entry and tag components. Keep existing fields and workflows; do not invent new product functionality from concept copy.

This release direction specifies the dark theme. If the app already offers a light theme, preserve its availability and behavior; do not apply these dark values to it or remove it. A new matching light palette is outside this styling brief.

## 11. Implementation approach

1. Read repository guidance and identify the current UI framework, themes, components and supported scaling behavior.
2. Introduce or update one semantic theme source. Translate token names into native framework conventions.
3. Apply the three-pane layout and responsive replacement views.
4. Style shared controls, cards, navigation, inspector and Spark.
5. Connect tag colors to stable tag identity. Respect existing persistence/API structure; use the smallest compatible change if identity colors are not yet stored.
6. Preserve functional behavior from the existing implementation and earlier spec. Note any pre-existing mismatch separately.
7. Validate using representative real data and screenshots at comparable client dimensions.

Do not add a new component library, change frameworks or replace working screens solely for styling. Prefer adapting existing reusable components. Do not bake the raster mockup into the UI.

Use the repository's relevant checks. Add meaningful tests only where new logic is introduced, such as stable color assignment or responsive state preservation.

## 12. Acceptance checks

- Main window visually follows 04: one sidebar, stacked cards, full-height right inspector.
- Backgrounds are neutral obsidian/grey; gold and vermilion remain restrained accents.
- Gold branding/primary action/focus and vermilion selection remain distinguishable.
- The five approved tag hues are visibly different and identical across all appearances.
- Changing sort, filtering, restarting or renaming does not silently reassign tag identity colors.
- Persistent selection, transient token and ordinary metadata remain understandable without color alone.
- Selected cards remain visually selected when hovered and when keyboard focus moves.
- All controls are operable by keyboard with visible focus.
- Normal text meets WCAG AA 4.5:1; large text and essential control/focus boundaries meet 3:1 against adjacent colors. Validate actual composited chip states, not hex values in isolation.
- Validate 100%, 125% and 150% scale; no clipped text, controls or doubled scaling.
- Validate approximately 1440 × 820, 1100 × 760, 900 × 640 and 640 × 420 main-window sizes.
- Validate Spark at 960px and 640px widths, long captures, >8 tags, empty suggestions, editing and save errors.
- Long titles/tags, missing hand-off names, private entries, empty lists and expanded history remain usable.
- Suggestions remain visible near every screen edge.
- Search/filter/list position survives entering and leaving responsive detail views.
- Existing parsing, save behavior, privacy handling, scheduling and shortcuts still work.

For visual review, provide one screenshot of the full main window with the inspector open and one of Spark, using example tags from the approved mapping. Also check a narrow window and keyboard focus. Summarize any unavoidable platform differences with the screenshots.

## 13. Suggested handover message

“Implement the attached TinkerBell + Spark styling specification using the approved concept image as the visual target. Read the repository instructions and inspect the current UI first, then make the changes. Preserve existing functionality. Use shared semantic theme tokens and stable category colors. The specification resolves details the concept cannot show and supersedes older visual guidance. Validate the implementation and provide screenshots for review.”


## Light theme: Paper & Vermilion (E)

The approved light treatment uses warm paper (#FCFAF4), near-ivory cards and fields (#FFFDF7), dark ink (#302B25), and vermilion text/line indicators for active navigation. The title bar stays light; navigation is text rather than filled pills. Bright gold (#FFC94D) with dark ink marks primary actions and yellow category tags. Other category colours retain opaque fills with ivory text. Unselected chips use quiet tints and thin, stable borders.

The existing fairy artwork is framed on ivory with a dark ring in Light, including title bars, Spark handover, About, Welcome and Unlock. The studio artwork stays intact. TinkerBell Pocket uses the same treatment: logo in the top-left corner, title centred, menu in the top-right corner (owner rule, 2026-11-23). Dark keeps its obsidian/gold palette and existing artwork, while sharing simpler text navigation and thin chip boundaries. All state indicators reserve their geometry.

## Corner tokens and control hierarchy (UX4)

- Two corner tokens, in the desktop skins and in `phone/style.css` (`:root`): `--radius` 10px for containers, `--radius-s` 6px for small things. The older 7/9/12 px values in this spec are replaced by them. No pills: Pocket's inline tag words (`.tok`) use `--radius-s` too.
- Pocket buttons: primary = gold fill; neutral and navigation = `.secondary` (card fill); selected = `.on` plus `aria-pressed` (ring and a tick, the border width never changes, so nothing resizes); destructive = orange text with a 1px ring (not colour alone). One focus ring for all controls (`--focus`).
- Theme selector, desktop and Pocket: three visible buttons in the order System, Light, Dark, with `aria-pressed` on the chosen one. The setting stays device-local.
