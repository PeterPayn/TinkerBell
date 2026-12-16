# Rules review ledger

Every standing rule the owner gave is checked with him once, after two weeks.
Process: `CLAUDE.md`, "Owner rules: confirm with the owner after two weeks".

- New or changed rule: add a row, status `Unconfirmed`, same day.
- Session start: `grep -n Unconfirmed docs/rules-review.md`. Rows 14+ days old (undated rows too) go into the first reply, max 8, default "keep", asking "generally, or only in the case where you said it?".
- His answer: `Confirmed <date>`, or rewrite the rule and the row, or delete both.
- Delete Confirmed rows older than six months.

| Added | Rule | Where | Status |
|---|---|---|---|
| 2026-11-18 | Owner rules: confirm with the owner after two weeks | CLAUDE.md | Confirmed 2026-11-18 (his own request) |
| 2026-11-18 | Branches: one session one branch, PR at first push, true end state in the reply | CLAUDE.md | Confirmed 2026-12-02 (generally) |
| 2026-11-18 | Tracker has an Owner column; an agent never takes an owned chunk; only the owner sets Reviewed | CLAUDE.md, AGENTS.md, tracker.md | Confirmed 2026-12-02 (generally) |
| 2026-11-23 | Agents never run `make check` on their own; suggest it as a yes/no with no default (PR CI part replaced 2026-12-07, row below) | CLAUDE.md, AGENTS.md, README.md | Confirmed 2026-11-23 (his own request) |
| 2026-11-18 | Test runs keep hide-from-capture off | CLAUDE.md, recipes/run-and-screenshot.md | Confirmed 2026-12-02 (generally) |
| 2026-11-18 | Ask before triggering GitHub Actions or uploading artifacts | CLAUDE.md | Replaced 2026-12-01 by the row below |
| 2026-12-01 | GitHub Actions first for EXE and APK builds; no asking, repo is public | CLAUDE.md, recipes/build-release.md | Confirmed 2026-12-01 (his own request) |
| 2026-12-07 | CI only nightly when `main` changed, otherwise on request; no PR or push triggers; download builds do a quick smoke check, no test suites | CLAUDE.md, README.md, workflows, recipes/build-release.md | Unconfirmed |
| 2026-11-18 | Fixes are design-level, not number tweaks | CLAUDE.md (Role) | Confirmed 2026-12-02 (generally) |
| undated | Reply format: Summary, then Appendix; no closing caveats; numbered questions with defaults | CLAUDE.md | Confirmed 2026-11-18 (generally, forever) |
| undated | No subagents; grep before reading; give him cheap probe commands | CLAUDE.md | Confirmed 2026-11-18 (generally, forever) |
| undated | Proactive advisor role | CLAUDE.md | Confirmed 2026-11-18 (generally, forever) |
| 2026-11-18 | Reply style: leave out what needs no action and what he did not ask for | CLAUDE.md (Reply style) | Confirmed 2026-12-02 (generally) |
| 2026-11-18 | UI runs and screenshots only when he asks; if a chunk seems to need it, prompt him for a decision | CLAUDE.md (workflow 5, Rules) | Confirmed 2026-12-02 (generally) |
| 2026-11-18 | Parallel sessions: push the In progress tracker line to `main` right after his OK | CLAUDE.md (workflow 3) | Confirmed 2026-12-02 (generally) |
| 2026-11-18 | Parallel sessions: check open branches for taken migration numbers before adding one | CLAUDE.md (Branches) | Confirmed 2026-12-02 (generally) |
| 2026-11-18 | Every behaviour change updates the help in the same change (Help view, Pocket help, welcome tour) | CLAUDE.md (workflow 6), architecture.md | Confirmed 2026-12-07 (rewritten: generally, all help, any behaviour) |
| 2026-11-19 | Layout stays put: using something never adds a line, shows a button or a scrollbar, or moves anything else; window resizing (responsive layout) is exempt | ui-ux.md | Confirmed 2026-12-07 (with the resize exception) |
| 2026-11-19 | Tags of every kind: unselected dark and muted, selected opaque and lighter | ui-ux.md (product spec, not CLAUDE.md) | Confirmed 2026-12-07 |
| 2026-11-19 | People are named without + (+ and - are typing commands) | ui-ux.md (product spec, not CLAUDE.md) | Confirmed 2026-12-07 |
| 2026-11-19 | X closes for real (app ends when both are closed), _ minimizes, hotkey reopens Spark from TinkerBell | ui-ux.md (product spec, not CLAUDE.md) | Confirmed 2026-12-07 |
| 2026-11-19 | Filters are additive; status counts as a filter and Clear jumps to All | ui-ux.md (product spec, not CLAUDE.md) | Confirmed 2026-12-07 |
| 2026-11-19 | Every change to more than one entry asks first in a confirm popup with the count | ui-ux.md (product spec, not CLAUDE.md) | Confirmed 2026-12-07 |
| 2026-11-19 | Sidebar says "Tags" (never folders); tags and people reorder by drag | ui-ux.md (product spec, not CLAUDE.md) | Confirmed 2026-12-07 |
| 2026-11-19 | With entries ticked, a click anywhere on a row ticks it; actions as buttons in the select bar | ui-ux.md | Confirmed 2026-12-14 (generally; UI/UX rule, lives in ui-ux.md) |
| 2026-11-19 | Spark: selected tags always visible, "+N" lights up when one is hidden; selected vs unselected clearly different; top line on one middle line | ui-ux.md | Confirmed 2026-12-14 (generally; UI/UX rule, lives in ui-ux.md) |
| 2026-11-19 | Spark: Up shows the earlier entry's tags, people and flags as on or off, and clicking a chip changes that entry | ui-ux.md | Confirmed 2026-12-14 (generally; UI/UX rule, lives in ui-ux.md) |
| 2026-11-19 | Hand-offs for other tools (ChatGPT prompt etc.) are delivered first, unless the dev work blocks them | CLAUDE.md | Confirmed 2026-12-09 |
| 2026-11-19 | List rows: due label instead of created date in a fixed column; snooze option closest to the saved time is lit; tag text centered | ui-ux.md | Confirmed 2026-12-14 (generally; UI/UX rule, lives in ui-ux.md) |
| 2026-11-19 | Spark: a finished #tag, smart tag, +person or -person takes the stored casing after the space | ui-ux.md | Confirmed 2026-12-14 (generally; UI/UX rule, lives in ui-ux.md) |
| 2026-11-19 | Sidebar filters: plain click selects only that one, Ctrl+click adds or removes | ui-ux.md | Confirmed 2026-12-14 (generally; UI/UX rule, lives in ui-ux.md) |
| 2026-11-19 | Sidebar tags and people: no nesting UI; "+" in the header opens a name popover; pencil makes an inline edit row (delete, close in the line; click outside saves) | ui-ux.md | Confirmed 2026-12-14 (generally; UI/UX rule, lives in ui-ux.md) |
| 2026-11-19 | Sort control labelled with an arrow on the active chip; Import/Export CSV in Database, Autostart in Settings; Spark field has space above it | ui-ux.md | Confirmed 2026-12-14 (generally; newer decisions take precedence) |
| 2026-11-19 | Database and About are full screens; Help in closed groups with a filter box; yellow ? help mode (cursor, glow, click opens filtered help); Spark icon on TinkerBell's hand-over button | ui-ux.md | Confirmed 2026-12-09 |
| 2026-11-19 | Demo screenshot data: PM with Avengers as people and matching projects | `docs/recipes/run-and-screenshot.md` | Confirmed 2026-12-09 |
| 2026-11-19 | Tag and person numbers follow the selected status; plain click clears all other tag and person selections, status stays | ui-ux.md | Confirmed 2026-12-14 (generally; newer decisions take precedence) |
| 2026-11-19 | Title bar menu order: Settings, Scan phone, Database, Help, About | ui-ux.md | Confirmed 2026-12-14 (generally; newer decisions take precedence) |
| 2026-11-19 | Lists of all tags or people open as an upward popover on the "+N" button; never replace the line or switch the layout | ui-ux.md | Confirmed 2026-12-07 (part of "Layout stays put") |
| 2026-11-19 | All show/hide and state transitions fade in and out, quick but smooth | ui-ux.md | Confirmed 2026-12-09 |
| 2026-11-19 | Entry panel: Private, Inbox, Important as smart tags on top; Inbox review button removes the flag, fades the row, opens the next entry | ui-ux.md | Confirmed 2026-12-09 |
| 2026-11-19 | All checkboxes share one style (18 px, drawn tick, hover, focus ring, clickable label) | ui-ux.md | Confirmed 2026-12-09 |
| 2026-11-19 | Every person has their own color, picked like a tag color | ui-ux.md | Confirmed 2026-12-09 |
| 2026-11-19 | Hide eye on tags and people: 2 s cancellable, fade then collapse; hidden ones off Spark unless typed | ui-ux.md | Confirmed 2026-12-14 (generally; newer decisions take precedence) |
| 2026-11-19 | Default state gets no marking (Open has no dot) | ui-ux.md | Confirmed 2026-12-09 |
| 2026-11-19 | No Review list or tag: Inbox is the one list for unsorted and needs-attention entries | requirements.md, Help | Confirmed 2026-12-14 (generally; newer decisions take precedence) |
| 2026-11-20 | Folders group tags and people; entry panel chip rows like Spark | ui-ux.md (Folders) | Confirmed 2026-12-14 (generally; newer decisions take precedence) |
| 2026-11-20 | Tags never nest; folders group them (parent_id dropped by migration 013) | ui-ux.md, requirements.md | Confirmed 2026-12-14 (generally; newer decisions take precedence) |
| 2026-11-20 | Scrolling panes reserve their scrollbar; scrollbars use skin tokens everywhere | ui-ux.md | Confirmed 2026-12-14 (generally; newer decisions take precedence) |
| 2026-11-20 | Title bar: Phone menu (Scan, Send) replaces the sidebar Phone block; Database lives in Settings; entry panel order (snooze, status, flags, text, description, tags, people, due, handed to, repeat, calendar/delete row, More for metadata only) | ui-ux.md | Confirmed 2026-12-15 (generally) |
| 2026-11-20 | Inbox review button shows for every Inbox entry in any list and fades/folds in and out | ui-ux.md | Confirmed 2026-12-15 (generally) |
| 2026-11-20 | No status buttons above the list; status in the entry panel or by drag; All box aligned with row boxes | ui-ux.md (Mass actions) | Confirmed 2026-12-15 (generally) |
| 2026-11-20 | The phone side is only the Android app: no hosted web page, no PWA, no iPhone | phone-capture.md, requirements.md | Superseded by Pocket full-app R5 (iPhone), 2026-12-15 |
| 2026-11-20 | Checkboxes are switches (muted off, accent on) | ui-ux.md (List rows) | Confirmed 2026-12-15 (generally) |
| 2026-11-20 | Opening the morning brief in TinkerBell counts as done; Spark stops asking | requirements.md §7, Help | Confirmed 2026-12-15 (generally) |
| 2026-11-20 | Spark remembers only the size the user dragged; no automatic tall chin | ui-ux.md (Spark) | Confirmed 2026-12-15 (generally) |
| 2026-11-20 | Spark: tall window gives a multi-line field; extra lines are the description (grey, upright) | ui-ux.md (Spark) | Confirmed 2026-12-15 (generally) |
| 2026-11-20 | Spark: the full tag and person list opens in its own window outside Spark; Spark never resizes for it | ui-ux.md (Spark) | Unconfirmed |
| 2026-11-20 | Folder names normal weight; section headlines bold, bigger, further left | ui-ux.md (Folders) | Unconfirmed |
| 2026-11-20 | Folders can be hidden with the eye; they take their members with them | ui-ux.md (Folders) | Unconfirmed |
| 2026-11-20 | Row actions: selected or ticked rows get Done and Delete buttons with the agreed animations; Done all and Delete all ask first | ui-ux.md (Row actions) | Unconfirmed |
| 2026-11-20 | When the selected row leaves the list, the next one below is selected; rows below always glide up | ui-ux.md (Row actions) | Unconfirmed |
| 2026-11-20 | Title bar tab "Tasks" first; current tab yellow, not bold; messages and Undo move you from Settings, Help or About to the tasks | ui-ux.md (Title bar tabs) | Unconfirmed |
| 2026-11-20 | Row actions: open side zones on every row, small icon buttons glide in; calm Done and Delete animations | ui-ux.md (Row actions) | Unconfirmed |
| 2026-11-20 | Phone tab is a screen (explainer, app QR placeholder, buttons, stage); received tasks listed under the Received box | ui-ux.md, phone-capture.md | Unconfirmed |
| 2026-11-20 | No receipt code: sender shows its count, receiver shows big green Received (same count) or red Incomplete with the reason; old result cleared at the next transfer | phone-capture.md | Unconfirmed |
| 2026-11-20 | Tag PhoneDrop renamed FromPhone | phone-capture.md | Unconfirmed |
| 2026-11-20 | The Inbox list is renamed Review everywhere in the UI (#inbox still works) | ui-ux.md, Help | Unconfirmed |

| 2026-11-20 | Row checkboxes hover-reveal (Gmail style); Done all / Delete all only in a bulk bar while rows are ticked, on the matching sides | ui-ux.md, Help | Unconfirmed |
| 2026-11-20 | Pitch text leaves out theme and "not a replacement for ..." lines | recipes/marketing.md | Unconfirmed |
| 2026-11-20 | Pitch puts offline, portable, no account, local file, lightweight first | recipes/marketing.md | Unconfirmed |
| 2026-11-20 | Marketing recipe: vision, pitch rules, demo-data rules (mixed topics, one joke once, private entry, no "in 1 min"), fix UI flaws in source before shooting | recipes/marketing.md | Unconfirmed |
| 2026-11-20 | Spark: Inbox and the due date moved behind one fixed-width "▾" chip with a list above Spark; one overflow button per group (▾ options, +N tags, +N people) | ui-ux.md | Unconfirmed |
| 2026-11-20 | Bulk actions are two tall gutter buttons in the filter row, not a bar; list swaps fade instead of cutting | ui-ux.md | Unconfirmed |
| 2026-11-20 | Phone screen: tags shown as chips in the explainer, stage only when active and sized to content, 20 cycling test tasks tagged ToPhone | ui-ux.md, Help | Unconfirmed |
| 2026-11-20 | The only white is ivory (`--ivory`), including QR code backgrounds | ui-ux.md | Unconfirmed |
| 2026-11-20 | Release builds (desktop and APK) take the highest of VERSION-DESKTOP and VERSION-ANDROID, add 1 to the third number, commit it to main; phone About shows it. Phone text is ivory | android-app.md | Unconfirmed |
| 2026-11-20 | Phone out-of-date notice: the laptop is the master; it says so after a scan when the phone copy is older, or after Keep PC | phone-capture.md, Help | Unconfirmed |
| 2026-11-20 | Release workflows commit the version bump to `main` only after the build and tests worked | CLAUDE.md (workflow 3), workflows | Unconfirmed |
| 2026-11-21 | TinkerBell Pocket entry sheet: remembered tags and people, 5 tags and 3 people plus All lists, tag pop on a new entry | ui-ux.md, phone-capture.md | Unconfirmed |
| 2026-11-21 | Protection: optional, recovery key (not a master password), Windows login or password, 8+ characters, 1 s wait after a wrong try, no lockout | ui-ux.md, requirements.md | Unconfirmed |

| 2026-11-22 | Typed tags immediately selected; selected chips outrank popular suggestions; chip tiles glide; new captures collect tags and settle first; normal sorting resumes on returning to the list, with animated row movement in all apps | ui-ux.md | Unconfirmed |
| 2026-11-23 | Same feature, same result: similar features give similar results; briefing, snooze and Today rules are exactly the same on laptop and phone (one shared rule). | `docs/requirements.md` §2 | Unconfirmed |
| 2026-11-23 | Offline update hints: staleness nudge on the release cycle (2 weeks, from 24 Dec monthly, from 1 Mar every 2 months), "ask the publisher"; phone tells once per new PC version; sync tells once per PC + app version; revisit when publicly downloadable | requirements.md §14, CLAUDE.md | Unconfirmed |
| 2026-11-23 | Spark first start: one line, width for about 4 tags and 3 people; restart keeps the user's size; only the user's height makes it multi-line | ui-ux.md | Unconfirmed |
| 2026-11-23 | A new phone app stays compatible with an older exe for 3 months after a PC release or the next two PC releases (whichever is later), unless a significant update breaks it on purpose | requirements.md §14 | Confirmed 2026-12-15 |
| 2026-11-23 | Welcome tour replay from Help on PC and phone; the replay only reminds where encryption is managed, no decision; phone app is named TinkerBell Pocket. | `docs/ui-ux.md` Welcome tour and replay | Unconfirmed |
| 2026-11-23 | Welcome goodbye: panel shrinks into the fairy, flutters to the tray, Spark opens plain (no brief on day one); "But first" encryption choices turn yellow when picked, others passive; Spark's empty line always shows the Enter/Esc hint with key caps; Light fairy mark = Dark artwork with glow. | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-23 | Entry panel always matches a selected list row; an entry opened from elsewhere is selected in the list (scrolled to, or pinned on top), all animated | `docs/ui-ux.md` Row actions | Unconfirmed |
| 2026-11-23 | Entry panel tied to its row: pointer on the panel border, header echoes the row, content slides in from the row's side | `docs/ui-ux.md` Entry panel | Unconfirmed |
| 2026-11-23 | Row Done/Delete buttons also glide in on hover and out when it leaves | `docs/ui-ux.md` Row actions | Unconfirmed |
| 2026-11-23 | Divider between list and right panel is a draggable splitter, 320 to 720 px, width saved and kept | `docs/ui-ux.md` Entry panel | Unconfirmed |
| 2026-11-23 | Today pane rows show tags, people and hand-off like the list rows | `docs/ui-ux.md` Entry panel | Unconfirmed |
| 2026-11-23 | Important is a big "!" before the text on every list (PC and phone), never a tag among the tags | `docs/ui-ux.md` Entry panel | Unconfirmed |
| 2026-11-23 | About uses the full width; only the licence list scrolls (top and filter stay), unless it would get a third of the window or less | `docs/ui-ux.md` Screens and help | Unconfirmed |
| 2026-11-23 | Sorting is one "Sort by <mode>" chip; options drop down on hover or click and close once one is picked | `docs/ui-ux.md` List header | Unconfirmed |
| 2026-11-23 | Row Done/Delete buttons glide unhurried (about 0.4 s in, 0.3 s out) | `docs/ui-ux.md` List rows | Unconfirmed |
| 2026-11-23 | Done check mark takes the select box's slot after the box fades, never half in it | `docs/ui-ux.md` List rows | Unconfirmed |
| 2026-11-23 | Phone: the "!" sits in front of the tick box, centred in the space before it | `docs/ui-ux.md` Entry panel | Unconfirmed |
| 2026-11-23 | Phone header: logo top-left, title centred, menu top-right | `docs/styling-spec.md` | Unconfirmed |
| 2026-11-24 | Morning brief prompt is a popup above Spark (slides out and in); Spark keeps its size | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-24 | Spark has a pin needle: on top or normal window, remembered | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-23 | Phone: "Sent: did it work?" chip comes out above the input line (where tag suggestions appear), not in the header | phone-capture.md | Unconfirmed |
| 2026-11-24 | Marketing pack: only desktop, main, onboarding replay, phone and spark, Dark and Light; shown in the chat too | `docs/recipes/marketing.md` | Unconfirmed |
| 2026-12-01 | iOS build workflow `ios-app` is part of `/wf tb all` (replaces the 2026-11-24 rule) | `docs/recipes/ios-sideload.md` | Unconfirmed |
| 2026-11-24 | New entry in TinkerBell offers all tags and people to click, not only typing | ui-ux.md (Folders) | Unconfirmed |
| 2026-11-24 | Typed system words switch system tags, never create personal tags | ui-ux.md (Tags) | Unconfirmed |
| 2026-11-24 | Spark never changes height for messages: short ones fade over the line, standing problems are a warning chip that opens Settings | ui-ux.md (Spark) | Unconfirmed |
| 2026-11-24 | A typed `#every:…` lights the "▾" chip and shows in its list; no Repeat chip in the row | ui-ux.md (Spark) | Unconfirmed |
| 2026-11-24 | Every swap on Spark fades (suggestions/chips crossfade, chips fade out in place, list box fades) | ui-ux.md (Spark) | Unconfirmed |
| 2026-11-24 | Spark tells its own resize from a drag by size, not by time | ui-ux.md (Spark) | Unconfirmed |
| 2026-11-25 | Any bug is debugged by the agent itself (`recipes/self-debug.md`): offer it, ask for one OK, no rebuild-and-paste rounds with the owner | CLAUDE.md (Rules) | Unconfirmed |
| 2026-11-25 | Morning brief is a child extension of Spark: Spark first at start, brief ~1 s later, hidden/moves/pins with Spark | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | Row hover: darker morph (same colour when selected), wave-like button glide (in quick, out slower with a lag), Done effect about 0.55 s | `docs/ui-ux.md` (Row actions) | Unconfirmed |
| 2026-11-25 | Spark: a typed system word switches its chip fully on (no dashed look); clicking it removes the word | `docs/ui-ux.md` (Spark) | Unconfirmed |
| 2026-11-25 | Esc: first drops the typed text (red, falls, fades), then closes; same in New entry and Spark; ✕ Cancel and close in New entry | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | Adding tag/person: Enter creates a missing name, with a "New" chip and "Did you mean" look-alikes | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | Handed to: Tomorrow and Next Monday quick dates; action buttons look different from unset tags | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | Spark: a typed whole tag/person/system word lights its chip at once and moves forward; Esc restores; fly-outs start with New tag / New person | `docs/ui-ux.md` (Spark) | Unconfirmed |
| 2026-11-25 | Enter finishes a typed word like a space (existing: lights then saves; new: finishes only, second Enter saves) in Spark, New entry and Pocket | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | One panel, one row height and layout (one row or two rows for the whole panel; no-tag rows keep the title low; Today always two rows, the list switches when narrow) | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | Nothing in a list changes size by animation; rows and groups use `glide` (position only), never `flip` | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | Hover wave: row buttons and tint leave slowly (about 0.7 s, eased out); the tint is an opacity overlay | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | Title bar tab line: one element slides to the next tab and stretches on the way (leading edge fast, trailing edge slow); tab colours fade | `docs/ui-ux.md` | Unconfirmed |
| 2026-11-25 | Marketing text output: default Signal/WhatsApp plain text; markdown, email or others only when asked; the pictures always go with the text | `docs/recipes/marketing.md` | Unconfirmed |
| 2026-11-27 | Self-improving recipes: when a recipe did not run cleanly, ask him before changing it; update recipe and Verified line on his yes | CLAUDE.md (Recipes improve themselves) | Unconfirmed |
| 2026-11-27 | Every open phone line imported on the PC lands in the Inbox; the phone adds no Inbox word | phone.rs, architecture.md, requirements.md | Unconfirmed |
| 2026-11-30 | TinkerBell Pocket entry sheet is two rows: what is on, and one sideways-scrolling row of tags and people with scroll arrows; a Due button opening a list upward; empty top row keeps a # + slot; less text | ui-ux.md, phone-capture.md | Unconfirmed |
| 2026-11-30 | TinkerBell Pocket scope row: tags and people with open counts replace the status tabs; one tap shows one tag or person; status views live in the menu | ui-ux.md, phone-capture.md | Unconfirmed |
| 2026-11-30 | CLAUDE.md holds the index of recipes (when he asks for X, read Y); a new recipe gets its row there and in docs/README.md | CLAUDE.md (Recipes: where they live) | Unconfirmed |
| 2026-11-30 | Layout stability is scoped: list rows and the phone entry sheet keep a fixed size; Dungeon Draft's strict row rule is not copied (TinkerBell and Vor-Freude stay adaptive) | `docs/ui-ux.md` (Layout stays put) | Confirmed 2026-12-07 (part of "Layout stays put") |
| 2026-11-30 | Keep every repo clean of private and work-related things; ask the owner when unsure | CLAUDE.md (Keep the repo clean) | Unconfirmed |
| 2026-11-30 | Row buttons start leaving sooner after the mouse leaves: short hold (about 0.3 of the fade), hover-leave delay 50 ms, hold about 0.5 of the fade; a quick pass still shows move in, halt, move out | docs/ui-ux.md (row buttons) | Unconfirmed |
| 2026-11-30 | Settings switch "Done on the right": Done/Reinstate and Delete trade sides | docs/ui-ux.md (row buttons) | Unconfirmed |
| 2026-11-30 | The Undo box stays while hovered; its display time restarts on leave | docs/ui-ux.md | Unconfirmed |
| 2026-11-30 | Sort menu: a click never closes it, 0.4 s grace on leave; new sort "Due" | docs/ui-ux.md | Unconfirmed |
| 2026-11-30 | Today "Apply filter" button: brief as the list, clean filters, sorted by Due | docs/ui-ux.md | Unconfirmed |
| 2026-11-30 | Two corner sizes (6px small, 10px large) as tokens, no pills, circles only for real circles; window buttons share the look in Spark and TinkerBell | docs/ui-ux.md (Corners) | Unconfirmed |\n
| 2026-12-01 | One "more choices behind a click" icon: small ▾ after the label (Due ▾, Sort by ▾, More ▾) | docs/ui-ux.md | Unconfirmed |
| 2026-12-01 | Hidden tags and people: also off Spark type-ahead; on the phone behind a Show hidden button in the All lists | ui-ux.md, Help | Unconfirmed |
| 2026-12-01 | Today: day headers (Today, Tomorrow, In N days) replace the due text on rows; overdue rows keep it | docs/ui-ux.md | Unconfirmed |
| 2026-12-02 | Find bar: a word also matches a whole tag name, ignoring case; `#word` matches tags only; an empty result with filters on blinks the filter chips red | ui-ux.md | Unconfirmed |
| 2026-12-03 | The typed search term shows as a removable chip with the filters; the chip, the search line and Clear stay in sync | ui-ux.md | Unconfirmed |
| 2026-12-03 | Row gutter beside a row: hover summons the Done/Delete buttons like the row, a click there acts at once | ui-ux.md | Unconfirmed |
| 2026-12-02 | Row chips shrink to 5 letters before folding into +N; hand-off chip is kept before people | ui-ux.md | Unconfirmed |
| 2026-12-02 | Setting a follow-up, snooze or never-remind takes the entry out of Review (Inbox flag cleared) | ui-ux.md | Unconfirmed |
| 2026-12-07 | Wherever room is short (Spark, list rows, Today): tags and people share it at about 2:1, tags winning; a known #tag, +person or keyword is coloured in the line while typed | ui-ux.md | Unconfirmed |
| 2026-12-14 | UI and UX rules live in `docs/ui-ux.md`, not in CLAUDE.md; CLAUDE.md only points there | CLAUDE.md, docs/ui-ux.md | Confirmed 2026-12-14 (his own request) |
| 2026-12-14 | Claim a chunk at once, before the plan: In progress + Owner pushed to `main` (replaces claiming after his OK) | CLAUDE.md (Workflow per chunk) | Unconfirmed |
| 2026-12-15 | Tab in the New entry row completes the typed #tag or +name like Spark, never jumps to Cancel | ui-ux.md | Unconfirmed |
| 2026-12-15 | Subagents allowed only for chunk work he asked for: one worker per chunk, at most Sonnet 5.5 at medium, ask before heavier; the live session governs | CLAUDE.md (Rules), docs/recipes/chunk-implementation.md | Unconfirmed |

| 2026-12-16 | Windows, Android APK/AAB and iOS builds publish versioned public prereleases directly to Releases, avoiding Actions artifact storage; versioning stays as before, update checking stays offline | CLAUDE.md, workflows, recipes/build-release.md, recipes/ios-sideload.md, requirements.md §14 | Unconfirmed |
| 2026-12-16 | Owner uploads: batches of files are delivered as one zip of subfolders with fewer than 90 files each (GitHub web upload limit) | CLAUDE.md | Unconfirmed |
