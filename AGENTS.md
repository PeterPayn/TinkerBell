# Agent instructions (Codex and every other agent)

**`CLAUDE.md` in the repository root is binding for you, exactly as it is for Claude.** Read it completely at the start of every task, and again when it changes. It applies to the whole tree. Where it and your defaults disagree, `CLAUDE.md` wins.

Easily missed:

- **Tracker:** `docs/tracker.md`. Before you start a chunk, set it In progress with your name in Owner. Never take a chunk another agent owns. Never set Reviewed; only the owner does.
- **Branches:** one session, one branch, PR at the first push, never merge unless the owner asks, and say in your reply whether the work is merged, in a PR, or only on a branch.
- **Gate:** `make check` must pass before you commit.
- **Run it:** never run the app or take screenshots unless the owner asks; if a chunk seems to need it, ask him first (see `CLAUDE.md`). When he says yes, follow `docs/recipes/run-and-screenshot.md`.
- **Owner rules:** at session start run `grep -n Unconfirmed docs/rules-review.md` and put due rows into your first reply; log every rule you add there.
- **Reply format:** `## Summary` first, `## Appendix` after.
