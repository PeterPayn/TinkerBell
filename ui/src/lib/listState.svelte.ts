import { captureCard } from "../../../phone/motion.js";
import { ms } from "./motion";
import { onMount, tick, untrack } from "svelte";
import { type Fx } from "./rowfx";
import { PHONE_DROP_TAG } from "./phoneimport";
import { reveals } from "./reveal.svelte";
import { helpMode, setHelp, installHelpMode, describeClick } from "./helpmode.svelte";
import { MIME } from "./dnd";
import { dayKey, dueLabel, endOfDay, inToday, shownWhen, SOON_DAYS } from "../../../phone/snooze.js";
import { api, onEntriesChanged, onFolderImport, type BriefWindow, type ShellStatus, type List, type Status, type PersonCount, type Row, type Sort, type TagNode, type FolderNode, type SavedView, type ViewSpec, type UpdateNudge } from "./api";
import { describe, listenForDrops } from "./drop";
import { createUndo } from "./undo.svelte";
import { createMassActions } from "./massActions";
import { createPanelLayout } from "./panelLayout.svelte";
import { errorText } from "./errors";

export function createListState() {
  const lists: { id: List; label: string }[] = [
    { id: "all", label: "All open" },
    { id: "inbox", label: "Review" },
    { id: "open", label: "Open" },
    { id: "waiting", label: "Waiting" },
    { id: "done", label: "Done" },
    { id: "deleted", label: "Deleted" },
  ];
  const sorts: { id: Sort; label: string }[] = [
    { id: "created", label: "Created" },
    { id: "modified", label: "Modified" },
    { id: "status", label: "Status" },
    { id: "tag", label: "Tag" },
    { id: "due", label: "Due" },
  ];

  let list = $state<List>("open");
  const emptyLines: Record<List, string> = {
    all: "All clear. Nothing open right now.",
    inbox: "Review is empty. Everything is sorted.",
    open: "Nothing open. Enjoy the quiet.",
    waiting: "Nobody is keeping you waiting.",
    done: "Nothing done yet. It starts with one.",
    deleted: "The bin is empty.",
    brief: "Brief done. Nothing else needs you today.",
  };
  const listLabel = (l: List) => (l === "brief" ? "Morning brief" : lists.find((x) => x.id === l)?.label);
  const emptyLine = () =>
    query ? "Nothing found." : filters.length + personFilters.length + tagFolderFilters.length + personFolderFilters.length > 0 ? "Nothing matches these filters." : emptyLines[list];
  let sort = $state<Sort>("created");
  // The sort menu: one chip with the current mode. Hovering opens it (a click or Enter does too); picking a mode closes
  // it and keeps it shut until the mouse leaves, so the list can resort in view.
  let sortOpen = $state(false);
  let sortPicked = $state(false);
  const sortLabel = $derived(sorts.find((s) => s.id === sort)?.label ?? "");
  function pickSort(id: Sort) {
    sortOpen = false;
    sortPicked = true;
    if (id === sort) return;
    captureTop = [];
    sort = id;
    void load();
  }
  let query = $state("");
  // The On phone filter: only entries linked to a phone (PF3). `phoneIds` is every linked entry, for the phone mark.
  let onPhone = $state(false);
  let phoneIds = $state<Set<number>>(new Set());
  // How each linked entry stands with the phone: both (in sync), pending (a change waits to go), to_phone (one-way).
  let phoneStates = $state<Map<number, string>>(new Map());
  let rows = $state<Row[]>([]);
  // Counts up when a list with active filters turns up empty; the filter chips answer with a short red blink.
  let blinkTick = $state(0);
  let counts = $state<Partial<Record<List, number>>>({});
  // Beside the Morning brief and End of day buttons; shown only above 0.
  let briefCount = $state(0);
  let eodCount = $state(0);
  let error = $state("");
  let selected = $state<number | null>(null);
  let drawer = $state(false);
  // Picking a list closes the drawer (below 760 px).
  $effect(() => {
    void [list, showHelp, showSettings, showAbout, showPhone, showBatch];
    drawer = false;
  });
  // The morning brief is a smart list in the normal list view (N45): same filters, rows and Detail.
  // `briefWin` is the local day it is for; the first row is picked when the brief opens.
  let briefWin = $state<BriefWindow | null>(null);
  let pickFirst = false;
  // Offline update nudge (no network): a dot on About once the release cycle has passed.
  let nudge = $state<UpdateNudge | null>(null);
  const loadNudge = () => api.updateNudge().then((n) => (nudge = n)).catch(() => {});
  loadNudge();
  async function dismissNudge() {
    await api.dismissUpdateNudge().catch(() => {});
    loadNudge();
  }
  let showEndOfDay = $state(false);
  let screen = $state<"tasks" | "settings" | "phone" | "help" | "about" | "batch">("tasks");
  const showHelp = $derived(screen === "help");
  const showSettings = $derived(screen === "settings");
  const showAbout = $derived(screen === "about");
  const showPhone = $derived(screen === "phone");
  // LLM batch (LB2): a Tasks sub-screen, opened next to "+ New entry".
  const showBatch = $derived(screen === "batch");
  // A mass action waits here for the person's OK (more than one entry at once).
  let ask = $state<{ title: string; text: string; action: string; danger: boolean; run: () => Promise<void> } | null>(null);
  let tags = $state<TagNode[]>([]);
  // Folders group tags, and separately people, in the sidebar. Their numbers follow the status too.
  let tagFolders = $state<FolderNode[]>([]);
  let personFolders = $state<FolderNode[]>([]);
  const colorOf = $derived(new Map(tags.map((t) => [t.name, t.color])));
  let filters = $state<number[]>([]);
  // Saved views: named filters in the sidebar. They follow nothing; the list is loaded on refresh.
  let views = $state<SavedView[]>([]);
  // People are a flat list with their own filter. It combines with the tag filter (AND).
  let persons = $state<PersonCount[]>([]);
  // The eye in a section header lists the hidden tags (or people) again, muted.
  let showHiddenTags = $state(false);
  let showHiddenPersons = $state(false);
  const personColor = $derived(new Map(persons.map((p) => [p.name, p.color])));
  let personFilters = $state<number[]>([]);
  // A folder as a filter: any tag (or person) inside it matches. It combines with everything else (AND).
  let tagFolderFilters = $state<number[]>([]);
  let personFolderFilters = $state<number[]>([]);
  let search = $state<HTMLInputElement>();
  let notice = $state("");
  let noticeTimer: ReturnType<typeof setTimeout>;
  // Startup messages that stay until the next start: failed settings, read-only database.
  let alert = $state("");
  let version = $state(0);

  api.status().then((s: ShellStatus) => {
    alert = s.note ?? "";
  });

  // Newest request wins, so a slow answer never overwrites a newer one.
  let seq = 0;
  let captureTop: number[] = [];
  // Rows shown on top only because they were pinned (not part of the list itself).
  let pinned = $state<number[]>([]);
  // Entries pinned by `show` (opened from Today, Spark, Undo). They leave again once the selection moves on.
  const forced = new Set<number>();
  // Forced rows outside the list's filter wear a pin and a soft glow while they are pinned.
  let marked = $state<number[]>([]);
  let lastSel: number | null = null;
  $effect(() => {
    const now = selected;
    const prev = lastSel;
    lastSel = now;
    if (prev === null || prev === now || !forced.has(prev)) return;
    forced.delete(prev);
    captureTop = captureTop.filter((x) => x !== prev);
    untrack(() => {
      if (!marked.includes(prev)) return;
      // First the pin slides out and the glow fades; then the row fades out and the rows below glide up.
      marked = marked.filter((x) => x !== prev);
      setTimeout(() => {
        if (selected === prev) {
          // Picked again in the meantime: it stays, pin and all.
          forced.add(prev);
          captureTop = [prev, ...captureTop];
          marked = [...marked, prev];
          return;
        }
        if (!pinned.includes(prev)) return;
        pinned = pinned.filter((x) => x !== prev);
        rows = rows.filter((r) => r.id !== prev);
      }, ms());
    });
  });
  let captureContext = "";
  const context = () => JSON.stringify([list, sort, query, filters, personFilters, tagFolderFilters, personFolderFilters]);
  async function load() {
    const mine = ++seq;
    try {
      let win: BriefWindow | undefined;
      if (list === "brief") {
        const now = await api.now();
        // The selected entry stays while it is edited; it leaves on snooze, done, delete or Next.
        win = { today_end: endOfDay(now), soon_end: endOfDay(now, SOON_DAYS), keep: selected };
      }
      const all = await api.browse(list, query, sort, filters, personFilters, tagFolderFilters, personFolderFilters, win);
      const states = await api.syncStates().catch(() => [] as { id: number; state: string }[]);
      const linked = new Set(states.map((x) => x.id));
      const found = onPhone ? all.filter((r) => linked.has(r.id)) : all;
      if (mine === seq) {
        phoneIds = linked;
        phoneStates = new Map(states.map((x) => [x.id, x.state]));
        briefWin = win ?? null;
        if (captureContext !== context()) captureTop = [];
        // A capture, or an entry opened from outside the list (Today, Spark, Undo), stays visible on top
        // even when the current list, filter or search would exclude it.
        const missing = captureTop.filter((id) => !found.some((r) => r.id === id));
        const extra = (await Promise.all(missing.map((id) => api.row(id).catch(() => null)))).filter((r): r is Row => r !== null);
        if (mine !== seq) return;
        pinned = extra.map((r) => r.id);
        marked = marked.filter((id) => pinned.includes(id));
        rows = [...found, ...extra].sort((a, b) => {
          const x = captureTop.indexOf(a.id), y = captureTop.indexOf(b.id);
          return x >= 0 || y >= 0 ? (x < 0 ? Infinity : x) - (y < 0 ? Infinity : y) : 0;
        });
        version++;
        error = "";
        const filtered = onPhone || list !== "all" || filters.length + personFilters.length + tagFolderFilters.length + personFolderFilters.length > 0;
        if (rows.length === 0 && filtered) blinkTick++;
        if (pickFirst) {
          pickFirst = false;
          const first = rows.find((r) => !(r.private && !reveals.get(r.id))) ?? rows[0];
          if (first) await open(first);
        }
      }
    } catch (e) {
      if (mine === seq) error = errorText(e);
    }
  }

  /** Opens the morning brief: the brief list with its first entry selected. Looking at it is doing it. */
  async function openBrief(pick = true) {
    view("list");
    pickFirst = pick;
    // The brief starts clean: tag, person and folder filters and the search are removed.
    // A filter clicked afterwards is added on top of the brief.
    filters = [];
    personFilters = [];
    tagFolderFilters = [];
    personFolderFilters = [];
    query = "";
    sort = "due"; // the order of the Today panel
    if (list === "brief") void load();
    else list = "brief";
    try {
      await api.briefAnswer(dayKey(await api.now()), "yes");
    } catch {
      // Spark only asks again; nothing is lost.
    }
  }

  // Rows in the brief come grouped by the core; the headers follow the same rule.
  const briefTitles = ["Due today and overdue", `Due in the next ${SOON_DAYS} days`, "Sitting untouched", "Added today"];
  const rowGroups = $derived.by(() => {
    const w = briefWin;
    if (list !== "brief" || !w) return [{ key: "all", title: "", rows }];
    // A pinned entry sits on top of the brief, above the groups.
    const top = rows.filter((r) => pinned.includes(r.id));
    // Same rule as the core: snoozed entries are not in the brief, so "soon" is the follow-up.
    // "Added today" (core `added_today`): new, still in the Inbox, no date, no snooze.
    const added = (r: Row) => r.inbox && r.status === "open" && r.follow_up_at === null && r.snooze_until === null && !r.snooze_never && r.created_at > w.today_end - 86400;
    const groupOf = (r: Row) => (inToday(parts(r), nowSecs, w.today_end) ? 0 : added(r) ? 3 : r.follow_up_at !== null && r.follow_up_at <= w.soon_end ? 1 : 2);
    const rest = rows.filter((r) => !pinned.includes(r.id));
    return [{ key: "pin", title: "", rows: top }, ...[0, 3, 1, 2].map((g) => ({ key: `g${g}`, title: briefTitles[g], rows: rest.filter((r) => groupOf(r) === g) }))]
      .filter((g) => g.rows.length > 0);
  });

  let countsSeq = 0;
  async function loadCounts() {
    const mine = ++countsSeq;
    const now = await api.now();
    // The two button numbers ignore the filters: they say what is waiting, not what is shown.
    const [next, brief, eod] = await Promise.all([
      api.listCounts(filters, personFilters, tagFolderFilters, personFolderFilters),
      api.briefCount(endOfDay(now), endOfDay(now, SOON_DAYS)).catch(() => 0),
      api.endOfDayCount().catch(() => 0),
    ]);
    if (mine === countsSeq) {
      counts = next;
      briefCount = brief;
      eodCount = eod;
    }
  }

  $effect(() => {
    // Re-run when any of the choices change.
    void [list, sort, query, filters, personFilters, tagFolderFilters, personFolderFilters, onPhone];
    load();
  });

  $effect(() => {
    // The list counts only follow the tag filter, not each keystroke.
    void [filters, personFilters, tagFolderFilters, personFolderFilters];
    loadCounts();
  });

  $effect(() => {
    // The End of day number drops when the celebration opens and is read again when it closes.
    void showEndOfDay;
    loadCounts();
  });

  $effect(() => {
    // Tag and person numbers follow the selected status.
    void list;
    loadTags();
    loadPersons();
  });

  onMount(async () => {
    // Repeating entries that came due while the app was closed.
    try {
      await api.runRecurrences(dayKey(await api.now()));
    } catch {
      // A failed run only means the copies come at the next try.
    }
    await Promise.all([loadCounts(), loadTags(), loadPersons(), loadViews()]);
    // Open on the Inbox when it has something, else on Open.
    if ((counts.inbox ?? 0) > 0) list = "inbox";
    search?.focus();
    // A write elsewhere (Spark, the minute job, an import): an unfocused window refreshes at once,
    // so a list on a second screen is never stale. The focused window made the change itself.
    let changeTimer: ReturnType<typeof setTimeout> | undefined;
    onEntriesChanged(() => {
      if (document.hasFocus()) return;
      clearTimeout(changeTimer);
      changeTimer = setTimeout(refresh, 150); // a burst of writes is one refresh
    });
    // Back in focus: refresh too (also covers the dev server, which sends no events).
    window.addEventListener("focus", () => {
      // The selected entry keeps its place; other pins go.
      captureTop = captureTop.filter((id) => id === selected);
      refresh();
      goto();
    });
    goto();
  });

  onMount(() => {
    const stopDrops = listenForDrops(imported);
    const stopFolder = onFolderImport((r) => imported(describe(r)));
    return () => {
      stopDrops();
      stopFolder();
    };
  });

  // Selection, new entries, and drag and drop (N15). All status moves are legal.
  let checked = $state<Set<number>>(new Set());
  let lastChecked = -1;
  let adding = $state(false);
  let newEntry = $state<{ focus: () => void }>();
  const allChecked = $derived(rows.length > 0 && rows.every((r) => checked.has(r.id)));
  const someChecked = $derived(checked.size > 0 && !allChecked);
  const statusDrop: Partial<Record<List, { status: Status; label: string }>> = {
    open: { status: "open", label: "Open" },
    waiting: { status: "waiting", label: "Waiting" },
    done: { status: "done", label: "Done" },
  };
  const plural = (n: number) => (n === 1 ? "1 entry" : `${n} entries`);

  // Entries that left the list (filter, search, status change) lose their check mark.
  $effect(() => {
    const here = new Set(rows.map((r) => r.id));
    if ([...checked].some((id) => !here.has(id))) checked = new Set([...checked].filter((id) => here.has(id)));
  });

  // The help screen opens filtered to what the help mode was pointed at ("" shows everything).
  let helpTopic = $state("");
  const inView = $derived(showHelp || showSettings || showAbout || showPhone || showBatch);

  function view(v: "help" | "settings" | "about" | "phone" | "batch" | "list") {
    screen = v === "list" ? "tasks" : v;
    if (v !== "help") helpTopic = "";
    selected = null;
  }

  // Help mode (the yellow ?): a click on anything with a help text opens the help for it. A click on
  // something without one offers a small note box; saving it adds an Inbox entry for the developer.
  let note = $state<{ x: number; y: number; what: string } | null>(null);
  const screenName = $derived(showHelp ? "Help" : showSettings ? "Settings" : showAbout ? "About" : showPhone ? "Phone" : showBatch ? "LLM batch" : list === "brief" ? "Morning brief" : "Entry list");
  onMount(() =>
    installHelpMode((topic, e) => {
      if (!topic) {
        note = { x: e.clientX, y: e.clientY, what: describeClick(e.target as HTMLElement) };
        return;
      }
      note = null;
      setHelp(false);
      helpTopic = topic;
      view("help");
    }),
  );
  $effect(() => {
    if (!helpMode.on) note = null;
  });

  async function saveNote(text: string) {
    const n = note;
    if (!n) return;
    try {
      const tag = await api.findOrCreateTag("help-request");
      await api.createEntry(`Contact the developer: please explain ${n.what} (screen: ${screenName}). I wrote: ${text}`, [tag.id], false, true);
      refresh();
    } catch (e) {
      say(`Could not save the note: ${e}`);
    }
  }

  function toggleCheck(e: MouseEvent, i: number) {
    const next = new Set(checked);
    const on = !next.has(rows[i].id);
    const [from, to] = e.shiftKey && lastChecked >= 0 ? [Math.min(lastChecked, i), Math.max(lastChecked, i)] : [i, i];
    for (let k = from; k <= to; k++) {
      if (on) next.add(rows[k].id);
      else next.delete(rows[k].id);
    }
    lastChecked = i;
    checked = next;
    // Ticking starts a multi-select: the focused row (red frame, entry panel) lets go, so the panel goes neutral.
    if (next.size > 0) selected = null;
  }
  // With something already ticked, a click anywhere on a row ticks or unticks it. Otherwise it opens the entry.
  function rowClick(e: MouseEvent, r: Row, i: number) {
    if (checked.size > 0 || e.target instanceof HTMLInputElement) toggleCheck(e, i);
    else void open(r);
  }
  const checkAll = () => (checked = allChecked ? new Set() : new Set(rows.map((r) => r.id)));

  function dragStart(e: DragEvent, r: Row) {
    const dt = e.dataTransfer;
    if (!dt) return;
    const ids = checked.has(r.id) ? rows.filter((x) => checked.has(x.id)).map((x) => x.id) : [r.id];
    dt.setData(MIME, JSON.stringify(ids));
    dt.effectAllowed = "move";
    if (ids.length > 1) {
      const ghost = document.createElement("div");
      ghost.className = "drag-ghost";
      ghost.textContent = plural(ids.length);
      document.body.appendChild(ghost);
      dt.setDragImage(ghost, 12, 12);
      setTimeout(() => ghost.remove());
    }
  }

  // Which buttons a row shows: Done and Delete; in Done the left one reopens; in Deleted only Restore.
  const leftFx = $derived<Fx>(list === "deleted" ? "restore" : list === "done" ? "reopen" : "done");
  const leftLabel = $derived(list === "deleted" ? "Restore" : list === "done" ? "Reopen" : "Done");

  // When the selected entry leaves the list (done, deleted, filter, search), the next one below is selected,
  // or the one above when it was the last. Private rows that are still blurred are skipped.
  let lastIds: number[] = [];
  $effect(() => {
    const ids = rows.map((r) => r.id);
    const gone = selected !== null && !ids.includes(selected) ? lastIds.indexOf(selected) : -1;
    // Hard rule: the panel on the right always shows a row of the list. A selection that was never a row drops.
    if (selected !== null && !ids.includes(selected) && gone < 0) selected = null;
    if (gone >= 0 && selected !== null) {
      const now = new Map(rows.map((r) => [r.id, r]));
      const fit = (id: number) => {
        const r = now.get(id);
        return r !== undefined && !(r.private && !reveals.get(id));
      };
      selected = lastIds.slice(gone + 1).find(fit) ?? lastIds.slice(0, gone).reverse().find(fit) ?? null;
    }
    lastIds = ids;
  });

  const ticked = () => rows.filter((r) => checked.has(r.id)).map((r) => r.id);

  async function startNew() {
    adding = true;
    await tick();
    newEntry?.focus();
  }
  /** A new entry was made in the New entry row (NewEntry.svelte): it stays on top and the capture motion plays. */
  async function newSaved(id: number, origin: DOMRect, chips: HTMLElement[]) {
    captureTop.unshift(id);
    captureContext = context();
    say("Entry added.");
    await load();
    await tick();
    const row = document.querySelector<HTMLElement>(`.row[data-id="${id}"]`);
    if (row) {
      row.scrollIntoView({ block: "nearest" });
      void captureCard(row, origin, chips);
    }
    loadCounts(); loadTags(); loadPersons();
  }

  /** Anything that wants to show itself (a message, an Undo) brings you back to the tasks from Settings, Help or About. */
  const surface = () => {
    if (showSettings || showHelp || showAbout) view("list");
  };

  function say(message: string) {
    surface();
    notice = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = ""), 7000);
  }

  /** The Phone screen's "Show in Tasks": the list, filtered by the tag the phone lines carry. */
  async function showFromPhone() {
    const t = tags.find((x) => x.name === PHONE_DROP_TAG);
    // Lines ticked on the phone arrive done, and "All" holds only open tasks: open the status that holds most of them.
    let best: List = "all";
    let most = 0;
    if (t) {
      for (const l of ["inbox", "open", "waiting", "done"] as List[]) {
        const n = (await api.tagCounts(l)).find((x) => x.id === t.id)?.count ?? 0;
        if (n > most) [best, most] = [l, n];
      }
    }
    view("list");
    list = best;
    personFilters = [];
    tagFolderFilters = [];
    personFolderFilters = [];
    filters = t ? [t.id] : [];
  }

  function imported(message: string) {
    say(message);
    refresh();
  }

  // Spark can send this window to an entry ("Do now"), the brief, help, or Settings (its warning chip).
  async function goto() {
    const target = await api.gotoTake();
    if (target === "brief") {
      void openBrief();
    } else if (target === "settings") {
      view("settings");
    } else if (target?.startsWith("help:")) {
      helpTopic = target.slice(5);
      view("help");
    } else if (target?.startsWith("entry:")) {
      if (inView) view("list");
      await show(Number(target.slice(6)));
    }
  }

  const parts = (r: Row) => ({ due: r.follow_up_at, snooze: r.snooze_until, never: r.snooze_never, timing: r.timing_at });
  const countList = (): List => (list === "brief" ? "all" : list);

  async function loadTags() {
    // The brief has no status of its own: its tag numbers are those of All open.
    const next = await api.sidebarTags(countList());
    tags = next.items;
    tagFolders = next.folders;
    if (tagFolderFilters.some((id) => !tagFolders.some((f) => f.id === id))) tagFolderFilters = tagFolderFilters.filter((id) => tagFolders.some((f) => f.id === id));
    // A filter on a deleted tag drops out.
    const live = new Set(tags.map((t) => t.id));
    if (filters.some((id) => !live.has(id))) filters = filters.filter((id) => live.has(id));
  }

  async function loadViews() {
    try {
      views = await api.listViews();
    } catch {
      // The sidebar keeps the last list; the next refresh tries again.
    }
  }

  /** Applies a view: its status and filters replace the current ones. */
  function applyView(spec: ViewSpec) {
    list = spec.list;
    filters = spec.tag_ids;
    personFilters = spec.person_ids;
    tagFolderFilters = spec.tag_folder_ids;
    personFolderFilters = spec.person_folder_ids;
    view("list");
  }
  const currentSpec = $derived<ViewSpec>({ list, tag_ids: filters, person_ids: personFilters, tag_folder_ids: tagFolderFilters, person_folder_ids: personFolderFilters });

  async function loadPersons() {
    const next = await api.sidebarPeople(countList());
    persons = next.items;
    personFolders = next.folders;
    if (personFolderFilters.some((id) => !personFolders.some((f) => f.id === id))) personFolderFilters = personFolderFilters.filter((id) => personFolders.some((f) => f.id === id));
    // A filter on a deleted person drops out.
    const live = new Set(persons.map((p) => p.id));
    if (personFilters.some((id) => !live.has(id))) personFilters = personFilters.filter((id) => live.has(id));
  }

  function refresh() {
    load();
    loadCounts();
    loadTags();
    loadPersons();
  }

  // A plain click in the sidebar selects just that one (a second click on the only one clears it);
  // Ctrl+click adds it to or removes it from the selection. The ✕ chips above the list always remove.
  function pickFilter(list: number[], id: number): number[] {
    return list.includes(id) ? list.filter((f) => f !== id) : [...list, id];
  }
  // A plain click keeps only that one, tag or person alike; the status stays.
  const noFolders = () => !tagFolderFilters.length && !personFolderFilters.length;
  function togglePersonFilter(id: number, additive = true) {
    const away = inView; // a click on a tag or person leaves Settings, Help and the like, and applies, never toggles off
    if (away) view("list");
    const only = !away && personFilters.length === 1 && personFilters[0] === id && filters.length === 0 && noFolders();
    if (!additive) {
      filters = [];
      tagFolderFilters = [];
      personFolderFilters = [];
    }
    personFilters = additive ? pickFilter(personFilters, id) : only ? [] : [id];
  }

  function toggleFilter(id: number, additive = true) {
    const away = inView; // a click on a tag or person leaves Settings, Help and the like, and applies, never toggles off
    if (away) view("list");
    const only = !away && filters.length === 1 && filters[0] === id && personFilters.length === 0 && noFolders();
    if (!additive) {
      personFilters = [];
      tagFolderFilters = [];
      personFolderFilters = [];
    }
    filters = additive ? pickFilter(filters, id) : only ? [] : [id];
  }

  /** A folder as a filter. Plain click: just this folder (like a tag); Ctrl+click: add it to the other filters. */
  function toggleFolderFilter(kind: "tag" | "person", id: number, additive = true) {
    const away = inView; // a click on a tag or person leaves Settings, Help and the like, and applies, never toggles off
    if (away) view("list");
    const mine = kind === "tag" ? tagFolderFilters : personFolderFilters;
    const only = !away && mine.length === 1 && mine[0] === id && filters.length === 0 && personFilters.length === 0 && (kind === "tag" ? personFolderFilters : tagFolderFilters).length === 0;
    if (!additive) {
      filters = [];
      personFilters = [];
      tagFolderFilters = [];
      personFolderFilters = [];
    }
    const next = additive ? pickFilter(mine, id) : only ? [] : [id];
    if (kind === "tag") tagFolderFilters = next;
    else personFolderFilters = next;
  }

  async function addTag(name: string) {
    try {
      await api.createTag(name);
    } catch (e) {
      say(errorText(e));
    }
    refresh();
  }

  async function addFolder(kind: "tag" | "person", name: string) {
    try {
      await api.createFolder(kind, name);
    } catch (e) {
      say(errorText(e));
    }
    refresh();
  }

  async function addPerson(name: string) {
    try {
      await api.findOrCreatePerson(name);
    } catch (e) {
      say(errorText(e));
    }
    refresh();
  }

  /** A private row reveals on click; the panel then shows the real text. */
  async function open(r: Row) {
    try {
      if (r.private && !reveals.get(r.id)) await reveals.show(r.id);
    } catch (e) {
      error = errorText(e);
    }
    selected = r.id;
  }

  // The entry panel's content slides in from the side of the new row: from below when it is further down the list.
  let swapFrom = $state(0);
  let prevSel: number | null = null;
  $effect(() => {
    const now = selected;
    untrack(() => {
      const a = prevSel === null ? -1 : rows.findIndex((r) => r.id === prevSel);
      const b = now === null ? -1 : rows.findIndex((r) => r.id === now);
      swapFrom = a < 0 || b < 0 || a === b ? 0 : b > a ? 18 : -18;
    });
    prevSel = now;
  });

  const scrollToSel = () => document.querySelector(".row.sel")?.scrollIntoView({ block: "nearest", behavior: ms() ? "smooth" : "auto" });

  /** Opens an entry from anywhere (Today, Spark, Undo) the same way: a row already in the list is selected
   *  and scrolled into view; any other is pinned on top of the list (fading in) and selected. */
  async function show(id: number) {
    if (!rows.some((r) => r.id === id)) {
      captureTop = [id, ...captureTop.filter((x) => x !== id)];
      captureContext = context();
      forced.add(id);
      await load();
      if (pinned.includes(id)) marked = [...marked, id];
    }
    const r = rows.find((x) => x.id === id);
    if (!r) return;
    await open(r);
    await tick();
    scrollToSel();
  }

  // Inbox review: the entry loses its Inbox flag, the next one opens at once. In the Inbox list the row fades out and the gap closes smoothly;
  // in any other list the row stays and the next row opens. In the brief, Next takes the entry out of today's brief (no reason asked);
  // it stays overdue in the lists and comes back tomorrow if it still needs attention.
  const fadeMs = ms;
  let leavingId = $state<number | null>(null);
  async function reviewNext() {
    const id = selected;
    if (id === null || leavingId !== null) return;
    const i = rows.findIndex((r) => r.id === id);
    const next = rows[i + 1] ?? rows[i - 1] ?? null;
    const leaves = list === "inbox" || list === "brief";
    if (leaves) leavingId = id;
    try {
      if (list === "brief") await api.briefNext(id);
      else await api.updateEntry(id, { inbox: false });
    } catch (e) {
      error = errorText(e);
      leavingId = null;
      return;
    }
    if (next) await open(next);
    else if (leaves) selected = null;
    await tick();
    scrollToSel();
    await new Promise((done) => setTimeout(done, fadeMs()));
    await load();
    loadCounts();
    loadTags();
    loadPersons();
    leavingId = null;
  }

  function deleted(id: number) {
    offerUndo("Entry deleted.", async () => {
      await api.restoreEntry(id);
      await show(id);
    });
    refresh();
  }

  // A focused check box, button or file field is not typing: "/" and the arrow keys still work there.
  const NOT_TEXT = new Set(["checkbox", "radio", "button", "submit", "file", "range", "color"]);
  const typing = (target: EventTarget | null) =>
    (target instanceof HTMLInputElement && !NOT_TEXT.has(target.type)) || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;

  async function focusSearch() {
    if (inView) {
      view("list");
      await tick();
    }
    search?.focus();
    search?.select();
  }

  function onKey(e: KeyboardEvent) {
    if (ask !== null) return;
    if (undoState.handleKey(e, typing)) return;
    if ((e.key === "/" && !typing(e.target)) || (e.key === "f" && e.ctrlKey)) {
      e.preventDefault();
      void focusSearch();
    } else if (e.key === "?" && !typing(e.target)) {
      e.preventDefault();
      view("help");
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !typing(e.target) && !inView && rows.length > 0) {
      e.preventDefault();
      const at = rows.findIndex((r) => r.id === selected);
      const next = e.key === "ArrowDown" ? Math.min(at + 1, rows.length - 1) : Math.max(at - 1, 0);
      open(rows[at === -1 ? 0 : next]);
    } else if (e.key === "Delete" && !typing(e.target) && selected !== null && list !== "deleted") {
      e.preventDefault();
      void panelDelete(selected);
    } else if (e.key === "Escape" && query !== "") {
      query = "";
    } else if (e.key === "Escape" && selected !== null && !(e.target instanceof HTMLTextAreaElement)) {
      selected = null;
    }
  }

  // The list shows when an entry is due ("in 2 hours", "tomorrow"); `nowSecs` ticks along.
  let nowSecs = $state(Math.floor(Date.now() / 1000));
  api.now().then((n) => (nowSecs = n)).catch(() => {});
  onMount(() => {
    const t = setInterval(() => api.now().then((n) => (nowSecs = n)).catch(() => {}), 60_000);
    return () => clearInterval(t);
  });
  // Closed or deleted entries have nothing coming up; "never remind" has no snooze time to show.
  // The follow-up, else the snooze time; a run-out snooze touched since shows nothing (owner decision 2026-11-23).
  const dueOf = (r: Row) => (r.closed_at !== null || r.deleted_at !== null ? dueLabel(null, nowSecs) : dueLabel(shownWhen(parts(r), nowSecs), nowSecs));

  const undoState = createUndo({ surface, say, refresh, fail: say });
  const { offerUndo, undoDelete } = undoState;
  const actions = createMassActions({ get rows() { return rows; }, get checked() { return checked; }, set checked(value: typeof checked) { checked = value; }, get ask() { return ask; }, set ask(value: typeof ask) { ask = value; }, say, get tags() { return tags; }, get filters() { return filters; }, get persons() { return persons; }, refresh, offerUndo, deleted, release: (ids) => { captureTop = captureTop.filter((id) => !ids.includes(id)); } });
  const { dropStatus, dropDelete, dropRestore, rowAct, panelDelete, panelDone, dropTag, dropPerson } = actions;
  const panel = createPanelLayout({ get selected() { return selected; }, get rows() { return rows; }, get inView() { return inView; }, get list() { return list; } });
  return {
    get list() { return list; }, set list(value: typeof list) { list = value; },
    get sort() { return sort; }, set sort(value: typeof sort) { sort = value; },
    get query() { return query; }, set query(value: typeof query) { query = value; },
    get onPhone() { return onPhone; }, set onPhone(value: typeof onPhone) { onPhone = value; },
    get phoneIds() { return phoneIds; },
    get phoneStates() { return phoneStates; },
    get rows() { return rows; }, set rows(value: typeof rows) { rows = value; },
    get counts() { return counts; }, set counts(value: typeof counts) { counts = value; },
    get briefCount() { return briefCount; },
    get eodCount() { return eodCount; },
    get error() { return error; }, set error(value: typeof error) { error = value; },
    get selected() { return selected; }, set selected(value: typeof selected) { selected = value; },
    get drawer() { return drawer; }, set drawer(value: typeof drawer) { drawer = value; },
    get showEndOfDay() { return showEndOfDay; }, set showEndOfDay(value: typeof showEndOfDay) { showEndOfDay = value; },
    get ask() { return ask; }, set ask(value: typeof ask) { ask = value; },
    get tags() { return tags; }, set tags(value: typeof tags) { tags = value; },
    get tagFolders() { return tagFolders; }, set tagFolders(value: typeof tagFolders) { tagFolders = value; },
    get personFolders() { return personFolders; }, set personFolders(value: typeof personFolders) { personFolders = value; },
    get filters() { return filters; }, set filters(value: typeof filters) { filters = value; },
    get views() { return views; }, set views(value: typeof views) { views = value; },
    get persons() { return persons; }, set persons(value: typeof persons) { persons = value; },
    get showHiddenTags() { return showHiddenTags; }, set showHiddenTags(value: typeof showHiddenTags) { showHiddenTags = value; },
    get showHiddenPersons() { return showHiddenPersons; }, set showHiddenPersons(value: typeof showHiddenPersons) { showHiddenPersons = value; },
    get personFilters() { return personFilters; }, set personFilters(value: typeof personFilters) { personFilters = value; },
    get tagFolderFilters() { return tagFolderFilters; }, set tagFolderFilters(value: typeof tagFolderFilters) { tagFolderFilters = value; },
    get personFolderFilters() { return personFolderFilters; }, set personFolderFilters(value: typeof personFolderFilters) { personFolderFilters = value; },
    get search() { return search; }, set search(value: typeof search) { search = value; },
    get notice() { return notice; }, set notice(value: typeof notice) { notice = value; },
    get alert() { return alert; }, set alert(value: typeof alert) { alert = value; },
    get version() { return version; },
    get captureTop() { return captureTop; }, set captureTop(value: typeof captureTop) { captureTop = value; },
    get checked() { return checked; }, set checked(value: typeof checked) { checked = value; },
    get adding() { return adding; }, set adding(value: typeof adding) { adding = value; },
    get newEntry() { return newEntry; }, set newEntry(value: typeof newEntry) { newEntry = value; },
    get helpTopic() { return helpTopic; }, set helpTopic(value: typeof helpTopic) { helpTopic = value; },
    get note() { return note; }, set note(value: typeof note) { note = value; },
    get sortOpen() { return sortOpen; }, set sortOpen(value: typeof sortOpen) { sortOpen = value; },
    get sortPicked() { return sortPicked; }, set sortPicked(value: typeof sortPicked) { sortPicked = value; },
    get sortLabel() { return sortLabel; },
    get nudge() { return nudge; },
    get showHelp() { return showHelp; },
    get showSettings() { return showSettings; },
    get showAbout() { return showAbout; },
    get showPhone() { return showPhone; },
    get showBatch() { return showBatch; },
    get inView() { return inView; },
    get colorOf() { return colorOf; },
    get personColor() { return personColor; },
    get rowGroups() { return rowGroups; },
    get allChecked() { return allChecked; },
    get someChecked() { return someChecked; },
    get statusDrop() { return statusDrop; },
    get currentSpec() { return currentSpec; },
    get leftFx() { return leftFx; },
    get leftLabel() { return leftLabel; },
    get marked() { return marked; },
    get leavingId() { return leavingId; },
    get swapFrom() { return swapFrom; },
    get lists() { return lists; },
    get sorts() { return sorts; },
    get screen() { return screen; },
    undoHover: undoState.hover, loadNudge, dismissNudge, onKey, view, openBrief, applyView, refresh, addTag, addFolder, addPerson, toggleFolderFilter, toggleFilter, togglePersonFilter, imported, say, showFromPhone, startNew, pickSort, ticked, checkAll, listLabel, newSaved, load, emptyLine, dragStart, rowClick, dueOf, reviewNext, show, saveNote, fadeMs, dropStatus, dropDelete, dropRestore, rowAct, panelDelete, panelDone, dropTag, dropPerson, offerUndo, undoDelete, get undo() { return undoState.undo; }, get blinkTick() { return blinkTick; }, panel
  };
}
export type ListState = ReturnType<typeof createListState>;

