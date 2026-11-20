# Consistency fixes (work orders N38)

From the deep consistency check of 2026-11-20: things that are odd inside the repo or against common standards. The owner accepted every fix except renaming the app (the "Tinker Bell" trademark question stays out of scope).

## How to work this file

- Each section is one chunk in `tracker.md` (N38). Take it the normal way: plan, his OK, tracker claim, implement, `make check`.
- Line numbers are from 2026-11-20 and drift: grep for the quoted text first, then read the range.
- Delete an item when it is done. Delete the file and its index line when it is empty (git keeps it).
- Items marked **Ask** change behaviour the owner will notice: put them in the plan as numbered questions with the default given here.
- Decisions already taken (2026-11-20): Light and System themes come out until skins (v1.1); the list is called **Review** everywhere in the UI and docs (`inbox` stays as the code field and as `#inbox`); the phone app drops its service worker; the app IDs stay as they are (`app.tinkerbell.pocketspark`, `app.tinkerbell`: already set up in Play Console, Play only needs them unique).

## N38 — Repo hygiene

1. 89 remote branches are fully merged into `main` and never deleted. Common name: stale branches. Delete them (`git push origin --delete <branch>` for each where `gh api repos/PeterPayn/TinkerBell/compare/main...<branch> --jq .ahead_by` prints 0). Two hold unmerged commits: `claude/hide-core-wip` (1) and `claude/next-iteration-plan` (2); both look superseded by `claude/hide-tags-ui` and the finished N1–N7. Show the owner their commit titles, then delete.
2. The owner: turn on GitHub's repository setting "Automatically delete head branches" so merged branches go away by themselves.
3. `tools/shots/__pycache__/shoot.cpython-313.pyc` is committed despite `.gitignore`: `git rm --cached` it.
