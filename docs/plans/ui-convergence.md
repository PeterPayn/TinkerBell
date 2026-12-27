# TinkerBell / Vor-Freude UI convergence plan

Date: 2026-12-01. Status: implementation plan requested following the cross-app comparison; no application changes are delivered by this document.

Audience: Claude, Codex and other contributors working under the repository instructions.

Counterpart: [Vor-Freude plan](https://github.com/PeterPayn/Vorfreude/blob/main/docs/plans/ui-convergence.md). Until that planning PR merges, read the [planning branch](https://github.com/PeterPayn/Vorfreude/blob/codex/ui-convergence-plan/docs/plans/ui-convergence.md).

## Goal and boundaries

Make the surrounding controls familiar across the apps while keeping TinkerBell's fast capture and task management. Borrow Vor-Freude's consistent page structure, explicit editing flow and centralized control geometry. Preserve Spark, the desktop sidebar/list/inspector, the Pocket task list, sticky capture choices, task statuses, brief rules, privacy and offline PC transfer.

This is an extension of docs/ui-ux.md and the current skins. The existing capture Escape contract, fixed-height rows/sheet, two desktop corner tokens and desktop window/tray behaviour remain authoritative. The shared form guard applies to explicit forms; it does not rewrite Spark's intentional Escape-to-clear interaction.

## Reviewed baseline

Source baseline: [main 5e1277d](https://github.com/PeterPayn/TinkerBell/commit/5e1277d6aea53781c66f94b5d8dfacea12e10463).

| Area | Current source and implication |
|---|---|
| Phone identity/navigation | phone/index.html and phone/app.js already provide a left logo, centred name and right hamburger. Drawer groups task views/tags/PC actions and pins Settings, Help and About at the bottom. Retain these strengths. |
| Phone pages | Settings/task focus use full overlays; Help/About/scan/send use other overlay layouts. Back is managed by phone/back.js and closeTop in phone/app/layers.js. Normalize page presentation without losing top-layer handling. |
| Desktop | ui/src/Main.svelte provides tabs and sidebar/list/detail panes. ui/src/Modal.svelte provides stacked Escape handling, focus trapping and restoration; Confirm starts focus on Cancel. Keep this desktop structure. |
| Editing/settings | Desktop text saves on blur, settings apply immediately and offer resets. Pocket changed capture-editor text is protected from Back, while inline focus-card editing follows another path. Audit each path before changing it. |
| Styling | docs/ui-ux.md defines 6/10 px corner tokens. Pocket CSS still includes several hard-coded corner sizes and pill shapes. Reconcile implementation with the current approved contract rather than copying Vor-Freude's 12 px values. |
| Existing work | N53 remains owned by another session. Its branch also edits docs/tracker.md and docs/architecture.md. Append this plan's rows without changing that ownership; re-check the branch before implementation. |

## Coordinated interaction contract (revision 1, 2026-12-01)

This section is mirrored in both plans. It describes the common user experience, not a shared code package. If a later decision changes it, update the counterpart plan in a coordinated documentation change; record an unavailable counterpart update as a follow-up rather than silently diverging.

| Concern | Common convention |
|---|---|
| Phone home header | Small app logo left, centred app name or current view title, app hamburger at the right. Keep important app-specific shortcuts accessible; adapt wrapping/spacing for narrow screens and large text. |
| Secondary page header | Back for navigation, Close/Cancel for an explicit edit session, a clear page title and only relevant page actions. Do not repeat decorative logos on every subpage. |
| App navigation | Group collection/task destinations separately from app utilities. Settings, Help and About are distinct destinations. Show the selected destination using more than colour alone. |
| Item actions | Edit, snooze, retire/delete and similar actions belong to the selected item. Keep destructive item actions out of the global app menu. Preserve each product's visible frequent actions. |
| Surface choice | Full pages for long forms, Help, About, settings and substantial transfer work; sheets/popovers for short choices; dialogs for bounded confirmations. Respect platform date/time pickers. |
| Saving | Quick actions apply immediately with useful feedback and Undo where supported. Substantial explicit edit forms use Save and Cancel. Clearly identify settings that need Apply/Save; appearance may preview and persist immediately. |
| Leaving edits | Back, Close, gestures and Escape must not silently discard a changed explicit form. Offer Keep editing and Discard; preserve values after validation or persistence failure. Preserve intentional capture-specific Escape behaviour. |
| Feedback and confirmations | Name the outcome rather than saying only Saved. Use action-specific confirmation labels, such as Restore backup. Keep Cancel safe; Back dismisses only the topmost surface. Destructive confirmations identify the affected item/count and consequence. |
| Appearance and accessibility | Offer visible System / Light / Dark choices. Centralize geometry, spacing, focus and control states within each app; keep each palette and approved radii. Support reduced motion, screen readers, keyboard focus, large text and platform-appropriate touch targets. |

Keep all content local. No account, telemetry, cloud sync, new service or cross-app data dependency is part of this work. Share conventions while retaining each product's reminder, lifecycle, transfer and persistence rules.

## Verification model

Source inspection identifies candidate issues; it does not prove a live-device defect. Inspect current main before implementing each chunk. Stored comparison images provide historical visual context and can be stale. Label new evidence as code review, automated interaction, fresh app capture or physical-device observation.

For changed interactions cover both brightness modes, 320/390 logical-pixel phone widths, 200% text, keyboard open, Back/Escape, focus restoration, success/failure and reduced motion where applicable. Add focused behavioural tests for changed logic, not tests that merely repeat markup. Record device-only checks separately. A documentation commit does not verify application behaviour.

## Coordination and delivery

- Read AGENTS.md, CLAUDE.md, docs/tracker.md and this plan. The existing repository workflow and permission rules still apply; this plan grants no new run, merge, CI, upload or publication permission.
- Choose the first Planned local UX chunk whose prerequisites are merged into main and whose files are not actively owned. Inspect code, branches and PRs rather than trusting tracker status alone.
- Reuse already-landed work and complete only the missing scope. If another session owns overlapping files, coordinate or select an independent eligible chunk.
- Keep one implementation branch/PR per session. Update current product documentation and in-app Help when behaviour changes. Leave unrelated tracker rows and active work untouched.
- The two repositories may progress independently. No chunk requires the other app's code to merge first. No framework rewrite or shared component repository is needed.
- Track implementation/evidence locally. Planning leaves implementation chunks Planned and unowned; never label a planned behaviour Implemented or Verified.


## Local chunks

The tracker is the source of status and ownership. UX0 covers planning only. UX1 is the first implementation chunk. Suggested touchpoints are starting points, not proof that a refactor is necessary.

### UX1 — Consistent Pocket secondary pages

Prerequisite: UX0 planning documents merged.

- Introduce/reuse a small page-header/surface pattern for Settings, Help, About and task focus. Use one title and predictable Back/Close position, with scrolling content below it.
- Present long Help and About content as full pages. Keep the existing app/studio identity, licence/support affordances and welcome-tour replay; do not copy private contact details or invent new ones.
- Treat QR send/scan as substantial transfer pages, retaining progress/result stages and an obvious exit. Preserve the existing confirmation about whether the PC received the transfer.
- Keep the home header, task scopes, capture footer and Send/Get shortcuts usable. Returning restores list filters, scroll position and a half-typed new capture. Hidden capture controls must not remain keyboard-focusable behind a page.
- Touchpoints: phone/index.html, phone/app.js, phone/style.css, phone/back.js; existing phone test harness.
- Acceptance: each route opens/closes consistently; Android Back/Escape closes the top surface; camera stops on exit; returning preserves draft and list context; long licences/help scroll at large text; transfer payloads and confirmation semantics are unchanged.

### UX2 — Dialog, sheet and focus discipline

Prerequisite: UX1.

- Give Pocket a reusable overlay lifecycle for open/close, initial focus, focus containment/restoration and topmost Escape/Back. Reuse its current layer order; avoid introducing a second competing stack.
- Use short choice surfaces for filters, due/snooze and small pickers. Keep the existing native date input and visible quick dates.
- Standardize confirmation title, explanation, Cancel and action-specific primary label. For irreversible/bulk changes, Cancel is the safe initial desktop/keyboard target. Make destructive actions visibly distinguishable without relying only on colour.
- Preserve Desktop Modal/Confirm behaviour; change desktop code only for a demonstrated inconsistency.
- Touchpoints: Pocket overlays and action handlers; ui/src/Modal.svelte and Confirm.svelte as reference.
- Acceptance: nested confirmation cannot close or activate its underlying page; Tab stays inside the active modal; focus returns to its opener; background controls are inert; dismissing a picker does not apply a value; camera/keyboard cleanup follows the same close path.

### UX3 — Saving, drafts and specific feedback

Prerequisite: UX2.

- Audit capture editor, task focus title/description, batch paste and settings separately. Keep immediate settings and existing desktop autosave. Do not add a Save button to every quick action.
- Protect changed explicit forms on navigation. Prefer Keep editing / Discard for those forms; preserve the existing special capture Cancel/Escape contract and native Back minimization with retained new-line text.
- Define saved-state/error feedback where autosave is otherwise ambiguous. Retain entered text on write failure; do not report success before persistence.
- Name changed outcomes in Undo feedback, keeping the existing Undo history, retention and hover behaviour. Do not promise Undo for a change that has no inverse operation.
- Touchpoints: phone/app.js edit/focus/batch/settings paths; ui/src/Detail.svelte, NewEntry.svelte and existing Undo helpers only where needed.
- Acceptance: accidental navigation cannot lose a changed explicit form; intentional Cancel still works; a failed write preserves text; immediate actions remain fast; Undo restores the previous value; typed/sticky choices and selected-row continuity remain correct.

### UX4 — Geometry, theme selector and control hierarchy

Prerequisite: UX1. May proceed independently of UX2/UX3 when files are free.

- Apply semantic small/container corner tokens consistently in Pocket and the affected desktop controls. Use the existing 6/10 px specification; retain actual circular logos/dots. Resolve old conflicting styling-spec measurements in the same change.
- Keep three visible System / Light / Dark choices with selected semantics in both desktop and Pocket. Preserve device-local settings and both current skins.
- Make primary commit actions, neutral navigation, selected options and destructive actions recognizably different. Centralize spacing/focus/disabled states instead of adding local shape fixes.
- Keep styling in the existing desktop skins and Pocket stylesheet; preserve fixed-size capture rows, sideways chip scrolling, hover rules and reduced motion.
- Touchpoints: phone/style.css, ui/themes/*.css and affected theme selectors; docs/styling-spec.md and docs/ui-ux.md.
- Acceptance: no unexpected shape/spacing change on selection or theme switch; complete labels and focus remain visible at narrow widths/large text; no regression to dark/light logo visibility or tag identity.

### UX5 — Integrated interaction and visual review

Prerequisites: UX1–UX4.

- Use the existing phone/laptop interaction and screenshot recipes when authorized under CLAUDE.md. Do not run make check or metered workflows through this plan alone.
- Exercise capture/edit/cancel, menu/page return, filters, snooze, confirm/Undo, Send/Get transfer, Settings, Help, About and tour replay.
- Compare matching desktop and phone states in light/dark. Record keyboard/large-text/reduced-motion behaviour and actual tap paths.
- Verify existing data and transfer compatibility with fixtures; no schema migration is expected for a shell refresh.
- Acceptance: focused automated checks pass; any new captures are from the actual app; physical-phone and Windows-only checks are named separately; docs/help reflect the implemented UI. The owner alone sets Reviewed.

## Handoff for the next implementation session

~~~text
Repository: PeterPayn/TinkerBell

Read AGENTS.md, CLAUDE.md, docs/tracker.md and docs/plans/ui-convergence.md.
Implement the next eligible Planned UX chunk using this repository's normal workflow
and the current user's authorization. Inspect current main, branches and PRs first.
Do not take N53 or any other session's active files. Keep the task/capture experience,
local data, transfer semantics and both skins. Reuse what has already landed.
Update Help/docs/tracker, run the focused authorized checks, and report actual evidence
and repository state. This handoff does not itself authorize running/screenshots,
make check, metered workflows, merging or publication.
~~~
