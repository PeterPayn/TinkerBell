# House rules (same file in every app repo)

Master copy: the `Complexo` repo, `docs/house-rules.md`. Change it there, then copy it to the others.
Apps: Dungeon Draft, TinkerBell, Vor-Freude, Snaking Around, Tumblesphere, MineCuber.
A repo's own CLAUDE.md adds project rules and wins where it differs.

## Replies
- `## Summary` first (punchline only), details under `## Appendix`. English, plain words, short sentences.
- Open questions as a numbered list, each with a default. No closing caveats.
- Professional. A short sweet or sassy reply is fine when the owner does a bit.

## Work
- Use tools sparingly. Grep first, read line ranges.
- No subagents. Exception: a chunk run where the owner asks for workers, with the model and effort he names.
- Claim a chunk before reading deeper: mark it In progress with your branch in the tracker and push that one line to `main`. These are the only direct pushes.
- Plan and wait only when the owner asks for a plan.
- One session, one branch, one PR. Merge only when the owner asks.
- Debugging: ask once for the OK, then dig in alone.
- New standing rules: only ones the owner stated.

## Checks and builds
- CI runs nightly when `main` changed, or on request. No pull-request, push or merge triggers.
- Before a download build, a quick compile check is enough.
- "Build the APK": build in the workspace, publish on the `downloads` branch, send it into the chat.
- Package names, signing, version schemes and artifact names of published apps stay as they are.

## Docs and recipes
- `docs/README.md` indexes the docs, `docs/tracker.md` holds status, `docs/recipes/` holds the steps.
- CLAUDE.md holds rules and pointers, under 10,000 characters. One home per fact.
- Delete finished plans and old records. Git keeps them.
- A recipe that did not run cleanly: finish the task, then ask whether to update it (default yes).
- Anything the owner uploads by hand: one zip, subfolders `part-01`, `part-02`, each under 90 files.

## Private things
Treat every repo as public. No real names (the studio name "PeterPain Studios" is fine), nothing about the owner's job, no private contacts, paths, keys or real-life data. Unsure: leave it out and ask.

## Every app
- An **About** page, reachable from the menu and from Settings: logo, version, one line about the app, studio logo and "PeterPain Studios", Ko-fi, privacy line, licences (engine and fonts included).
- **Ko-fi** on About only: the Ko-fi logo plus a quiet text link "Want to chip in for a coffee?" (German: "Lust, mir einen Kaffee zu spendieren?") to https://ko-fi.com/peterpain. One constant switches it off for a store build.
- **Settings** order: app options, sound, display, language, data, About. Language choices: System (default), English, Deutsch.
- Close-only buttons say "Close". Android back closes the top page or popup.
- Texts are gender-neutral. German uses "du".
