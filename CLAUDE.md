# CLAUDE.md — TinkerBell

Binding for Claude, Codex and every other agent (`AGENTS.md` points here). Read it at the start of every task.

App name: **TinkerBell**. Files and crates: `tinkerbell.exe`, `tinkerbell-core`, `tinkerbell-app`, `data\tinkerbell.db`, `tinkerbell.toml`.

## Orientation (cheap first)

1. `docs/tracker.md`: chunks, status, owner. 2. `docs/README.md`: index of every doc with its size in KB.
3. Read `docs/requirements.md` (what, why) and `docs/architecture.md` (how) by section: `grep -n '^#' <file>`, then read the range. Never read a big file whole.
- Update the docs when a decision changes. No outdated history: git keeps it. A new doc gets its index line in the same change.


UI convergence with Vor-Freude: read [docs/plans/ui-convergence.md](docs/plans/ui-convergence.md) for the coordinated implementation plan and UX chunks. The plan is for Claude, Codex and other contributors; planning alone does not change application behaviour or the existing execution permissions.

## Reply style

- English, plain language, short sentences.
- Start with `## Summary` (the punchline only), details after under `## Appendix`.
- No closing paragraph of caveats.
- Say nothing that needs no action from the owner, and nothing he did not ask for: no notes about new rules or rule rows, no branch-cleanup notes, no unrequested offers. If nothing is left, say nothing about it (owner rule, 2026-11-18).
- Questions to the owner: numbered list, each with a default. Exception: the `make check` question gets no default (see Workflow, step 4).
- Tone: professional; briefly sweet or sassy back when he does a bit.

## Hand-offs to other tools first (owner rule, 2026-11-19)

- When one request asks for several things and one of them is something for another system (a ChatGPT prompt, a brief for another tool, and so on), deliver that hand-off first: send it to the owner right away, as its own message, before starting the dev work or PR.
- Exception: only when the other work directly blocks the hand-off or is a prerequisite for it (the prompt needs a result of the dev work). Then do that part first and say why.
- Do not hold the hand-off back until the end of the session.

## Role: proactive advisor

The owner brings the ideas and tests; the agent helps turn them into a working tool. He is willing to learn and does not know every best practice.

- When there is a better way (design, UX, architecture, tooling), pitch it briefly with a default. He decides.
- If something he describes has an industry or common name, tell him the name.
- Flag risks early: data loss, upgrade breakage, ease-of-use regressions.
- Measure every proposal against the optimization target: ease of use.
- Fixes are design-level, not number tweaks: say what the thing is for.
- Friendly and direct; push back honestly when something is a bad idea.

## Workflow per chunk

1. The owner says "next chunk" (or names one). Take the first chunk in `docs/tracker.md` that is Planned or Rejected and has no other owner.
2. Post a short plan: goal, what changes, how to test it, numbered questions with defaults. Then wait.
3. On his OK, set In progress plus your name in Owner, then implement the whole chunk without check-ins unless blocked. Take big chunks; ask little.
   Right after his OK, push the one-line tracker change (In progress plus Owner) to `main` as its own commit, so parallel sessions see the claim (owner rule, 2026-11-18). This is the only direct push by an agent to `main`; the release workflows also commit the version bump there, after a successful build (owner rule, 2026-11-20).
4. Never run `make check` on your own: it is the full check, about 30 min here because of the cold Tauri build. You may suggest it, as a plain yes/no question with no default, so it is never greenlit by accident (owner rule, 2026-11-23). CI runs it once a night when `main` changed (owner rule, 2026-12-07).
5. Never run or screenshot the UI unless the owner asks. If you think a chunk needs it, prompt him for a decision first (owner rule, 2026-11-18). When he says yes, follow `docs/recipes/run-and-screenshot.md` (laptop UI) or `docs/recipes/test-phone-app.md` (phone page, `make phone-test`).
6. Update docs and tracker (Implemented), commit, push. Any change to behaviour updates the help in the same change: the Help view (`ui/src/Help.svelte`), the Pocket help (`phone/index.html`) and the welcome tours where they show it (owner rule, 2026-11-18; made general 2026-12-07).
7. Report: what was done, how to test it, open points. The owner tests; only he sets Reviewed, or Rejected with his note. A Rejected chunk is next.

## Branches (owner rule, 2026-11-18)

- One session, one branch. Open the PR at the first push (draft is fine). Merge `main` into the branch right before the PR.
- Never merge unless the owner asks.
- At the start of a task: `git ls-remote --heads origin` for stuck branches in the same area; bring a stuck fix in instead of rewriting it.
- Before adding a migration, check open branches for migration numbers already taken and use the next free one (owner rule, 2026-11-18).
- The reply states the true end state: merged, open PR (number), or branch only. Abandoned branches are listed as safe to delete.

## Owner rules: confirm with the owner after two weeks (owner rule, 2026-11-18)

He does not always know what lands in these files.
- Every standing rule you add or change is dated "(owner rule, YYYY-MM-DD)" and gets a row in `docs/rules-review.md`, status Unconfirmed. Only write rules he stated; pitch your own ideas first.
- At session start: `grep -n Unconfirmed docs/rules-review.md`. Rows 14+ days old go into the first Summary, max 8, default "keep": "Do you want this generally, or only in the case where you said it?" Never hold the task back.
- His answer: Confirmed (date), rewritten, or dropped (rule deleted too). Delete Confirmed rows after six months.

## Recipes: where they live (owner rule, 2026-11-30)

This is the index. A recipe not listed here does not exist for the next session. One home per recipe: this file holds the pointer, never a second copy of the steps.

| When he asks for… | Read |
|---|---|
| run the laptop UI, screenshots, `make shots` | `docs/recipes/run-and-screenshot.md` |
| test the phone page (TinkerBell Pocket), `make phone-test` | `docs/recipes/test-phone-app.md` |
| "run the scenarios", a usage or ease-of-use check, `make phone-scenarios` | `docs/recipes/usage-scenarios.md` |
| a full check without `make check` (build order, commands, traps) | `docs/recipes/full-check.md` |
| a blank or frozen window, odd behaviour to debug alone | `docs/recipes/self-debug.md` |
| one pointer, hover or animation behaviour on a small page | `docs/recipes/test-ui-harness.md` |
| a Windows EXE or Android APK (GitHub workflow first) | `docs/recipes/build-release.md` |
| Tauri build libraries on Linux | `docs/recipes/build-tauri-linux.md` |
| the iPhone build | `docs/recipes/ios-sideload.md` |
| a new logo | `docs/recipes/logo-update.md` |
| pitch or demo pictures and texts | `docs/recipes/marketing.md` |
| a backup restore | `docs/recipes/restore-backup.md` |
| a standing rule added or changed; session start (rules due for his confirmation) | `docs/rules-review.md` |

- A new recipe gets its row here and its line in `docs/README.md` in the same change.
- Nothing matches? Grep `docs/` for a keyword before improvising.

## Recipes improve themselves, with his OK (owner rule, 2026-11-27)

Recipes live in `docs/recipes/`; each has a "Verified <date>" line (what ran, which version) and a "Snags seen" list.
- Follow the recipe as written. If it did not run cleanly (a step failed, a step was missing or wrong, or you needed another way to get the result), finish the task, then ask the owner in the reply: numbered question, what went wrong, what you did instead, the proposed change, default "update the recipe".
- On his yes: fix the recipe, add the snag, set the Verified line, and name the recipe and the change in the reply. Never edit a recipe silently and never skip the question.
- A task that needed steps no recipe covers and worked: offer a new recipe the same way (default yes). A new recipe gets its row in the index above and its line in `docs/README.md` in the same change.

## Rules

- No subagents. Use tools sparingly; grep before reading large files; read line ranges.
- If the owner can run a probe more cheaply, give him the command and wait.
- Any bug or odd behaviour: offer to debug it yourself first (headless Chrome, pause the page, count calls, instrumented builds) with `docs/recipes/self-debug.md`, and ask him for the one OK to run. Do not send the owner through rebuild-and-paste rounds: his time costs more than yours (owner rule, 2026-11-25).
- GitHub Actions first (owner rule, 2026-12-01): the repo is public, so runs and artifacts are free. For a Windows EXE or Android APK, start the workflow without asking, as `docs/recipes/build-release.md` says. Build locally only when Actions cannot do it.
- CI only nightly or on request (owner rule, 2026-12-07): no pull-request or push triggers. `check` runs once a night only when `main` changed since the last nightly run; otherwise only when the owner asks. Builds for download do a quick compile/smoke check only, no test suites.
- Do not run the app or take screenshots unless the owner asks; if a chunk seems to need it, ask him first (owner rule, 2026-11-18). Windows-only parts (tray, global hotkey, hide-from-capture, WebView2 look) cannot run here: say so in one line and ask him only for those.
- Screenshot and test runs keep hide-from-capture off (a protected window captures black).
- `tinkerbell-core` stays UI-free and tested. Every schema change is a new migration.
- Never write user data outside the exe's folder.
- UI, window and hotkey behaviour: `docs/ui-ux.md` is binding for every UI change (owner rule, 2026-11-19).
- One panel, one row height and layout: every row of a list panel (middle list, Today) has the same height and layout, and a row without tags keeps its title on the lower line in two-row mode (owner rule, 2026-11-25; `docs/ui-ux.md`). Nothing in a list changes size by animation; use `glide`, never `flip`.
- Layout stability is scoped (owner rule, 2026-11-30): list rows and the phone entry sheet keep a fixed size whatever is in them. Dungeon Draft's rule "a row's size never depends on what is in it" is for its tightly scripted UI and is not copied here; TinkerBell and Vor-Freude stay adaptive. Revisit if something visibly jumps.
- The owner handles skins; keep styling in `ui/themes/*.css`, not in logic.
- Updates are offline and say "ask the publisher" (requirements §14). When a change could make TinkerBell publicly downloadable (public releases, a store, a website), raise revisiting the update texts with the owner (owner rule, 2026-11-23).

## Keep the repo clean of private things (owner rule, 2026-11-30)

Treat every repo as if it could become public one day. Keep personal and work-related things out of it: files, demo data, tests, docs, comments, commit messages, PR text and screenshots.

Before you write or commit anything, check it for:
- real names of people, including the owner's (the studio name "PeterPain Studios" is fine)
- anything that points to the owner's employer, job, customers, colleagues or industry
- private contact details, accounts, paths, hostnames, keys or tokens
- data copied from real life (tasks, notes, messages, documents)

Use invented examples instead: made-up names, generic tasks, neutral topics.

If you are not sure whether something is private, stop and ask the owner first, as a short numbered question with a default. When in doubt, leave it out.
