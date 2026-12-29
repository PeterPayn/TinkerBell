# TinkerBell UI guidelines — T01 proposal
Owner rules in docs/ui-ux.md remain binding. NEW marks proposals, not approved changes.

## Geometry and type
- Keep 6px small and 10px container radii; no pills except real circles. Desktop window controls remain 28px square, 4px gaps, 4px top/right.
- NEW spacing scale: 4, 6, 8, 12, 16, 24px; preserve existing fixed slots and Spark's 6px field clearance.
- NEW type roles based on current CSS: desktop chips 12px, hints 14px, Spark entry 18px; Pocket metadata 12–14px, body 16px, page heading 17–18px, task title 22px. System fonts; allow text scaling without clipping.
- NEW Pocket touch targets 44px minimum including chips; reserve both capture rows at this height before interaction. Keep horizontal scrolling and selected-first priority.

## Colour
Keep dark background #17181a, panel #1c1d20, card #282a2e, field #222428, text #f1ead8, muted #b3ada0, gold #ffc94d, on-gold #191b20, vermilion #de6855, done #80c896, waiting #6aa9ff, overdue #ff9b3c. Pocket light background #f4f1ea, panel #f1ead8, card #ebe7de, text #1d1e22, muted #5f6269, accent #8a5a00, gold #e8a900. Keep desktop light skin authoritative; no replacement palette.
- NEW selected tag foreground chosen for 4.5:1 contrast, dark ink on bright fills where necessary. Keep opaque fill and accessible selected state.
- NEW match first-paint theme meta colour to body.

## Controls and layers
Keep switches, gold primary, neutral secondary, named destructive actions and safe Cancel focus. Keep fixed list rows, stable scroll gutters, reserved chip slots, no selection-driven jumps. Use existing Modal and Pocket layer stack; no new modal framework.
- NEW full-page header: equal shrinkable side tracks, Back target reserved, source note ellipsized with full accessible name. At 320px allow responsive header layout if necessary.
- NEW paired actions: equal widths, wrap within reserved height; stack only at responsive breakpoint. Keep optional controls from crowding text.
- NEW toast anchored above actual capture footer and safe area; Undo remains reachable with keyboard open.
- Empty: keep dashed # + slot, explicit empty-list hint and no confetti for zero completed. Disabled: muted, no interaction, reserve geometry when state changes within fixed row (NEW clarification). Preserve intentional hidden controls.
- NEW Spark truncated hint/status available to keyboard and assistive technology without resizing.

## Motion
Keep --fade 200ms; desktop row 380ms, pop 560ms, glide 260ms / out 420ms, wave-out 700ms, tab 420ms, layout 320ms, lag 50ms, wave 40ms, fly 900ms. Reduced motion instant. NEW phone drag token 150ms (existing value, named). No hard cuts or new animation system.
