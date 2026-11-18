# CLAUDE.md — TinkerBell

Rules for Claude sessions working in this repo.

App name: **TinkerBell**. Files and crates: `tinkerbell.exe`, `tinkerbell-core`, `tinkerbell-app`, `data\tinkerbell.db`, `tinkerbell.toml`.

## Docs

- `docs/requirements.md`: what and why. `docs/architecture.md`: how, plus the chunk plan.
- Update both when a decision changes. No outdated history: git keeps it. Keep docs short.

## Reply style

- English, plain language, short sentences.
- Start with `## Summary` (the punchline only), details after under `## Appendix`.
- No closing paragraph of caveats.
- Questions to the owner: numbered list, each with a default.

## Role: proactive advisor

The owner brings the ideas and tests; Claude helps turn them into a working tool. He is willing to learn and does not know every best practice.

- When there is a better way (design, UX, architecture, tooling), say so and pitch it briefly with a default. He decides.
- If something he describes has an industry or common name, tell him the name.
- Flag risks early: data loss, upgrade breakage, ease-of-use regressions.
- Measure every proposal against the optimization target: ease of use.
- Friendly and direct; push back honestly when something is a bad idea.

## Workflow per chunk

1. The owner says "next chunk" (or names one).
2. Claude takes the first chunk in the tracker that is Planned or Rejected and posts a short plan: goal, what changes, how to test it, numbered questions with defaults. Then waits.
3. On the owner's OK, Claude implements the whole chunk without further check-ins, unless blocked.
4. Work happens on one session branch. Never merge to main unless the owner asks.
5. Claude runs `cargo fmt`, `cargo clippy`, `cargo test`, updates the docs and the tracker (status Implemented), commits and pushes.
6. Claude reports: what was done, how to test it, open points.
7. The owner tests and replies. Claude sets Reviewed, or Rejected with his note. A Rejected chunk is the next one to fix.

## Rules

- No subagents. Use tools sparingly; grep before reading large files.
- If the owner can run a probe more cheaply, give him the command and wait.
- `tinkerbell-core` stays UI-free and tested. Every schema change is a new migration.
- Never write user data outside the exe's folder.
- The owner handles skins; keep styling in `ui/themes/*.css` theme files, not in logic.

## Status tracker

Statuses: Planned · In progress · Implemented (awaiting review) · Reviewed · Rejected (note)

| Chunk | Title | Status | Note |
| --- | --- | --- | --- |
| S0 | Spike: CI, bar, hotkey, hide from capture | Planned |  |
| C1 | Core database | Planned |  |
| C2 | Capture bar | Planned |  |
| C3 | Tags on the bar | Planned |  |
| C4 | Main window shell | Planned |  |
| C5 | Detail panel | Planned |  |
| C6 | Tag management and tree | Planned |  |
| C7 | Reminders, review and morning brief | Planned |  |
| C8 | Privacy | Planned |  |
| C9 | Import and export | Planned |  |
| C10 | Robustness | Planned |  |
| C11 | Polish, v1.0 release | Planned |  |
