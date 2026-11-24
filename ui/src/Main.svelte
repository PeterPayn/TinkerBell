<script lang="ts">
  import { fly, fade, slide } from "svelte/transition";
  import { captureCard } from "../../phone/motion.js";
  import { ms, rowOut } from "./lib/motion";
  import { onMount, tick, untrack } from "svelte";
  import { flip } from "svelte/animate";
  import { playRows, resetRows, type Fx } from "./lib/rowfx";
  import { fitChips } from "./lib/fitchips";
  import { PHONE_DROP_TAG } from "./lib/phoneimport";
  import Detail from "./Detail.svelte";
  import { reveals } from "./lib/reveal.svelte";
  import Folders from "./Folders.svelte";
  import Persons from "./Persons.svelte";
  import Views from "./Views.svelte";
  import EyeButton from "./EyeButton.svelte";
  import Today from "./Today.svelte";
  import About from "./About.svelte";
  import { helpMode, setHelp, installHelpMode, describeClick } from "./lib/helpmode.svelte";
  import HelpNote from "./HelpNote.svelte";
  import EndOfDay from "./EndOfDay.svelte";
  import PileUps from "./PileUps.svelte";
  import WindowButtons from "./WindowButtons.svelte";
  import Help from "./Help.svelte";
  import Settings from "./Settings.svelte";
  import Section from "./Section.svelte";
  import AddPopover from "./AddPopover.svelte";
  import FolderIcon from "./FolderIcon.svelte";
  import Confirm from "./Confirm.svelte";
  import Phone from "./Phone.svelte";
  import bell from "./assets/tinkerbell.png";
  import { droppable, MIME } from "./lib/dnd";
  import { dayKey, dueLabel, endOfDay, inToday, shownWhen, SOON_DAYS } from "../../phone/snooze.js";
  import { api, onFolderImport, type BriefWindow, type ShellStatus, type List, type Status, type PersonCount, type Row, type Sort, type TagNode, type FolderNode, type SavedView, type ViewSpec, type UpdateNudge } from "./lib/api";
  import { describe, listenForDrops } from "./lib/drop";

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
  let rows = $state<Row[]>([]);
  let counts = $state<Partial<Record<List, number>>>({});
  let error = $state("");
  let selected = $state<number | null>(null);
  let drawer = $state(false);
  // Picking a list closes the drawer (below 760 px).
  $effect(() => {
    void [list, showHelp, showSettings, showAbout, showPhone];
    drawer = false;
  });
  // The morning brief is a smart list in the normal list view (N45): same filters, rows and Detail.
  // `briefWin` is the local day it is for; the first row is picked when the brief opens.
  let briefWin = $state<BriefWindow | null>(null);
  let pickFirst = false;
  let showAbout = $state(false);
  // Offline update nudge (no network): a dot on About once the release cycle has passed.
  let nudge = $state<UpdateNudge | null>(null);
  const loadNudge = () => api.updateNudge().then((n) => (nudge = n)).catch(() => {});
  loadNudge();
  async function dismissNudge() {
    await api.dismissUpdateNudge().catch(() => {});
    loadNudge();
  }
  let showPhone = $state(false);
  let showEndOfDay = $state(false);
  let showHelp = $state(false);
  let showSettings = $state(false);
  let undo = $state<{ label: string; run: () => Promise<void> } | null>(null);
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
  let undoTimer: ReturnType<typeof setTimeout>;
  let search = $state<HTMLInputElement>();
  let notice = $state("");
  let noticeTimer: ReturnType<typeof setTimeout>;
  // Startup messages that stay until the next start: failed settings, read-only database.
  let alert = $state("");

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
      const found = await api.browse(list, query, sort, filters, personFilters, tagFolderFilters, personFolderFilters, win);
      if (mine === seq) {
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
        error = "";
        if (pickFirst) {
          pickFirst = false;
          const first = rows.find((r) => !(r.private && !reveals.get(r.id))) ?? rows[0];
          if (first) await open(first);
        }
      }
    } catch (e) {
      if (mine === seq) error = String(e);
    }
  }

  /** Opens the morning brief: the brief list with its first entry selected. Looking at it is doing it. */
  async function openBrief() {
    view("list");
    pickFirst = true;
    if (list === "brief") void load();
    else list = "brief";
    try {
      await api.briefAnswer(dayKey(await api.now()), "yes");
    } catch {
      // Spark only asks again; nothing is lost.
    }
  }

  // Rows in the brief come grouped by the core; the headers follow the same rule.
  const briefTitles = ["Due today and overdue", `Due in the next ${SOON_DAYS} days`, "Sitting untouched"];
  const rowGroups = $derived.by(() => {
    const w = briefWin;
    if (list !== "brief" || !w) return [{ key: "all", title: "", rows }];
    // A pinned entry sits on top of the brief, above the groups.
    const top = rows.filter((r) => pinned.includes(r.id));
    // Same rule as the core: snoozed entries are not in the brief, so "soon" is the follow-up.
    const groupOf = (r: Row) => (inToday(parts(r), nowSecs, w.today_end) ? 0 : r.follow_up_at !== null && r.follow_up_at <= w.soon_end ? 1 : 2);
    const rest = rows.filter((r) => !pinned.includes(r.id));
    return [{ key: "pin", title: "", rows: top }, ...[0, 1, 2].map((g) => ({ key: `g${g}`, title: briefTitles[g], rows: rest.filter((r) => groupOf(r) === g) }))]
      .filter((g) => g.rows.length > 0);
  });

  async function loadCounts() {
    for (const l of lists) {
      counts[l.id] = (await api.browse(l.id, "", "created", filters, personFilters, tagFolderFilters, personFolderFilters)).length;
    }
  }

  $effect(() => {
    // Re-run when any of the choices change.
    void [list, sort, query, filters, personFilters, tagFolderFilters, personFolderFilters];
    load();
  });

  $effect(() => {
    // The list counts only follow the tag filter, not each keystroke.
    void [filters, personFilters, tagFolderFilters, personFolderFilters];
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
    // Entries come in from Spark while this window is hidden: refresh on focus.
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
  let newText = $state("");
  let newInput: HTMLInputElement | undefined = $state();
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
  const inView = $derived(showHelp || showSettings || showAbout || showPhone);

  function view(v: "help" | "settings" | "about" | "phone" | "list") {
    showHelp = v === "help";
    showSettings = v === "settings";
    showAbout = v === "about";
    showPhone = v === "phone";
    if (v !== "help") helpTopic = "";
    selected = null;
  }

  // Help mode (the yellow ?): a click on anything with a help text opens the help for it. A click on
  // something without one offers a small note box; saving it adds an Inbox entry for the developer.
  let note = $state<{ x: number; y: number; what: string } | null>(null);
  const screenName = $derived(showHelp ? "Help" : showSettings ? "Settings" : showAbout ? "About" : showPhone ? "Phone" : list === "brief" ? "Morning brief" : "Entry list");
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

  function moved(label: string, back: () => Promise<void>) {
    checked = new Set();
    refresh();
    offerUndo(label, back);
  }
  const rowsById = () => new Map(rows.map((r) => [r.id, r]));

  async function dropStatus(ids: number[], status: Status, label: string, fx = false) {
    const by = rowsById();
    const prev = ids.flatMap((id) => {
      const r = by.get(id);
      return r && r.status !== status ? [[id, r.status as Status] as const] : [];
    });
    if (prev.length === 0) return;
    if (prev.length > 1) {
      ask = {
        title: `Set ${plural(prev.length)} to ${label}?`,
        text: `${plural(prev.length)} will be set to ${label}. Undo stays for 8 seconds.`,
        action: `${label} ${prev.length}`,
        danger: false,
        run: () => applyStatus(prev, status, label, fx),
      };
      return;
    }
    await applyStatus(prev, status, label, fx);
  }

  async function applyStatus(prev: (readonly [number, Status])[], status: Status, label: string, fx = false) {
    const ids = prev.map(([id]) => id);
    // The animation plays first, then the real change; a failed change puts the rows back.
    if (fx) await playRows(ids, status === "done" ? "done" : "reopen");
    try {
      for (const [id] of prev) await api.setStatus(id, status);
    } catch (e) {
      resetRows(ids);
      alert = String(e);
      return;
    }
    moved(`${plural(prev.length)} set to ${label}.`, async () => {
      for (const [id, old] of prev) await api.setStatus(id, old);
    });
  }

  /** Deletes the dragged or ticked entries (also the drop target "Deleted" and the Delete button). */
  async function dropDelete(ids: number[], fx = false) {
    const here = new Set(rows.map((r) => r.id));
    const todo = ids.filter((id) => here.has(id));
    if (todo.length === 0) return;
    if (todo.length > 1) {
      ask = {
        title: `Delete ${plural(todo.length)}?`,
        text: `${plural(todo.length)} will move to Deleted. You can restore them there. Undo stays for 8 seconds.`,
        action: `Delete ${todo.length}`,
        danger: true,
        run: () => applyDelete(todo, fx),
      };
      return;
    }
    await applyDelete(todo, fx);
  }

  async function applyDelete(todo: number[], fx = false) {
    if (fx) await playRows(todo, "delete");
    try {
      for (const id of todo) await api.deleteEntry(id);
    } catch (e) {
      resetRows(todo);
      alert = String(e);
      return;
    }
    moved(`${plural(todo.length)} deleted.`, async () => {
      for (const id of todo) await api.restoreEntry(id);
    });
  }

  /** Brings entries back from Deleted (the Restore button in the Deleted list). */
  async function dropRestore(ids: number[], fx = false) {
    const here = new Set(rows.map((r) => r.id));
    const todo = ids.filter((id) => here.has(id));
    if (todo.length === 0) return;
    if (todo.length > 1) {
      ask = {
        title: `Restore ${plural(todo.length)}?`,
        text: `${plural(todo.length)} will come back from Deleted into their lists.`,
        action: `Restore ${todo.length}`,
        danger: false,
        run: () => applyRestore(todo, fx),
      };
      return;
    }
    await applyRestore(todo, fx);
  }

  async function applyRestore(todo: number[], fx = false) {
    if (fx) await playRows(todo, "restore");
    try {
      for (const id of todo) await api.restoreEntry(id);
    } catch (e) {
      resetRows(todo);
      alert = String(e);
      return;
    }
    moved(`${plural(todo.length)} restored.`, async () => {
      for (const id of todo) await api.deleteEntry(id);
    });
  }

  // The buttons on a selected or ticked row act on that one row, with its own animation and no confirm window.
  async function rowAct(r: Row, fx: Fx) {
    await playRows([r.id], fx);
    const undo = async () => {
      if (fx === "delete") await api.restoreEntry(r.id);
      else if (fx === "restore") await api.deleteEntry(r.id);
      else await api.setStatus(r.id, r.status as Status);
    };
    try {
      if (fx === "delete") await api.deleteEntry(r.id);
      else if (fx === "restore") await api.restoreEntry(r.id);
      else await api.setStatus(r.id, fx === "done" ? "done" : "open");
    } catch (e) {
      resetRows([r.id]);
      alert = String(e);
      return;
    }
    checked = new Set([...checked].filter((id) => id !== r.id));
    refresh();
    offerUndo(fx === "delete" ? "Entry deleted." : fx === "restore" ? "Entry restored." : `Entry set to ${fx === "done" ? "Done" : "Open"}.`, undo);
  }
  // The entry panel's Delete and Done, and the Delete key, take the row's own path (same effect, same Undo toast).
  // An entry that is not in the list (opened from outside it) has no row to play: Delete falls back to a plain delete.
  async function panelDelete(id: number) {
    const r = rows.find((x) => x.id === id);
    if (r) return rowAct(r, "delete");
    await api.deleteEntry(id);
    deleted(id);
  }
  async function panelDone(id: number): Promise<boolean> {
    const r = rows.find((x) => x.id === id);
    if (!r) return false;
    await rowAct(r, "done");
    return true;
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

  /** Moves onto a tag: the entry gets the tag and leaves the tag(s) shown in the filter. */
  async function dropTag(ids: number[], tagId: number) {
    const target = tags.find((t) => t.id === tagId);
    if (!target) return;
    if (ids.length > 1) {
      ask = {
        title: `Move ${plural(ids.length)} to ${target.name}?`,
        text: `${plural(ids.length)} will get the tag ${target.name} and leave the tag you are viewing. Undo stays for 8 seconds.`,
        action: `Move ${ids.length}`,
        danger: false,
        run: () => applyDropTag(ids, tagId),
      };
      return;
    }
    await applyDropTag(ids, tagId);
  }

  async function applyDropTag(ids: number[], tagId: number) {
    const target = tags.find((t) => t.id === tagId);
    if (!target) return;
    const viewing = (t: number) => filters.includes(t);
    const plan: { id: number; add: number[]; drop: number[] }[] = [];
    try {
      for (const id of ids) {
        const have = (await api.detail(id)).tags.map((t) => t.id);
        const add = have.includes(tagId) ? [] : [tagId];
        const drop = have.filter((t) => t !== tagId && viewing(t));
        if (add.length > 0 || drop.length > 0) plan.push({ id, add, drop });
      }
    } catch (e) {
      alert = String(e);
      return;
    }
    if (plan.length === 0) return;
    try {
      for (const p of plan) {
        for (const t of p.add) await api.attachTag(p.id, t);
        for (const t of p.drop) await api.detachTag(p.id, t);
      }
    } catch (e) {
      alert = String(e);
      return;
    }
    moved(`${plural(plan.length)} moved to ${target.name}.`, async () => {
      for (const p of plan) {
        for (const t of p.add) await api.detachTag(p.id, t);
        for (const t of p.drop) await api.attachTag(p.id, t);
      }
    });
  }

  async function dropPerson(ids: number[], personId: number) {
    const target = persons.find((p) => p.id === personId);
    if (!target) return;
    const by = rowsById();
    const todo = ids.filter((id) => !(by.get(id)?.persons ?? []).includes(target.name));
    if (todo.length === 0) return;
    if (todo.length > 1) {
      ask = {
        title: `Add ${target.name} to ${plural(todo.length)}?`,
        text: `${target.name} will be added to ${plural(todo.length)}. Undo stays for 8 seconds.`,
        action: `Add to ${todo.length}`,
        danger: false,
        run: () => applyPerson(todo, personId, target.name),
      };
      return;
    }
    await applyPerson(todo, personId, target.name);
  }

  async function applyPerson(todo: number[], personId: number, name: string) {
    try {
      for (const id of todo) await api.attachPerson(id, personId);
    } catch (e) {
      alert = String(e);
      return;
    }
    moved(`${name} added to ${plural(todo.length)}.`, async () => {
      for (const id of todo) await api.detachPerson(id, personId);
    });
  }

  async function startNew() {
    adding = true;
    await tick();
    newInput?.focus();
  }
  /** Enter saves and stays open for the next one. The open filters become the new entry's tags and people. */
  let savingNew = false;
  async function saveNew() {
    const text = newText.trim();
    if (text === "" || savingNew) return;
    savingNew = true;
    try {
      const origin = newInput?.getBoundingClientRect();
      const chips = [...document.querySelectorAll<HTMLElement>(".filters .chip.on")];
      const entry = await api.createEntry(text, filters, false, false, null, personFilters);
      if (newText.trim() === text) newText = "";
      captureTop.unshift(entry.id);
      captureContext = context();
      say("Entry added.");
      await load();
      await tick();
      const row = document.querySelector<HTMLElement>(`.row[data-id="${entry.id}"]`);
      if (row && origin) {
        row.scrollIntoView({ block: "nearest" });
        void captureCard(row, origin, chips);
      }
      loadCounts(); loadTags(); loadPersons();
    } catch (e) {
      alert = String(e);
    } finally {
      savingNew = false;
    }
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
    tags = await api.tagCounts(countList());
    tagFolders = await api.folderNodes("tag", countList());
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
    persons = await api.personCounts(countList());
    personFolders = await api.folderNodes("person", countList());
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
    loadViews();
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
      say(String(e));
    }
    refresh();
  }

  async function addFolder(kind: "tag" | "person", name: string) {
    try {
      await api.createFolder(kind, name);
    } catch (e) {
      say(String(e));
    }
    refresh();
  }

  async function addPerson(name: string) {
    try {
      await api.findOrCreatePerson(name);
    } catch (e) {
      say(String(e));
    }
    refresh();
  }

  // Undo history: every offered Undo also goes on a stack, so Ctrl+Z keeps stepping back after the toast is gone.
  const UNDO_DEPTH = 50;
  const undoStack: { label: string; run: () => Promise<void> }[] = [];

  function offerUndo(label: string, run: () => Promise<void>) {
    surface();
    undo = { label, run };
    undoStack.push(undo);
    if (undoStack.length > UNDO_DEPTH) undoStack.shift();
    clearTimeout(undoTimer);
    undoTimer = setTimeout(() => (undo = null), 8000);
  }

  /** A private row reveals on click; the panel then shows the real text. */
  async function open(r: Row) {
    try {
      if (r.private && !reveals.get(r.id)) await reveals.show(r.id);
    } catch (e) {
      error = String(e);
    }
    selected = r.id;
  }

  // The pointer on the entry panel's left border, level with the selected row: it ties the panel to its row.
  // It glides when the selection or the rows move; scrolling moves it at once. Off-screen rows: it waits at the edge.
  let pointer = $state<{ x: number; y: number; edge: boolean; clip: string } | null>(null);
  const POINTER_HALF = 140; // half the height of the glowing stretch of the border (fades out over a few rows); keep in step with .d-pointer
  let pointerScroll = $state(false);
  let pointerTimer: ReturnType<typeof setTimeout>;
  function placePointer() {
    const row = selected === null || inView ? null : document.querySelector<HTMLElement>(".row.sel");
    const view = row?.closest<HTMLElement>(".rows");
    const det = document.querySelector<HTMLElement>(".main-body > .detail");
    if (!row || !view || !det) return void (pointer = null);
    const r = row.getBoundingClientRect(), v = view.getBoundingClientRect();
    const mid = r.top + r.height / 2;
    const y = Math.min(Math.max(mid, v.top + 12), v.bottom - 12);
    // The stretch never reaches past the panel's own top or bottom.
    const d = det.getBoundingClientRect();
    const clip = `inset(${Math.max(0, d.top - (y - POINTER_HALF))}px 0 ${Math.max(0, y + POINTER_HALF - d.bottom)}px 0)`;
    pointer = { x: d.left, y, edge: y !== mid, clip };
  }
  function scrolled() {
    pointerScroll = true;
    placePointer();
    clearTimeout(pointerTimer);
    pointerTimer = setTimeout(() => (pointerScroll = false), 120);
  }
  onMount(() => {
    document.addEventListener("scroll", scrolled, true);
    window.addEventListener("resize", placePointer);
    return () => {
      document.removeEventListener("scroll", scrolled, true);
      window.removeEventListener("resize", placePointer);
    };
  });
  $effect(() => {
    void [selected, rows, inView, list];
    // Once now, once more when the rows have glided into place.
    tick().then(placePointer);
    const t = setTimeout(placePointer, ms() * 1.2);
    return () => clearTimeout(t);
  });

  // The divider between the list and the panel on the right (Today or an entry): drag it, or focus it and use the
  // arrow keys; a double-click puts it back. The chosen width is saved in the database, so it stays across views and
  // restarts. A small window narrows the panel further; the saved width comes back when the window grows.
  const DETAIL_MIN = 320, DETAIL_MAX = 720, LIST_MIN = 420, SPLIT_STEP = 16;
  let mainBody = $state<HTMLElement>();
  let savedDetailW = $state<number | null>(null);
  let splitRoom = $state(0); // width shared by the list and the panel
  let splitting = $state(false);
  const detailMax = $derived(Math.max(DETAIL_MIN, Math.min(DETAIL_MAX, splitRoom - LIST_MIN)));
  const fitDetail = (w: number) => Math.round(Math.min(Math.max(w, DETAIL_MIN), detailMax));
  const detailW = $derived(savedDetailW === null ? null : fitDetail(savedDetailW));
  function measureSplit() {
    if (!mainBody) return;
    const side = mainBody.querySelector<HTMLElement>(":scope > .lists");
    const inFlow = side && getComputedStyle(side).position !== "fixed";
    splitRoom = mainBody.clientWidth - (inFlow ? side.offsetWidth : 0);
  }
  onMount(() => {
    api.detailWidth().then((w) => (savedDetailW = w)).catch(() => {});
    const ro = new ResizeObserver(() => { measureSplit(); placePointer(); });
    if (mainBody) ro.observe(mainBody);
    measureSplit();
    return () => ro.disconnect();
  });
  const panelW = () => mainBody?.querySelector<HTMLElement>(":scope > .detail")?.offsetWidth ?? 380;
  function setDetailW(w: number) {
    savedDetailW = fitDetail(w);
    void tick().then(placePointer);
  }
  const saveDetailW = () => void api.setDetailWidth(savedDetailW).catch(() => {});
  function splitDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    measureSplit();
    const bar = e.currentTarget as HTMLElement;
    const startX = e.clientX, startW = panelW();
    bar.setPointerCapture(e.pointerId);
    splitting = true;
    const move = (ev: PointerEvent) => setDetailW(startW - (ev.clientX - startX));
    // Fires after pointerup and pointercancel, and also when the divider goes away mid-drag, so the drag always ends.
    const up = () => {
      splitting = false;
      bar.removeEventListener("pointermove", move);
      bar.removeEventListener("lostpointercapture", up);
      saveDetailW();
    };
    bar.addEventListener("pointermove", move);
    bar.addEventListener("lostpointercapture", up);
  }
  function splitKey(e: KeyboardEvent) {
    const w = panelW();
    const next = e.key === "ArrowLeft" ? w + SPLIT_STEP : e.key === "ArrowRight" ? w - SPLIT_STEP : e.key === "Home" ? DETAIL_MAX : e.key === "End" ? DETAIL_MIN : null;
    if (next === null) return;
    e.preventDefault();
    setDetailW(next);
    saveDetailW();
  }
  function splitReset() {
    savedDetailW = null;
    void tick().then(placePointer);
    saveDetailW();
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
      error = String(e);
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

  /** The toast button and Ctrl+Z: undo the latest change, then the one before it, and so on. */
  async function undoDelete() {
    const job = undoStack.pop();
    undo = null;
    if (!job) return;
    try {
      await job.run();
      say(`Undone: ${job.label}`);
    } catch (e) {
      alert = String(e);
    }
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
    if (e.key === "z" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !typing(e.target)) {
      e.preventDefault();
      void undoDelete();
    } else if ((e.key === "/" && !typing(e.target)) || (e.key === "f" && e.ctrlKey)) {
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

</script>

<svelte:window onkeydown={(e) => onKey(e)} onblur={() => reveals.hideAll()} onfocus={loadNudge} />

<div class="main-root">
<header class="titlebar">
  <div class="grip" data-tauri-drag-region aria-hidden="true"></div>
  <div class="tb-row" data-tauri-drag-region>
    <button type="button" class="chip menu-btn" data-help="sort" aria-label="Open sidebar" onclick={() => (drawer = !drawer)}>☰</button>
    <span class="theme-mark mark-38" data-tauri-drag-region><img class="tb-icon" src={bell} alt="" draggable="false" data-tauri-drag-region /></span>
    <span class="tb-name" data-help="about" data-tauri-drag-region>TinkerBell</span>
    <nav class="tb-menu" aria-label="App">
      <button type="button" class="tb-btn" class:on={!showSettings && !showHelp && !showAbout && !showPhone} data-help="move" onclick={() => view("list")}>Tasks</button>
      <button type="button" class="tb-btn" class:on={showSettings} data-help="settings" onclick={() => view("settings")}>Settings</button>
      <button type="button" class="tb-btn" class:on={showPhone} data-help="phone" onclick={() => view("phone")}>Phone</button>
      <button type="button" class="tb-btn" class:on={showHelp} data-help="help" onclick={() => view("help")}>Help</button>
      <button type="button" class="tb-btn" class:on={showAbout} class:nudge={nudge?.show} data-help="about" onclick={() => view("about")}>About</button>
    </nav>
    <span class="tb-spacer" data-tauri-drag-region></span>
    <WindowButtons kind="main" />
  </div>
</header>
<div class="main-body" class:has-detail={selected !== null} class:splitting bind:this={mainBody} style:--detail-w={detailW === null ? undefined : `${detailW}px`}>
  <nav class="lists" class:open={drawer} aria-label="Sidebar">
    <div class="specials">
      <button type="button" class="special" class:on={!inView && list === "brief"} data-help="brief" onclick={openBrief}>Morning brief</button>
      <button type="button" class="special" data-help="eod" title="Celebrate everything you finished" onclick={() => (showEndOfDay = true)}>End of day</button>
    </div>
    <Section id="status" title="Status" help="sort">
      {#each lists as l (l.id)}
        {@const target = statusDrop[l.id]}
        <button type="button" class="list" class:on={!inView && list === l.id} onclick={() => ((list = l.id), view("list"))}
          use:droppable={{ ondrop: target ? (ids) => dropStatus(ids, target.status, target.label) : l.id === "deleted" ? dropDelete : undefined }}>
          <span>{l.label}</span><span class="count">{counts[l.id] ?? ""}</span>
        </button>
      {/each}
    </Section>
    <Section id="views" title="Views" help="views">
      <Views {views} current={currentSpec} onapply={applyView} onchange={refresh} onundo={offerUndo} />
    </Section>
    <Section id="folders" title="Tags" help="tags">
      {#snippet action()}<EyeButton head off={!showHiddenTags} pressed={showHiddenTags} label={showHiddenTags ? "Hide the hidden tags again" : "Show hidden tags"} onclick={() => (showHiddenTags = !showHiddenTags)} /><AddPopover label="Add tag or folder" items={[{ label: "Tag", placeholder: "Tag name", onadd: addTag }, { label: "Folder", placeholder: "Folder name", folder: true, onadd: (n) => addFolder("tag", n) }]} />{/snippet}
      <Folders showHidden={showHiddenTags} {tags} folders={tagFolders} folderFilters={tagFolderFilters} onfolder={(id, add) => toggleFolderFilter("tag", id, add)} {filters} ontoggle={toggleFilter} onchange={refresh} onundo={offerUndo} ondropto={dropTag} />
    </Section>
    <Section id="persons" title="People" help="persons">
      {#snippet action()}<EyeButton head off={!showHiddenPersons} pressed={showHiddenPersons} label={showHiddenPersons ? "Hide the hidden people again" : "Show hidden people"} onclick={() => (showHiddenPersons = !showHiddenPersons)} /><AddPopover label="Add person or folder" items={[{ label: "Person", placeholder: "Person name", onadd: addPerson }, { label: "Folder", placeholder: "Folder name", folder: true, onadd: (n) => addFolder("person", n) }]} />{/snippet}
      <Persons showHidden={showHiddenPersons} {persons} folders={personFolders} folderFilters={personFolderFilters} onfolder={(id, add) => toggleFolderFilter("person", id, add)} filters={personFilters} ontoggle={togglePersonFilter} onchange={refresh} onundo={offerUndo} ondropto={dropPerson} />
    </Section>
  </nav>

  {#if showHelp}
    <Help topic={helpTopic} onclear={() => (helpTopic = "")} />
  {:else if showSettings}
    <Settings onimported={imported} />
  {:else if showAbout}
    <About {nudge} ondismiss={dismissNudge} />
  {:else if showPhone}
    <Phone onchange={refresh} say={say} onshow={showFromPhone} />
  {:else}
  <section class="content list-view">
    {#if alert}<p class="alert" role="alert">{alert}</p>{/if}
    <header class="tools" data-help="sort">
      <input bind:this={search} bind:value={query} data-help="keys-main" class="search" type="search" placeholder="Search  ( / )" aria-label="Search" />
      <button type="button" class="chip accent" data-help="move" title="Add an entry here" onclick={startNew}>+ New entry</button>
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="sort-menu" class:open={sortOpen} class:picked={sortPicked} data-help="sort"
        onmouseleave={() => { sortOpen = false; sortPicked = false; }}
        onfocusout={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) sortOpen = false; }}
        onkeydown={(e) => { if (e.key === "Escape" && sortOpen) { e.stopPropagation(); sortOpen = false; (e.currentTarget as HTMLElement).querySelector<HTMLElement>(".sort-btn")?.focus(); } }}>
        <button type="button" class="chip sort-btn" aria-haspopup="menu" aria-expanded={sortOpen} title="Sort the list"
          onclick={(e) => {
            // A click closes the menu when it is showing (opened by hover or an earlier click), else opens it.
            const menu = (e.currentTarget as HTMLElement).parentElement;
            const shown = sortOpen || (!sortPicked && !!menu?.matches(":hover"));
            sortOpen = !shown;
            sortPicked = shown;
          }}>
          <span class="sort-label">Sort by</span>{sortLabel}<span class="sort-caret" aria-hidden="true">▾</span>
        </button>
        <div class="sort-pop" role="menu" aria-label="Sort by">
          {#each sorts as s (s.id)}
            <button type="button" role="menuitemradio" class="sort-opt" class:on={sort === s.id} aria-checked={sort === s.id} onclick={() => pickSort(s.id)}>
              <span class="sort-arrow" aria-hidden="true">↓</span>{s.label}
            </button>
          {/each}
        </div>
      </div>
    </header>

    <!-- Always there with a fixed height (docs/ui-ux.md): filters appearing must not move the list. -->
    <div class="filters" role="group" aria-label="Filters" data-help="tags">
      <!-- Bulk buttons: tall and narrow, in the same left and right gutters as the row buttons, so nothing moves. -->
      {#if list === "deleted"}
        <button type="button" class="bulk-btn ok" class:show={checked.size > 0} inert={checked.size === 0} aria-label="Restore all ticked" title="Restore all ticked ({checked.size})" onclick={() => dropRestore(ticked(), true)}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8a5 5 0 1 0 1.6-3.7M3 3v3h3" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg><span>all</span>
        </button>
      {:else}
        <button type="button" class="bulk-btn ok" class:show={checked.size > 0} inert={checked.size === 0} aria-label="{list === "done" ? "Reopen" : "Done"} all ticked" title="{list === "done" ? "Reopen" : "Done"} all ticked ({checked.size})" onclick={() => dropStatus(ticked(), list === "done" ? "open" : "done", list === "done" ? "Open" : "Done", true)}>
          <span class="done-check" aria-hidden="true">✓</span><span>all</span>
        </button>
        <button type="button" class="bulk-btn bad" class:show={checked.size > 0} inert={checked.size === 0} aria-label="Delete all ticked" title="Delete all ticked ({checked.size})" onclick={() => dropDelete(ticked(), true)}>
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg><span>all</span>
        </button>
      {/if}
      <input type="checkbox" class="row-check" data-help="move" aria-label="Select all" disabled={rows.length === 0} checked={allChecked} indeterminate={someChecked} onclick={checkAll} />
      {#if list !== "all"}
        <button type="button" class="chip tagchip on" title="Status filter: click to show All" onclick={() => (list = "all")}>{listLabel(list)} ✕</button>
      {/if}
      {#each filters as id (id)}
        {@const t = tags.find((x) => x.id === id)}
        {#if t}
          <button type="button" class="chip tagchip on" style:--tag-color={t.color ?? undefined} onclick={() => toggleFilter(id)}>{t.name} ✕</button>
        {/if}
      {/each}
      {#each tagFolderFilters as id (id)}
        {@const f = tagFolders.find((x) => x.id === id)}
        {#if f}<button type="button" class="chip tagchip on" title="Any tag in this folder" onclick={() => toggleFolderFilter("tag", id)}><FolderIcon size={12} /> {f.name} ✕</button>{/if}
      {/each}
      {#each personFilters as id (id)}
        {@const p = persons.find((x) => x.id === id)}
        {#if p}
          <button type="button" class="chip on personchip" style:--tag-color={persons.find((x) => x.id === id)?.color ?? undefined} onclick={() => togglePersonFilter(id)}>{p.name} ✕</button>
        {/if}
      {/each}
      {#each personFolderFilters as id (id)}
        {@const f = personFolders.find((x) => x.id === id)}
        {#if f}<button type="button" class="chip on personchip" title="Any person in this folder" onclick={() => toggleFolderFilter("person", id)}><FolderIcon size={12} /> {f.name} ✕</button>{/if}
      {/each}
      {#if list !== "all" || filters.length || personFilters.length || tagFolderFilters.length || personFolderFilters.length}
        <button type="button" class="chip" onclick={() => ((list = "all"), (filters = []), (personFilters = []), (tagFolderFilters = []), (personFolderFilters = []))}>Clear</button>
      {/if}
    </div>

    {#if list === "inbox"}<PileUps onchange={refresh} />{/if}

    {#if adding}
      <div class="newrow" transition:slide={{ duration: fadeMs() }}>
        <input transition:fade={{ duration: fadeMs() }} bind:this={newInput} bind:value={newText} placeholder="New entry: Enter saves, Esc closes" aria-label="New entry"
          onkeydown={(e) => {
            if (e.key === "Enter") saveNew();
            else if (e.key === "Escape") {
              e.stopPropagation();
              adding = false;
              captureTop = [];
              void load();
            }
          }} />
      </div>
    {/if}

    {#if error}
      <p class="info">{error}</p>
    {:else if rows.length === 0}
      <p class="empty" in:fade={{ duration: fadeMs() }}>
        <svg class="empty-art" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M7.5 12.5l3 3 6-7" /></svg>
        <span class="empty-line">{emptyLine()}</span>
      </p>
    {:else}
      <div class="rows" class:any-ticked={checked.size > 0} data-help="move">
        {#each rowGroups as g (g.key)}
        {#if g.title}<h3 class="brief-h">{g.title}</h3>{/if}
        <ul class="row-group">
        {#each g.rows as r (r.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the inner button is the keyboard route) -->
          <li class="row" data-id={r.id} animate:flip={{ duration: ms() }} in:fade={{ duration: fadeMs() }} out:rowOut={{ duration: fadeMs() }} class:acts={selected === r.id || checked.has(r.id)} class:sel={selected === r.id} class:leaving={leavingId === r.id} class:checked={checked.has(r.id)} class:pinned={marked.includes(r.id)} draggable={list !== "deleted"} ondragstart={(e) => dragStart(e, r)}
            onclick={(e) => rowClick(e, r, rows.indexOf(r))}>
            <button type="button" class="act ok" tabindex={selected === r.id || checked.has(r.id) ? 0 : -1} aria-label="{leftLabel}: {r.text}" title={leftLabel} onclick={(e) => { e.stopPropagation(); void rowAct(r, leftFx); }}>
              <span class="done-check" aria-hidden="true">✓</span>
            </button>
            {#if list !== "deleted"}
              <button type="button" class="act del" tabindex={selected === r.id || checked.has(r.id) ? 0 : -1} aria-label="Delete: {r.text}" title="Delete" onclick={(e) => { e.stopPropagation(); void rowAct(r, "delete"); }}>
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8h5.8l.6-8M7 7v3.5M9 7v3.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
              </button>
            {/if}
            <input type="checkbox" class="row-check" aria-label="Select entry" checked={checked.has(r.id)} />
            <button type="button" class="row-hit">
            {#if marked.includes(r.id)}
              <span class="pin" title="Pinned: opened from outside this list" transition:slide={{ axis: "x", duration: ms() }}>
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6zM8 8.5V14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
              </span>
            {/if}
            <span class="dot {r.status}" title={r.status === "open" ? undefined : r.status}></span>
            <span class="imp-mark" class:on={r.important} aria-label={r.important ? "Important" : undefined}>{r.important ? "!" : ""}</span>
            <span class="text" class:blur={r.private && !reveals.get(r.id)}>{r.private ? (reveals.get(r.id)?.text ?? r.text) : r.text}</span>
            <span class="meta" use:fitChips={r.tags.join("|") + "#" + r.persons.join("|") + "#" + (r.handed_to ?? "")}>
              {#if r.private}<span class="lock" data-help="private" title="Private">{reveals.get(r.id) ? "🔓" : "🔒"}</span>{/if}
              {#each r.tags as t (t)}<span class="tag fit" data-help="tags" style:--tag-color={colorOf.get(t) ?? undefined} class:plain={!colorOf.get(t)}>{t}</span>{/each}
              {#each r.persons as p (p)}<span class="tag person fit" data-help="persons" style:--tag-color={personColor.get(p) ?? undefined}>{p}</span>{/each}
              {#if r.handed_to}<span class="tag plain fit" data-help="handoff">→ {r.handed_to}</span>{/if}
              <span class="tag plain more gone" aria-hidden="true" style:max-width="0px"></span>
              <span class="due" class:late={dueOf(r).late} data-help="reminders">{dueOf(r).text}</span>
            </span>
            </button>
          </li>
        {/each}
        </ul>
        {/each}
      </div>
    {/if}
  </section>
  {/if}

  {#if selected !== null || !inView}
    <!-- A focusable separator is an interactive ARIA widget (a window splitter); Svelte's check does not know that. -->
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="splitter" class:on={splitting} role="separator" aria-orientation="vertical" aria-label="Panel width. Drag, or use the arrow keys; double-click resets."
      aria-valuemin={DETAIL_MIN} aria-valuemax={detailMax} aria-valuenow={detailW ?? 380} tabindex="0" data-help="reminders"
      title="Drag to resize. Double-click resets." onpointerdown={splitDown} onkeydown={splitKey} ondblclick={splitReset}></div>
  {/if}
  {#if selected !== null}
    <Detail id={selected} pinned={marked.includes(selected)} from={swapFrom} onchange={refresh} ondelete={panelDelete} ondone={panelDone} onundo={offerUndo} onclose={() => (selected = null)} reviewNext={reviewNext} nextAny={list === "brief"} />
  {:else if !inView}
    <Today onopen={(id) => void show(id)} tagColor={colorOf} {personColor} />
  {/if}
  {#if pointer}
    <div class="d-pointer" class:edge={pointer.edge} class:jump={pointerScroll} style:left="{pointer.x}px" style:top="{pointer.y}px" style:clip-path={pointer.clip} aria-hidden="true" transition:fade={{ duration: fadeMs() }}>
      <span class="d-pointer-bar"></span>
      <svg viewBox="0 0 8 12" width="8" height="12"><path d="M0 6l8-6v12z" fill="currentColor" /></svg>
    </div>
  {/if}
</div>
</div>

{#if note}
  <HelpNote x={note.x} y={note.y} onsave={saveNote} onclose={() => (note = null)} />
{/if}
{#if ask !== null}
  <Confirm title={ask.title} text={ask.text} action={ask.action} danger={ask.danger}
    oncancel={() => (ask = null)}
    onconfirm={() => {
      const job = ask?.run;
      ask = null;
      void job?.();
    }} />
{/if}
{#if showEndOfDay}
  <EndOfDay onclose={() => (showEndOfDay = false)} />
{/if}

{#if undo !== null}
  <div class="toast" transition:fly={{ y: 12, duration: ms() }} role="status">
    <span>{undo.label}</span>
    <button type="button" class="chip on" onclick={undoDelete}>Undo</button>
  </div>
{/if}

{#if notice !== ""}
  <div class="toast notice" transition:fly={{ y: 12, duration: ms() }} role="status" style:bottom={undo !== null ? "62px" : undefined}>{notice}</div>
{/if}
