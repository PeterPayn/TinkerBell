# Recipe: chunk implementation

Written 2026-12-14, not yet run in this repo. Proven in Snaking Around on 2026-12-14 (G2 to G9, eight chunks, one session).

Hands-off run of a whole implementation plan, chunk after chunk, in one session.

**Goal (owner rule, 2026-12-15):** the live session governs and keeps its context small: it reads the tracker, hands each chunk to a small worker, and merges and reports. A worker holds only its own chunk. Do not hold every chunk's details in the live session.

**Recall:** "with the chunk implementation recipe, implement <the plan or chunks X to Y>". That sentence is the owner's go for everything below, merges included. For this run it replaces "wait for the go", "merge only when asked" and "one session is one branch".

## Why this shape

- **Worked (Snaking Around, 2026-12-14):** the live session is the worker. It implements chunk after chunk itself and wakes itself every 10 minutes with `send_later`. Eight chunks, one merged PR each, about four hours.
- **Failed:** a scheduled task that starts a fresh session per chunk (three in parallel). Fresh sessions cannot connect GitHub, so they left claim-only branches without code. Never use `create_trigger` to start workers.

## Steps

1. **Connect once.** Run the repo skill (`/repo <name>`): full read and push, clone, register. Do it in this live session, never in a scheduled one.
2. **Read once.** CLAUDE.md and the plan or tracker named under "This repo". Build the chain: the chunks to do, in prerequisite order. No questions to the owner, no plan to wait on.
3. **First check-in.** Call `send_later` with `delay_minutes` 10 and the check-in text below. Leave `permission_mode` unset. Then read the task back with `list_triggers` and say in one sentence which approval setting it got. If it is not automatic, say the owner can switch the task to "Automatically approve" in its settings. Do not promise a setting.
4. **Work loop**, per chunk, without stopping between chunks:
   1. Claim: set the chunk In progress with a new branch name `claude/<id>-<slug>-<4 random chars>`. Push that one-line change to `main` as its own commit. If the push is rejected, pull and take the next free chunk.
   2. Create the branch and open a draft PR named `<ID>: <outcome>`.
   3. Implement the whole chunk: code, tests, docs, recipes, tracker. Record the evidence (counts, commands) in the tracker.
   4. Mark the PR ready and run the `merge` skill (Skill tool). Delete the chunk branch afterwards. One branch per chunk in this run.
   5. Take the next chunk at once. Do not wait for a check-in.
5. **Open questions.** Use the default and go on. Keep each as a numbered question with its default in the tracker note, for the final report. Stop a chunk only when a product decision has no safe default: set it back to Planned with a note, then take the next chunk that does not depend on it.
6. **Stale claims.** A chunk In progress under another owner with no commits or PR activity for 40 minutes is dead. Take it over with a new claim.
7. **Errors never end the run.** Retry at the next check-in. If you stop unfinished, set the chunk back to Planned on `main` the same way.
8. **Finish.** All chunks merged: do the final step only if the request named one (for example screenshots through the repo's screenshot recipe, sent with `SendUserFile`). Then report: chunks merged with evidence, numbered open questions with defaults. Do not schedule another check-in.

**Subagents (owner rule, 2026-12-15):** only when the request itself asks for chunk work, the live session may launch one subagent per chunk (background, independent chunks in parallel). Model: no heavier than Sonnet 5.5 at medium effort; ask the owner before using anything heavier. A worker attaches the repo itself, claims its chunk on `main`, branches, merges `main` in before its PR, opens and merges the PR with `gh api`, and reports PR number, evidence and numbered questions with defaults. Workers never launch further agents. Not for any other work.

Always on: no subagents outside the rule above, no CI runs on PR, push or merge, no deep checks beyond what the repo rules allow, nothing private in commits or PRs, English.

## Check-in text (send this to yourself, unchanged)

```
Chunk run check-in (docs/recipes/chunk-implementation.md, step 4). Do now:
1. git fetch origin; read the tracker on main.
2. My chunk In progress and work left: continue it.
3. Another owner's chunk In progress with no commits or PR activity for 40+ minutes: take it over.
4. No chunk of mine In progress: claim the next eligible Planned chunk and implement it.
5. Send one short plain status with SendUserMessage.
6. Chunks left: send_later again in 10 minutes with this same text. None left: do the final step and stop.
Errors never end the run; retry at the next check-in. No questions, no CI runs, no subagents beyond the rule above.
```

## Snags seen

- A check-in that arrives while a turn is running waits until that turn ends, so a long chunk simply delays it. Do not stack extra check-ins.
- A fresh scheduled session has no GitHub connection and cannot add one. That is why the worker is the live session.
- `gh pr create` fails here (GraphQL blocked). Open PRs with `gh api repos/<owner>/<repo>/pulls -f title=... -f head=<branch> -f base=main`, merge with `gh api -X PUT repos/<owner>/<repo>/pulls/<n>/merge -f merge_method=merge`. The `merge` skill may already cover this.

## This repo (TinkerBell)

- Tracker: `docs/tracker.md` (columns Chunk, Title, Status, Owner, Note); open later items in `docs/architecture.md` §8 and `docs/issues.md`. Take the first chunk that is Planned or Rejected and has no other owner.
- A run ends a chunk at "Implemented (awaiting review)". Only the owner sets Reviewed or Rejected.
- Never run `make check`. Never run or screenshot the UI unless the request says so; then follow `docs/recipes/run-and-screenshot.md`.
- Behaviour changes update the Help view, the Pocket help and the welcome tours in the same change.
- Builds only when asked: GitHub workflow first, see `docs/recipes/build-release.md`.
