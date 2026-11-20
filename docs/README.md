# Docs index

One line per file with its size in KB (rough read cost). A new doc gets its line here in the same change.
**Cheap start (about 2 KB):** `tracker.md`, then the sections of `requirements.md` and `architecture.md` the chunk touches (`grep -n '^#'`, then a line range).
Finished plans and records are deleted, not archived. Git keeps them.

| File | KB | What it is |
|---|---|---|
| `tracker.md` | 1 | Chunks, status, owner. Only the owner sets Reviewed. |
| `requirements.md` | 7 | What and why: goal, constraints, behaviour, scope by version. |
| `architecture.md` | 11 | How: stack, crates, data model, updates, testing (§7b), chunk plan (§8). |
| `next-iteration.md` | 8 | Plan for chunks N1–N7: window shell, tag row, eye button, styling, database menu. |
| `ui-ux.md` | 7 | Binding UI rules: layout stays put, tag states, people, filters, X and _ and hotkey. |
| `styling-spec.md` | 24 | Obsidian look: tokens, layout, chips, Spark (N7). Read by section. |
| `img/styling-concept.png` | 1468 | Approved concept picture for N7. Open only when needed. |
| `phone-capture.md` | 20 | Plan for phone capture and laptop-to-phone hand-off by QR (Pocket Spark), chunks P1–P16. |
| `android-app.md` | 3 | Pocket Spark as an Android app: Capacitor shell, build workflow, tomorrow's key and Play Console steps (P8, P9). |
| `privacy.md` | 1 | Privacy policy for TinkerBell and Pocket Spark (Play needs its link). |
| `todo-consistency.md` | 13 | Work orders N35–N38 from the 2026-11-20 consistency check, with pointers. Delete when empty. |
| `open-threads.md` | 1 | Open questions and known gaps. |
| `rules-review.md` | 5 | Rules waiting for the owner's confirmation after two weeks. Session start: `grep -n Unconfirmed`. |
| `recipes/run-and-screenshot.md` | 4 | Run the app, test it, screenshot it, send the shots. |
| `recipes/marketing.md` | 5 | Pitch and demo pictures for Signal/WhatsApp: vision, pitch rules, demo-data rules, quality rules, commands. |
| `recipes/test-phone-app.md` | 4 | Test the phone page (Pocket Spark) yourself in headless Chrome as a phone: swipes, taps, checks, screenshots. |
| `recipes/build-tauri-linux.md` | 1 | Install GTK/WebKit libs so the app crate compiles and clippy runs here. |
