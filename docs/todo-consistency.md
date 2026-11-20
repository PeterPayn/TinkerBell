# Consistency fixes (work orders N36–N38)

From the deep consistency check of 2026-11-20: things that are odd inside the repo or against common standards. The owner accepted every fix except renaming the app (the "Tinker Bell" trademark question stays out of scope).

## How to work this file

- Each section is one chunk in `tracker.md` (N36–N38). Take it the normal way: plan, his OK, tracker claim, implement, `make check`.
- Line numbers are from 2026-11-20 and drift: grep for the quoted text first, then read the range.
- Delete an item when it is done. Delete the file and its index line when it is empty (git keeps it).
- Items marked **Ask** change behaviour the owner will notice: put them in the plan as numbered questions with the default given here.
- Decisions already taken (2026-11-20): Light and System themes come out until skins (v1.1); the list is called **Review** everywhere in the UI and docs (`inbox` stays as the code field and as `#inbox`); the phone app drops its service worker; the app IDs stay as they are (`app.tinkerbell.pocketspark`, `app.tinkerbell`: already set up in Play Console, Play only needs them unique).

## N36 — Against common standards

1. **Ask** (default MIT). No licence: add `LICENSE`, `license = "MIT"` in `[workspace.package]` (and `license.workspace = true` per crate), `"license"` in `ui/package.json` and `android-app/package.json`. SignPath Foundation (planned free signing) needs an OSI licence.
2. README is two lines. Add: what it is (tagline "Faster than forgetting."), download (Actions artifact for now), build (`make check`, `docs/recipes/build-tauri-linux.md`), licence, AI note as in About. Short.
3. Third-party notices. Pocket Spark ships jsQR (Apache-2.0, copied in `phone/jsqr.js` without its notice), qr.js (MIT, `phone/qr.js`) and Capacitor, and lists no licences. Add a Licences part to the phone About (`phone/app.js`, grep `About`) and a `phone/THIRD-PARTY.txt`. Desktop About (`ui/scripts/gen-about.mjs`) misses the copied `phone/qr.js`: add it by hand there.
4. jsQR twice: npm `jsqr` in `ui/package.json` and the copy `phone/jsqr.js`. Default: keep the npm one as the source and copy it into `phone/` in a script (or `npx cap sync` step), so the versions cannot drift.
5. **Ask** (default: `docs/privacy.md` in the repo, linked once the repo is public). Play needs a privacy-policy URL for an app with camera permission; `docs/android-app.md` step 4 only names the data safety form. Text: no account, no data leaves the phone except as QR codes the user shows, camera only for scanning. No GitHub Pages (his rule): a GitHub file link works for Play once public.
6. Android shell: `INTERNET` permission in `AndroidManifest.xml` for an offline app (hurts the data safety form). Capacitor serves the page locally; remove it and check the page and camera still work (needs an APK: metered, ask). Template leftovers: `app/src/androidTest/.../com/getcapacitor/myapp/ExampleInstrumentedTest.java`, `app/src/test/.../ExampleUnitTest.java` (delete), and the FileProvider `<provider>` block plus `res/xml/file_paths.xml` if unused (grep `FileProvider` in `phone/`).
7. Tauri: `"csp": null` with `"withGlobalTauri": true` in `tauri.conf.json`. Set a CSP: `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob: mediastream:` (camera for Scan). Check every window still loads and the camera works on Windows (the owner).
8. No minimum Rust version. Edition 2024 plus `if let` chains (`main.rs`, grep `&& let Some`) need Rust 1.88. Add `rust-version = "1.88"` to `[workspace.package]`.
9. Actions are pinned to tags (`@v4`). Common hardening: pin to commit hashes with the tag as a comment. Low priority; do it with N35.3.
10. Migrations 011 and 013 delete tag rows for good, against requirements §6 "nothing is erased". Never edit a shipped migration. Fix the doc: §6 covers user actions; migrations may merge or remove rows the owner asked to retire.
11. Unused core commands in `api.rs` dispatch: `entries_with_tag`, `get_entry`, `persons_of_entry`, `schema_version`, `search`, `tags_of_entry`, and `review` (UI wrapper `api.review` in `ui/src/lib/api.ts` unused). Remove from dispatch and the UI wrapper unless a test or the devserver needs them (`grep -rn` each first).

## N37 — Docs say one thing, code or other docs another

Decided: **Review** is the list's name everywhere. One pass per file; `grep -n '^#'` first.

1. **Review naming** (likely a blind replace of Inbox): requirements §3 ("Review: entries not yet sorted"), §4 ("an Review toggle"), §5 ("There is no separate Review list" right after listing one), §7, §9 ("imports it into Review" is fine); ui-ux heading "Entry panel and Review review", "adds an Review entry", entry panel order "Remove from inbox button" vs "Reviewed, next item", Spark ▾ rule ("Inbox, Due today"); Spark tooltip "More: Inbox, due date" in `ui/src/Bar.svelte` (grep `More: `); tracker titles may stay (history).
2. **Spark due counter**: requirements §4 and §7 and architecture §6 describe a click walk-through (Done, Push back, Do now). Code: a plain `{dueCount} due` label (`Bar.svelte`, grep `dueinfo`). Rewrite the docs to "label only; due items are handled in TinkerBell's Review", and the pause-schedule question as Review only.
3. Architecture §1: IDs are not ULID and times are not ISO text via `time`. Code: INTEGER ids, Unix seconds (as §5 already says). Fix §1.
4. Hide from capture: requirements §8 "on by default"; code and architecture: off. Fix §8.
5. Versions: tracker C11 and architecture §8 say 1.0.0 / "Release v1.0"; real is the shared counter (0.2.x). `android-app/package.json` says 0.1.0: let `tools/next-version.sh` callers write it too, or drop the field. Architecture §6b "semantic versioning": replace with the counter rule of `docs/android-app.md`.
6. `CHANGELOG.md` promised in architecture §6b but missing. **Ask** (default: create it, one short block per released version, written from the release notes).
7. Windows: architecture §3 "one page per window (bar.html now, main.html in C4)" and §4 "Two windows: CaptureBar and MainWindow". Real: four windows `bar`, `list` (popup.html), `main`, `welcome`. Architecture §1 "each its own taskbar entry": only TinkerBell has one.
8. Architecture §2 layout: `tinkerbell.toml` still holds the database path; add `export\`, `calendar\`, `inbox-drop\done`, `inbox-drop\failed`, `data\backups\pre-upgrade-vN.db`; remove `skins\` (not built). Pre-upgrade backup goes to `backups\` next to the database file (`db.rs` grep `backup_before_upgrade`): fix §6b. §6b "broken settings file renamed aside": settings are in the DB now.
9. Tag nesting leftovers after N34: requirements §5 "tree", §11 "tags and tree"; architecture "reorder_tag (siblings only)", "Children show the parent's color" (§7b); ui-ux "Tags change places only among their siblings"; `styling-spec.md` (grep `parent\|child\|inherit`).
10. Tag chips: requirements §4 "8 chips, pinned first, most-used" and architecture §6 "max 8" vs N13 (fit to width, rest in "+N"). Describe the N13/N16/N18 behaviour.
11. N29 (done) "natural-language dates": `fri` and `tomorrow` already work (`smart.rs` `parse_due`, Help says so). Narrow the row to what is new (`in 2w`, `next mon`).
12. ui-ux contradictions (keep the newest dated rule, delete the other):
    - checkboxes: "switches everywhere" (2026-11-20) vs "18 px box, drawn tick" (2026-11-19);
    - bulk actions: "bar above the list" vs "two tall gutter buttons in the filter row, not a bar" (newer);
    - adding a folder: "+ opens a name popover" vs "+ opens a menu (+ Tag / + Folder)" vs "folder button next to the +" (check the code: `ui/src/Folders.svelte`, `AddPopover.svelte`, describe what is built);
    - Spark ▾: "▾ opens the tags list too" vs "▾ opens Review and due only" (newer);
    - entry panel top: "Private, Review, Important at the top" vs the panel order rule (newer);
    - title bar: "Settings, Phone, Help, About" vs "Tasks, Settings, Phone, Help, About" (newer); Database is a Settings block (ui-ux) vs a full screen (tracker N20) vs a dialog (architecture §1, §2): check `ui/src/Database.svelte` and describe what is built.
13. Requirements §3 "Folder … not a filter" vs ui-ux "clicking the name filters". Fix §3.
14. Requirements §12 "no due-date pickers, due is typed" vs the ▾ list and the entry panel date field. Remove the line.
15. Requirements §11 v2 "smart folders (saved filters)" vs tracker N32 "Saved views": call it Saved views (folder now means a tag group).
16. AGENTS.md "UI chunks are run and screenshotted" contradicts CLAUDE.md (never unless the owner asks): fix AGENTS.md. `.claude/settings.json` pre-allows `make shots`: remove that entry.
17. Tracker:
    - duplicate ids: N24 (Inbox review flow, Welcome popup), P8 twice, P9 twice (one is the owner's Play key task). Give the later ones new free numbers and fix references (`grep -rn 'N24\|P8\|P9' docs`).
    - N19 has no row (branch `claude/n19-handoff-first`, the hand-offs-first rule): add it as Implemented.
    - branches `p17-filter-leaves-view`, `p18-about-screen`, `p19-list-rows`, `p20-toggles-android-docs` used P ids for non-phone work and have no rows; the 2026-11-20 batch has no rows at all (migrations 015 and 016, Phone screen, title tabs, row actions, Review rename, version counter; see `rules-review.md` rows dated 2026-11-20). Add short Implemented rows.
    - a blank line after the N14 row (line 38) splits the table: every row below it shows as plain text on GitHub. Remove it.
    - sort rows by series and number; P16 status "Implemented" → "Implemented (awaiting review)".
    - stale notes: N8 "push not yet allowed", P5 "No tag lists go to the phone", C6 "folder tree", I1 "tray opens the main window", P9 "Tomorrow (2026-11-20)".
18. `docs/README.md`: real sizes (2026-11-20: tracker 30 KB, architecture 23, ui-ux 18, rules-review 11, requirements 10); fix the "cheap start (about 2 KB)" line. A shorter tracker (one-line notes, details in git) would bring the cheap start back down: **Ask** (default: yes, trim Implemented notes to one line).
19. Finished plans: delete `docs/next-iteration.md` (N1–N7 done) and its index line; `docs/android-app.md` "tomorrow's key" → plain steps. Architecture §8 stops at P13 and lists no N chunks while the tracker points there for goals: point the tracker at its own Note column instead, and cut §8 to the open later items.

## N38 — Repo hygiene

1. 89 remote branches are fully merged into `main` and never deleted. Common name: stale branches. Delete them (`git push origin --delete <branch>` for each where `gh api repos/PeterPayn/TinkerBell/compare/main...<branch> --jq .ahead_by` prints 0). Two hold unmerged commits: `claude/hide-core-wip` (1) and `claude/next-iteration-plan` (2); both look superseded by `claude/hide-tags-ui` and the finished N1–N7. Show the owner their commit titles, then delete.
2. The owner: turn on GitHub's repository setting "Automatically delete head branches" so merged branches go away by themselves.
3. `tools/shots/__pycache__/shoot.cpython-313.pyc` is committed despite `.gitignore`: `git rm --cached` it.
