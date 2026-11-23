# Agent instructions (Codex and every other agent)

**`CLAUDE.md` in the repository root is binding for you, exactly as it is for Claude.** Read it completely at the start of every task, and again when it changes. It applies to the whole tree. Where it and your defaults disagree, `CLAUDE.md` wins.

Easily missed:

- **Tracker:** `docs/tracker.md`. Before you start a chunk, set it In progress with your name in Owner. Never take a chunk another agent owns. Never set Reviewed; only the owner does.
- **Branches:** one session, one branch, PR at the first push, never merge unless the owner asks, and say in your reply whether the work is merged, in a PR, or only on a branch.
- **Full check:** never run `make check` on your own (about 30 min). Suggest it as a yes/no question with no default; run it only on the owner's yes. PR CI runs it on every pull request.
- **Run it:** never run the app or take screenshots unless the owner asks; if a chunk seems to need it, ask him first (see `CLAUDE.md`). When he says yes, follow `docs/recipes/run-and-screenshot.md`.
- **Owner rules:** at session start run `grep -n Unconfirmed docs/rules-review.md` and put due rows into your first reply; log every rule you add there.
- **Reply format:** `## Summary` first, `## Appendix` after.
