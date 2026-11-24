<script lang="ts">
  import { fade } from "svelte/transition";
  import { flip as tileFlip } from "svelte/animate";
  import { ms, slotIn, slotOut } from "./lib/motion";
  import { fallbackColor } from "../../phone/compose.js";
  import { onMount, tick } from "svelte";
  import { helpMode, installHelpMode, setHelp, describeClick } from "./lib/helpmode.svelte";
  import { api, onListPick, type Detail, type Entry, type Person, type Rule, type Tag } from "./lib/api";
  import { composeText, minusNames, personHint, plusNames, quoteName, TRAILING } from "./lib/persons";
  import { listenForDrops } from "./lib/drop";
  import WindowButtons from "./WindowButtons.svelte";
  import { dayKey, endOfDay, fromInputDate, hourOf, SOON_DAYS, toInputDate } from "../../phone/snooze.js";
  import { repeatLabel } from "./lib/repeat";
  import { smartOf, stripTokens, tokenNames, type Pending } from "./lib/spark";

  let line = $state("");
  // Short messages (a drop result, a failed save) fade in over the right end of the line for a moment;
  // standing problems (hotkey not registered, a startup note) are a warning chip in the flags group.
  // Neither ever adds a row or changes Spark's height.
  let message = $state("");
  let warning = $state<{ word: string; text: string } | null>(null);
  let input = $state<HTMLInputElement | HTMLTextAreaElement>();

  // Sticky state for the next entry: chosen tags and the private toggle stay on
  // after Enter, and so does the inbox toggle. Only a click clears them.
  // `chips` is every live tag, ranked (pinned, latest use, most used). `row` is
  // what the row shows: active tags first, then the ranking, up to ROW_MAX.
  const ROW_MAX = 8;
  let chips = $state<Tag[]>([]);
  let row = $derived.by(() => {
    const typed: Tag[] = pending.filter((p) => !p.smart).map((p, i) => p.tag ?? ({ id: -i - 1, name: p.name, color: fallbackColor(p.name), pinned: false, use_count: 0, hidden: false, folder_id: null }));
    const selected = [...activeTags, ...typed.filter((t) => !activeTags.some((a) => a.name.toLowerCase() === t.name.toLowerCase()))];
    return [...selected, ...chips.filter((c) => !selected.some((t) => t.id === c.id))].slice(0, Math.max(ROW_MAX, selected.length));
  });
  let picked = $state<Tag[]>([]); // chosen tags, in the order they were chosen
  let priv = $state(false);
  let inbox = $state(false);
  // Important is for the next entry only, like Due: a flag that sticks to every later thought would be a trap.
  let important = $state(false);
  // Due date for the next entry only ("YYYY-MM-DD"). Unlike Inbox and Private it
  // does not stay on: a date that sticks to every later thought would be a trap.
  let due = $state<string | null>(null);
  // The full tag or person list opens from its "+N" button in its own small window above Spark
  // (popup.html), so Spark's window never changes size or moves (owner rule, 2026-11-19).
  let popup = $state<{ kind: "tags" | "persons" | "extras"; left: number } | null>(null);
  let allTags = $state<Tag[]>([]);

  // People work like tags, with a flat list. Chips switched on stay on for the
  // next entry. A typed `+Name` counts for this entry only and never turns a chip
  // on. A typed `-Name` switches an active person off for this entry only.
  // The row shows the active ones, then the typed ones, then the most recent.
  // At least two slots after the tags (N13), up to as many as fit (fold() trims them first); the rest fold into "+N", which opens up to PERSON_MAX with the tags.
  const PERSON_ROW = 3; // people keep at least 3 slots before tags fold (owner, 2026-11-23)
  const PERSON_MAX = 8;
  let personCap = $state(PERSON_MAX); // person slots that fit in the top line right now
  let personChips = $state<Person[]>([]); // every live person, most recent first
  let pickedPersons = $state<Person[]>([]);
  let typedPersons = $state<{ name: string; person: Person | null }[]>([]);
  type PItem = { key: string; name: string; person: Person | null; active: boolean; once: boolean; off: boolean };
  let pItems = $derived.by(() => {
    const items: PItem[] = [];
    const seen = new Set<string>();
    const typed = new Set(typedPersons.map((t) => (t.person?.name ?? t.name).toLowerCase()));
    const add = (name: string, person: Person | null, active: boolean) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      items.push({ key, name, person, active, once: typed.has(key) && !active, off: active && offNames.includes(key) });
    };
    for (const p of activePersons) add(p.name, p, true);
    for (const t of typedPersons) add(t.person?.name ?? t.name, t.person, false);
    for (const p of personChips) {
      if (items.length >= Math.max(personCap, activePersons.length + typedPersons.length)) break;
      add(p.name, p, false);
    }
    return items;
  });
  // People that do not fit in the slots: they fold into "+N".
  let pHidden = $derived(personChips.filter((p) => !pItems.some((i) => i.key === p.name.toLowerCase())).length);
  function removeTypedPerson(name: string) {
    line = line.replace(/(^|\s)\+(?:"([^"]+)"|(\p{L}[\p{L}\p{N}_'’-]*))(?=\s|$)/gu, (word, pre, quoted, plain) => (quoted ?? plain).toLowerCase() === name.toLowerCase() ? pre : word);
    pickedPersons = pickedPersons.filter((p) => p.name.toLowerCase() !== name.toLowerCase());
    void resolvePending(); input?.focus();
  }
  function togglePerson(p: Person) {
    if (!viewing && typedPersons.some((t) => t.name.toLowerCase() === p.name.toLowerCase())) { removeTypedPerson(p.name); return; }
    const on = activePersons.some((x) => x.id === p.id);
    if (onEntry((id) => (on ? api.detachPerson(id, p.id) : api.attachPerson(id, p.id)))) return;
    pickedPersons = pickedPersons.some((x) => x.id === p.id) ? pickedPersons.filter((x) => x.id !== p.id) : [...pickedPersons, p];
    input?.focus();
  }

  // `#word` tokens in the line. They stay in the line and only become tags of
  // this one entry when Enter is pressed. The sticky chips are never touched.
  let pending = $state<Pending[]>([]);
  let resolveRun = 0;
  let hotkey = $state("Win+Y");
  let pendingIds = $derived(new Set(pending.flatMap((p) => (p.tag ? [p.tag.id] : []))));
  let typedInbox = $derived(pending.some((p) => p.smart === "inbox"));
  let typedPrivate = $derived(pending.some((p) => p.smart === "private"));
  let typedImportant = $derived(pending.some((p) => p.smart === "important"));
  let typedEvery = $derived(pending.find((p) => p.smart === "every")?.rule ?? null);
  let typedDue = $derived(pending.find((p) => p.smart === "due")?.date ?? null);
  let effDue = $derived(typedDue ?? due);

  // `#` type-ahead. `hint` is the text after the `#` being typed, or null.
  // `hintKind`: `#` tags, `+` people, `-` an active person to switch off.
  let hint = $state<string | null>(null);
  let hintKind = $state<"tag" | "plus" | "minus">("tag");
  let suggestions = $state<(Tag | Person)[]>([]);
  const sigil = (k: "tag" | "plus" | "minus") => (k === "tag" ? "#" : k === "plus" ? "+" : "-");
  let sel = $state(0);
  let lookup = 0;

  // Due counter (a label only) and the morning brief prompt (a popup above Spark). Rechecked every minute and whenever Spark gets focus.
  let dueCount = $state(0);
  let asking = $state(false);

  async function refreshDue() {
    try {
      const now = await api.now();
      // Copies of repeating entries; a read-only database must not stop the counter.
      await api.runRecurrences(dayKey(now)).catch(() => 0);
      dueCount = await api.reviewCount();
      const due = await api.briefDue(dayKey(now), hourOf(now));
      if (asking && !due) asking = false; // the brief was done in TinkerBell (or answered elsewhere)
      if (asking) api.listShow("brief", []).catch(() => {}); // Spark came back from the tray: the brief is still waiting
      if (!asking && due) {
        // An empty brief is not worth asking about. It is checked again every minute,
        // so it still shows up once something becomes due.
        const b = await api.brief(endOfDay(now), endOfDay(now, SOON_DAYS));
        if (b.due.length + b.soon.length + b.untouched.length > 0) {
          asking = true;
        }
      }
    } catch {
      // The counter is a convenience: a failed refresh shows the old number.
    }
  }
  refreshDue();
  setInterval(refreshDue, 60_000);

  // The morning brief is the popup window above Spark (it never changes Spark's size). It slides
  // out when `asking` turns on and slides back in when it turns off, whoever answered.
  let briefUp = false;
  $effect(() => {
    if (asking) {
      briefUp = true;
      api.listShow("brief", []).catch(() => {});
    } else if (briefUp) {
      briefUp = false;
      api.listShow("close", []).catch(() => {});
    }
  });

  // At startup the database may not be ready yet; a failed read is retried until it works,
  // so the tags are there when Spark first shows instead of after the first click.
  function refreshChips(retries = 20) {
    const retry = () => {
      if (retries > 0) setTimeout(() => refreshChips(retries - 1), 250);
    };
    api.chipTags(500).then((c) => { chips = c; }).catch(retry);
    api.chipPersons(500).then((c) => {
      personChips = c;
      // A person deleted elsewhere must not stay switched on here.
      pickedPersons = pickedPersons.flatMap((p) => c.filter((x) => x.id === p.id));
    }).catch(() => {});
  }
  refreshChips();

  // Walking back with Up shows the chips of that earlier entry, and a click changes that entry. Otherwise the sticky state for the next entry.
  let entryView = $state<Detail | null>(null);
  const viewing = $derived(entryView !== null);
  const activeTags = $derived(viewing ? entryView!.tags : picked);
  const activePersons = $derived(viewing ? entryView!.persons : pickedPersons);
  const onInbox = $derived(viewing ? entryView!.inbox : inbox);
  const onPrivate = $derived(viewing ? entryView!.private : priv);
  const onImportant = $derived(viewing ? entryView!.important : important);
  const shownDue = $derived(viewing ? (entryView!.follow_up_at !== null ? toInputDate(entryView!.follow_up_at) : null) : effDue);
  /** While an earlier entry is on the line, a chip click changes that entry. Returns true when it did. */
  function onEntry(job: (id: number) => Promise<unknown>): boolean {
    if (!viewing) return false;
    const id = entryView!.id;
    void (async () => {
      try {
        await job(id);
        await showEntry();
      } catch (e) {
        flash(e instanceof Error ? e.message : String(e));
      }
      input?.focus();
    })();
    return true;
  }
  const isPicked = (t: Tag) => activeTags.some((p) => p.id === t.id);
  const isSelected = (t: Tag) => isPicked(t) || pending.some((p) => !p.smart && p.name.toLowerCase() === t.name.toLowerCase());
  async function openPopup(kind: "tags" | "persons" | "extras", event: MouseEvent) {
    if (popup?.kind === kind) {
      closePopup();
      return;
    }
    const left = (event.currentTarget as HTMLElement).getBoundingClientRect().left;
    // Load first, so the list window opens at its real size, not empty.
    if (kind === "tags") allTags = (await api.listTags().catch(() => [])).filter((x) => !x.hidden);
    if (kind === "extras") await loadDueSteps();
    popup = { kind, left };
    sendList(left);
  }
  // Clicking the list window takes focus from Spark. That is not a reason to close the list.
  async function onWindowBlur() {
    if (!popup) return;
    if (await api.listKeepOpen().catch(() => false)) return;
    closePopup();
  }
  function closePopup() {
    if (!popup) return;
    popup = null;
    // The list window fades its box out, then hides. It shares the window with the morning brief:
    // bring the brief back if it is still waiting (that cancels the hide).
    api.listShow("close-list", []).then(() => { if (asking) api.listShow("brief", []).catch(() => {}); }).catch(() => {});
    input?.focus();
  }
  // What the list window shows: every tag or person, the active ones lit.
  const listItems = () =>
    popup?.kind === "extras"
      ? [
          { id: 1, name: "Review", color: null, on: onInbox },
          ...EXTRA_DUES.map((d, i) => ({ id: i + 2, name: d.label, color: null, on: dueSteps[i] != null && shownDue === dueSteps[i] })),
          ...(typedEvery ? [{ id: REPEAT_ITEM, name: `Repeat: ${repeatLabel(typedEvery)}`, color: null, on: true }] : []),
        ]
      : popup?.kind === "tags"
        ? [...row, ...allTags.filter((t) => !row.some((r) => r.id === t.id))].map((t) => ({ id: t.id, name: t.name, color: t.color, on: isSelected(t) }))
        : personChips.map((p) => ({ id: p.id, name: p.name, color: p.color, on: activePersons.some((x) => x.id === p.id) }));
  const sendList = (left?: number) => {
    if (popup) api.listShow(popup.kind, listItems(), left).catch(() => {});
  };
  // A click in the list window switches that tag or person; the list then shows the new state.
  onMount(() =>
    onListPick((p) => {
      if (p.kind === "brief") {
        // Answered in the popup, which already slid away.
        asking = false;
        refreshDue();
        input?.focus();
      } else if (p.kind === "extras") {
        if (p.id === 1) toggleInbox();
        else if (p.id === REPEAT_ITEM) dropTypedEvery();
        else setDue(shownDue === dueSteps[p.id - 2] ? null : (dueSteps[p.id - 2] ?? null));
      } else if (p.kind === "tags") {
        const t = row.find((x) => x.id === p.id) ?? allTags.find((x) => x.id === p.id);
        if (t) toggle(t);
      } else {
        const x = personChips.find((c) => c.id === p.id);
        if (x) togglePerson(x);
      }
    }),
  );
  $effect(() => {
    void [popup, allTags, personChips, activeTags, activePersons, pending, onInbox, shownDue, dueSteps, typedEvery];
    sendList();
  });

  // A typed `#every:…` shows in the "▾" list as "Repeat: every Monday" (the chip row never moves for it).
  // A click on it takes the word out of the line again.
  const REPEAT_ITEM = 9;
  function dropTypedEvery() {
    line = line.replace(/(^|\s)#every:\S*/gi, "$1").replace(/ {2,}/g, " ");
    void oninput();
    syncMirror();
    input?.focus();
  }

  // The due choices of the "▾" list: Today, Tomorrow, Monday, as dates for the local day.
  const EXTRA_DUES = [{ label: "Due today", word: "today" }, { label: "Due tomorrow", word: "tomorrow" }, { label: "Due Monday", word: "mon" }];
  let dueSteps = $state<(string | null)[]>([]);
  async function loadDueSteps() {
    const today = dayKey(await api.now());
    dueSteps = await Promise.all(EXTRA_DUES.map((d) => api.parseDue(d.word, today)));
  }
  // Sets (or clears, with null) the due date: of the entry shown, else of the next entry.
  function setDue(date: string | null) {
    input?.focus();
    if (viewing) {
      onEntry((id) => api.updateEntry(id, { follow_up_at: date === null ? null : fromInputDate(date) }));
      return;
    }
    due = date;
  }
  function toggleInbox() {
    if (onEntry((id) => api.updateEntry(id, { inbox: !onInbox }))) return;
    inbox = !inbox;
    input?.focus();
  }
  function dueText(date: string): string {
    const [y, m, d] = date.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
  }
  function toggle(t: Tag) {
    if (!viewing && pending.some((p) => !p.smart && p.name.toLowerCase() === t.name.toLowerCase())) {
      line = line.replace(/(^|\s)#([^\s#]+)/g, (word, pre, name) => name.toLowerCase() === t.name.toLowerCase() ? pre : word);
      picked = picked.filter((p) => p.id !== t.id);
      void resolvePending(); input?.focus(); return;
    }
    const on = isPicked(t);
    if (onEntry((id) => (on ? api.detachTag(id, t.id) : api.attachTag(id, t.id)))) return;
    picked = picked.some((p) => p.id === t.id) ? picked.filter((p) => p.id !== t.id) : [...picked, t];
    input?.focus();
  }
  function clearPending() {
    resolveRun++; // a lookup still running must not bring the chips back
    pending = [];
    typedPersons = [];
  }

  async function resolvePending() {
    const mine = ++resolveRun;
    const out: { name: string; tag: Tag | null }[] = [];
    for (const name of editing ? [] : tokenNames(line, false)) {
      const smart = await smartOf(name);
      if (smart) {
        out.push(smart);
        continue;
      }
      const found = await api.findTags(name, 50);
      out.push({ name, tag: found.find((t) => t.name.toLowerCase() === name.toLowerCase()) ?? null });
    }
    const people: { name: string; person: Person | null }[] = [];
    for (const name of editing ? [] : plusNames(line, false)) {
      const found = await api.findPersons(name, 50);
      people.push({ name, person: found.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? null });
    }
    if (mine === resolveRun) {
      pending = out;
      typedPersons = people;
      await autocase();
    }
  }

  // A finished word (a space follows it) takes the casing of the tag or person it names:
  // #imPORTant becomes #important, #proj1 becomes #Proj1, +ivan becomes +Ivan. New names stay as typed.
  const reEsc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  async function autocase() {
    if (editing) return;
    let next = line;
    for (const p of pending) {
      const name = p.smart ? p.name.toLowerCase() : p.tag?.name;
      if (!name || name === p.name) continue;
      next = next.replace(new RegExp(String.raw`(?<=^|\s)#${reEsc(p.name)}(?=\s)`, "giu"), () => `#${name}`);
    }
    const swapPerson = (sign: string, typed: string, name: string) => {
      next = next.replace(new RegExp(String.raw`(?<=^|\s)${reEsc(sign)}("?)${reEsc(typed)}\1(?=\s)`, "giu"), (_m, q) => `${sign}${q}${name}${q}`);
    };
    for (const t of typedPersons) if (t.person) swapPerson("+", t.name, t.person.name);
    for (const p of pickedPersons) swapPerson("-", p.name, p.name);
    if (next === line) return;
    const at = input?.selectionStart ?? null;
    line = next;
    await tick();
    if (at !== null) input?.setSelectionRange(at, at);
    syncMirror();
  }

  async function oninput() {
    resolvePending();
    const text = editing ? "" : line;
    const m = /(^|\s)#([^\s#]*)$/.exec(text);
    const p = m ? null : personHint(text, pickedPersons.length > 0);
    hintKind = m ? "tag" : (p?.kind ?? "tag");
    hint = m ? m[2] : p ? p.text : null;
    sel = 0;
    const mine = ++lookup;
    if (hint !== null) {
      const low = hint.toLowerCase();
      const found: (Tag | Person)[] =
        hintKind === "tag"
          ? await api.findTags(hint)
          : hintKind === "plus"
            ? await api.findPersons(hint)
            : pickedPersons.filter((x) => x.name.toLowerCase().includes(low)).sort((a, b) => Number(b.name.toLowerCase().startsWith(low)) - Number(a.name.toLowerCase().startsWith(low)));
      if (mine === lookup) {
        suggestions = found;
        // A name typed in full picks that tag, not a longer one that starts with it.
        sel = Math.max(0, found.findIndex((t) => t.name.toLowerCase() === low));
      }
    } else {
      suggestions = [];
    }
  }

  function closeHint() {
    lookup++; // a lookup still running must not bring the list back
    hint = null;
    suggestions = [];
  }

  function pick(t: Tag | Person) {
    line =
      hintKind === "tag"
        ? line.replace(/(?<=^|\s)#[^\s#]*$/, `#${t.name} `)
        : line.replace(TRAILING(hintKind === "plus" ? "+" : "-"), `${sigil(hintKind)}${quoteName(t.name)} `);
    closeHint();
    resolvePending();
    input?.focus();
  }

  // Up-arrow walk through the newest entries. `at` -1 means not walking.
  let recent = $state<Entry[]>([]);
  let at = $state(-1);
  let draft = "";
  let walk: Promise<void> = Promise.resolve();
  let editing = $derived(at >= 0);
  // Active people switched off for this entry by a typed `-Name`.
  let offNames = $derived(minusNames(editing ? "" : line, false, pickedPersons.map((p) => p.name)).map((n) => n.toLowerCase()));

  // The saved-text ghost that fades out above the line. `saves` restarts it.
  let ghost = $state("");
  let saves = $state(0);
  let ghostTimer: ReturnType<typeof setTimeout>;

  api.status().then((s) => {
    hotkey = s.hotkey;
    // Only a problem gets a chip: Spark stays snug when all is well.
    const parts: string[] = [];
    if (!s.hotkey_ok) parts.push(`Hotkey ${s.hotkey}: NOT registered`);
    if (s.note) parts.push(s.note);
    warning = parts.length ? { word: s.hotkey_ok ? "Note" : "Hotkey", text: parts.join(" · ") } : null;
  });
  // The warning chip opens TinkerBell's Settings, where the hotkey and the other startup choices are.
  async function openSettings() {
    try {
      await api.gotoSet("settings");
      await api.openMain();
    } catch {
      flash("Could not open TinkerBell.");
    }
  }

  // Set when something without a help text was clicked in help mode: the line then takes the note.
  let helpNote = $state<{ what: string } | null>(null);
  $effect(() => {
    if (!helpMode.on && helpNote) {
      helpNote = null;
      line = "";
    }
  });
  async function saveHelpNote() {
    const n = helpNote;
    const text = line.trim();
    if (!n || !text) return;
    try {
      const tag = await api.findOrCreateTag("help-request");
      await api.createEntry(`Contact the developer: please explain ${n.what} (screen: Spark). I wrote: ${text}`, [tag.id], false, true);
      flash("Noted in Review (help-request).");
    } catch (e) {
      flash(`Could not save the note: ${e}`);
    }
    helpNote = null;
    line = "";
    syncMirror();
  }

  // Help mode: the help itself is in TinkerBell, so a click here sends it the topic and brings it up.
  onMount(() =>
    installHelpMode(async (topic, e) => {
      // While the line takes the note, a click in it is just a click in the field.
      if (helpNote && (e.target as HTMLElement).closest(".line-wrap")) return;
      if (!topic) {
        // No help text: the normal line becomes the note field (Enter saves it for the developer).
        helpNote = { what: describeClick(e.target as HTMLElement) };
        line = "";
        input?.focus();
        return;
      }
      helpNote = null;
      setHelp(false);
      try {
        await api.gotoSet(`help:${topic}`);
        await api.openMain();
      } catch {
        flash("Could not open TinkerBell.");
      }
    }),
  );

  // Files dropped on Spark go to the Inbox; the result shows as a short message.
  let messageTimer: ReturnType<typeof setTimeout>;
  onMount(() =>
    listenForDrops((text) => {
      flash(text);
      input?.focus();
    }),
  );

  // Every short message stays 4 s; the next key press clears it, so it never covers what is typed.
  const MESSAGE_MS = 4000;
  function flash(text: string) {
    message = text;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => (message = ""), MESSAGE_MS);
  }

  function show(text: string) {
    ghost = text;
    saves += 1;
    clearTimeout(ghostTimer);
    ghostTimer = setTimeout(() => (ghost = ""), ms() * 2.25); // the ghost-out animation (themes)
  }

  function stopWalking() {
    at = -1;
    recent = [];
    draft = "";
    entryView = null;
  }

  async function save() {
    if (helpNote) {
      await saveHelpNote();
      return;
    }
    const raw = line;
    const names = editing ? [] : tokenNames(raw, true);
    const activeNames = pickedPersons.map((p) => p.name);
    const plus = editing ? [] : plusNames(raw, true);
    const off = editing ? [] : minusNames(raw, true, activeNames).map((n) => n.toLowerCase());
    // The first line is the title. Further lines are the description. Tags and people anywhere count for the whole entry.
    const cut = raw.indexOf("\n");
    const titleRaw = cut < 0 ? raw : raw.slice(0, cut);
    const description = cut < 0 ? "" : raw.slice(cut + 1).split("\n").map((l) => (editing ? l : composeText(stripTokens(l), activeNames))).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    const text = (editing ? titleRaw : composeText(stripTokens(titleRaw), activeNames)).trim();
    closeHint();
    if (!text) {
      // Tags apply to the entry being saved, so a line of only tags saves nothing.
      if (names.length > 0 || off.length > 0) flash("Tags and people go with an entry: add some text first");
      else line = "";
      return;
    }
    const id = editing ? recent[at].id : null;
    const walkState = { recent, at, draft };
    // The line clears at once, so the next thought can be typed right away.
    line = "";
    clearPending();
    if (id !== null) stopWalking();
    try {
      if (id !== null) {
        await api.updateEntryText(id, text);
        if (description) await api.updateEntry(id, { description });
      } else {
        const ids = picked.map((t) => t.id);
        let asPrivate = priv;
        let asInbox = inbox;
        let asImportant = important;
        let dueDate = due;
        let repeat: Rule | null = null;
        for (const name of names) {
          const smart = await smartOf(name);
          if (smart?.smart === "inbox") asInbox = true;
          else if (smart?.smart === "private") asPrivate = true;
          else if (smart?.smart === "important") asImportant = true;
          else if (smart?.smart === "due") dueDate = smart.date ?? dueDate;
          else if (smart?.smart === "every") repeat = smart.rule ?? repeat;
          else {
            const tag = await api.findOrCreateTag(name);
            if (!ids.includes(tag.id)) ids.push(tag.id);
          }
        }
        const personIds = pickedPersons.filter((p) => !off.includes(p.name.toLowerCase())).map((p) => p.id);
        for (const name of plus) {
          const person = await api.findOrCreatePerson(name);
          if (!personIds.includes(person.id)) personIds.push(person.id);
        }
        const made = await api.createEntry(text, ids, asPrivate, asInbox, dueDate ? fromInputDate(dueDate) : null, personIds, asImportant);
        if (repeat) await api.setRecurrence(made.id, repeat, dayKey(await api.now()));
        if (description) await api.updateEntry(made.id, { description });
        due = null;
        important = false;
        refreshChips();
      }
      show(text);
    } catch (e) {
      if (line === "") {
        // Nothing is lost when a save fails: the text and the edit link come back.
        line = raw;
        ({ recent, at, draft } = walkState);
        resolvePending();
        if (at >= 0) void showEntry();
      }
      flash(e instanceof Error ? e.message : String(e));
    }
  }

  async function older() {
    if (!editing) {
      recent = await api.recentEntries();
      if (recent.length === 0) return;
      draft = line;
      at = 0;
    } else if (at < recent.length - 1) {
      at += 1;
    } else {
      return;
    }
    line = recent[at].text; // unsaved changes to the previous one are dropped
    await showEntry();
  }

  // The chips follow the entry that is on the line.
  async function showEntry() {
    const id = recent[at]?.id;
    if (id === undefined) return;
    try {
      const d = await api.detail(id);
      if (recent[at]?.id === id) {
        entryView = d;
        recent[at].private = d.private; // the blur follows the Private chip
      }
    } catch {
      entryView = null;
    }
  }

  async function newer() {
    if (!editing) return;
    if (at > 0) {
      at -= 1;
      line = recent[at].text;
      await showEntry();
    } else {
      line = draft;
      stopWalking();
    }
  }

  // A private entry reached with Up or Down stays blurred until Enter, Backspace or
  // Space is pressed. That one key press only unblurs; it is not used as input.
  let revealed = $state(false);
  let blurred = $derived(editing && !!recent[at]?.private && !revealed);
  $effect(() => {
    void at;
    revealed = false;
  });

  function onkeydown(event: KeyboardEvent) {
    if (message) {
      message = "";
      clearTimeout(messageTimer);
    }
    if (popup && event.key === "Escape") {
      event.preventDefault();
      closePopup();
      return;
    }
    if (blurred) {
      if (event.key === "Enter" || event.key === "Backspace" || event.key === " ") {
        event.preventDefault();
        revealed = true;
        return;
      }
      if (!["ArrowUp", "ArrowDown", "Escape", "Tab"].includes(event.key)) {
        event.preventDefault();
        return;
      }
    }
    const listOpen = hint !== null && suggestions.length > 0;
    // Tab completes the name in the line. Enter completes it only when the typed
    // part is not already a whole tag name; otherwise Enter saves the entry.
    // People: Enter always saves (an unknown name is created), except in `-`,
    // where a partial name has nothing to create and is completed first.
    const partial = listOpen && hintKind !== "plus" && hint !== "" && suggestions[sel].name.toLowerCase() !== hint!.toLowerCase();
    if (listOpen && (event.key === "Tab" || (event.key === "Enter" && partial))) {
      event.preventDefault();
      pick(suggestions[sel]);
    } else if (listOpen && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      event.preventDefault();
      const n = suggestions.length;
      sel = (sel + (event.key === "ArrowDown" ? 1 : n - 1)) % n;
    } else if (event.key === "Escape" && hint !== null) {
      event.preventDefault();
      closeHint();
    } else if (event.key === "Enter") {
      if (multi && event.shiftKey) return; // a new line: the description
      event.preventDefault();
      save();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      walk = walk.then(older); // queued, so fast key repeat never loses a step
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      walk = walk.then(newer);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (line !== "" || editing) {
        line = ""; // an edit that was not saved is dropped
        clearPending();
        stopWalking();
      } else {
        api.releaseFocus();
      }
    }
  }

  // Completed `#tag` and `+person` words are drawn as coloured tags behind the text; the line
  // itself stays plain text. A word counts once a space follows it, so Backspace on that space
  // turns it back into normal text.
  type Seg = { text: string; kind?: "tag" | "smart" | "person"; color?: string; fresh?: boolean };
  let segments = $derived.by((): Seg[] => {
    if (editing) return [{ text: line }];
    const re = /(?<=^|\s)(?:#([^\s#]+)|\+(?:"([^"]+)"|(\p{L}[\p{L}\p{N}_'’-]*)))(?=\s)/gu;
    const out: Seg[] = [];
    let last = 0;
    for (const m of line.matchAll(re)) {
      if (m.index > last) out.push({ text: line.slice(last, m.index) });
      if (m[1] !== undefined) {
        const found = pending.find((x) => x.name.toLowerCase() === m[1].toLowerCase());
        out.push(
          found?.smart
            ? { text: m[0], kind: "smart" }
            : { text: m[0], kind: "tag", color: found?.tag?.color ?? fallbackColor(m[1]), fresh: !!found && !found.tag },
        );
      } else {
        const name = (m[2] ?? m[3]).toLowerCase();
        const found = typedPersons.find((x) => (x.person?.name ?? x.name).toLowerCase() === name);
        out.push({ text: m[0], kind: "person", color: found?.person?.color ?? undefined, fresh: !!found && !found.person });
      }
      last = m.index + m[0].length;
    }
    if (last < line.length) out.push({ text: line.slice(last) });
    return out;
  });
  // Everything after the first line is the description: drawn greyer and in italics. Tags and
  // people there still count for the whole entry and are drawn as chips like on the first line.
  type DescSeg = Seg & { desc: boolean };
  let drawn = $derived.by((): DescSeg[] => {
    const out: DescSeg[] = [];
    let desc = false;
    for (const seg of segments) {
      if (desc) { out.push({ ...seg, desc }); continue; }
      const nl = seg.text.indexOf("\n");
      if (nl < 0) { out.push({ ...seg, desc }); continue; }
      out.push({ ...seg, text: seg.text.slice(0, nl + 1), desc: false });
      desc = true;
      if (nl + 1 < seg.text.length) out.push({ ...seg, text: seg.text.slice(nl + 1), kind: undefined, desc: true });
    }
    return out;
  });
  let mirror: HTMLDivElement | undefined = $state();
  const syncMirror = () => {
    if (mirror && input) {
      mirror.scrollLeft = input.scrollLeft;
      mirror.scrollTop = input.scrollTop;
    }
  };

  // Layout (N13): one layout at every width. Thin grip row, then the top line
  // (chips left, buttons right), then the field. Height comes first, width
  // second: when the top line is too narrow, tag chips fold into "+N".
  const MIN_H = 56;
  let width = $state(window.innerWidth);
  const MAX_H = 220;
  let grid: HTMLDivElement;
  let chipsEl: HTMLDivElement | undefined = $state();
  let shown = $state(Infinity); // unselected tag chips shown before "+N"
  let shownSel = $state(Infinity); // selected tag chips shown (they only fold when even they do not fit)
  // Selected tags always stay in the visible row, in row order. Only unselected ones fold into "+N" first.
  let visibleRow = $derived.by(() => {
    let free = shown;
    let sel = shownSel;
    return row.filter((t) => (isSelected(t) ? sel-- > 0 : free-- > 0));
  });
  let totalTags = $derived(new Set([...chips, ...row].map((t) => t.name.toLowerCase())).size);
  // "+N" lights up when a selected tag is hidden in it.
  let hiddenSelected = $derived(row.some((t) => isSelected(t) && !visibleRow.some((v) => v.id === t.id)));

  // The height the layout needs. The long empty chin below the line was an automatic size
  // (the card used to ask for the maximum). Now only the content decides, plus whatever
  // taller size the user dragged (`userH`).
  // A window taller than a fresh one (64 px) at load was restored from the user's last size: keep it.
  let userH = $state(window.innerHeight > 70 ? window.innerHeight : 0);
  function needed(): number {
    const content = Math.min(MAX_H, Math.max(MIN_H, grid ? grid.offsetHeight : 0));
    return Math.max(content, userH);
  }
  // One line or many: only a height the user chose (dragged, or restored from last time) makes the
  // input multi-line. Automatic growth (the brief card, a popover) never does, so Spark returns to
  // one line when the card closes.
  const SECOND_LINE = 28;
  let winH = $state(window.innerHeight);
  let singleH = $state(MIN_H);
  let multi = $derived(userH > 0 && Math.min(userH, winH) - singleH >= SECOND_LINE);
  const natural = () => (multi ? singleH : Math.min(MAX_H, Math.max(MIN_H, grid ? grid.offsetHeight : 0)));
  function measureSingle() {
    if (!multi && grid) singleH = Math.min(MAX_H, Math.max(MIN_H, grid.offsetHeight));
  }
  // `snap`: set the height to what the layout needs. Otherwise only grow when
  // the window is too short, so a taller window the user dragged stays as it is.
  // Spark remembers the heights it recently asked the shell for (`autoHs`, oldest first; two quick
  // resizes can report after each other). A resize to one of them is the layout; any other height is
  // the user dragging the edge, and that height is kept. No timing guess, so a fast drag right after
  // an automatic resize is never lost. Dragging back down to the content's height clears it.
  const SHELL_MAX_H = 380; // set_spark_height clamps to 56..380 (main.rs)
  let autoHs: number[] = [];
  let sized = false;
  function setHeight(h: number) {
    sized = true;
    const want = Math.round(Math.min(SHELL_MAX_H, Math.max(MIN_H, h)));
    autoHs = [...autoHs.slice(-7), want];
    return api.setSparkHeight(h).then((set) => {
      const i = autoHs.indexOf(want);
      if (i >= 0) autoHs[i] = set;
    });
  }
  function noteUserSize() {
    const h = window.innerHeight;
    const i = autoHs.findIndex((a) => Math.abs(h - a) <= 1);
    if (i >= 0) {
      autoHs = autoHs.slice(i); // the older ones are done; the window may report this height again
      return;
    }
    autoHs = [];
    userH = h > natural() + 6 ? h : 0;
  }
  // At start a window taller than its content was restored from the user's saved size.
  setTimeout(() => { if (!sized && window.innerHeight > natural() + 6) userH = window.innerHeight; }, 300);
  function fit(snap: boolean) {
    measureSingle();
    const need = needed();
    if (snap ? Math.abs(window.innerHeight - need) > 1 : window.innerHeight < need) {
      setHeight(need).catch(() => {});
    }
  }
  // While a fold measures, a "+N" that was on screen stays put. Without that, the first step (all chips
  // shown) would take it away and the last step bring it back, and it would blink with every refold.
  let folding = $state(0);
  let keepMore = $state(false);
  let keepPersonMore = $state(false);
  // A "+N" that fades out keeps its last number instead of showing "+0".
  let lastMore = 1;
  let lastPersonMore = 1;
  const moreLabel = (n: number) => (n > 0 ? (lastMore = n) : lastMore);
  const personMoreLabel = (n: number) => (n > 0 ? (lastPersonMore = n) : lastPersonMore);
  async function fold() {
    if (folding === 0) {
      keepMore = visibleRow.length < totalTags;
      keepPersonMore = pHidden > 0;
    }
    folding++;
    try {
      await foldSteps();
    } finally {
      folding--;
    }
  }
  async function foldSteps() {
    shown = Infinity;
    shownSel = Infinity;
    personCap = PERSON_MAX;
    await tick();
    const over = () => !!chipsEl && chipsEl.scrollWidth > chipsEl.clientWidth;
    // Spare width shows more people; when short, people shrink to their minimum first, then tags fold.
    while (over() && personCap > PERSON_ROW) {
      personCap--;
      await tick();
    }
    let n = row.filter((t) => !isSelected(t)).length;
    while (over() && n > 0) {
      n--;
      shown = n;
      await tick();
    }
    // No room even for the selected ones: the last of them fold into "+N", which lights up.
    let s = row.filter((t) => isSelected(t)).length;
    while (over() && s > 0) {
      s--;
      shownSel = s;
      await tick();
    }
  }
  // First start (no saved size): measure what about 4 tags and 3 people need and ask the shell
  // for that width once. The shell ignores it when a size was saved.
  let measured = false;
  function firstWidth() {
    if (measured || !chipsEl) return;
    measured = true;
    const GAP = 6;
    const probe = (cls: string, text: string) => {
      const b = document.createElement("button");
      b.className = cls;
      b.textContent = text;
      b.style.visibility = "hidden";
      b.style.position = "absolute";
      chipsEl!.append(b);
      const w = b.offsetWidth + GAP;
      b.remove();
      return w;
    };
    const tag = probe("chip tagchip", "project");
    const person = probe("chip personchip", "Frank");
    const more = probe("chip more", "+9");
    const kids = [...chipsEl.children] as HTMLElement[];
    const fixed = kids
      .filter((k) => !k.classList.contains("tagchip") && !k.classList.contains("personchip") && !k.classList.contains("more"))
      .reduce((sum, k) => sum + k.offsetWidth + GAP, 0);
    const hasPersonSep = pItems.length > 0;
    const sep = hasPersonSep ? 0 : 1 + GAP;
    const need = fixed + sep + 4 * tag + 3 * person + 2 * more;
    const chrome = window.innerWidth - chipsEl.clientWidth;
    api.sparkFirstWidth(Math.ceil(need + chrome)).catch(() => {});
  }
  // Folding shows every chip, then folds them back one by one. It runs only when what the top row shows
  // really changes: each keystroke rebuilds the typed lists as new arrays with the same content, and
  // refolding on those made the row shake while typing. A text key only changes when the content does.
  const foldKey = $derived(
    JSON.stringify([width, row.map((t) => t.name), activeTags.length, activePersons.length, viewing, personChips.map((p) => p.name), pickedPersons.length, typedPersons.map((p) => p.name), effDue, important, warning?.word, dueCount > 0]),
  );
  $effect(() => {
    void foldKey;
    fold().then(() => tick()).then(() => { firstWidth(); fit(true); });
  });
  $effect(() => {
    // A single-line input cannot hold line breaks: snapping back joins the lines with spaces.
    if (!multi && line.includes("\n")) line = line.replace(/\s*\n+\s*/g, " ");
  });
  $effect(() => {
    void multi;
    const at = input?.selectionStart ?? null;
    tick().then(() => {
      if (!input) return;
      input.focus();
      if (at !== null) input.setSelectionRange(Math.min(at, input.value.length), Math.min(at, input.value.length));
    });
  });
  $effect(() => {
    tick().then(() => fit(true));
  });
</script>

<!-- Smart tags: fixed, left of the topic tags, each with an icon. Private and Important stay on until clicked off. Inbox, the due date and a typed repeat sit behind the "▾" button (a list above Spark), which lights up while one is set; Due is for the next entry only. -->
{#snippet smartChips()}
  <button type="button" class="chip smart" data-help="smart" class:on={onPrivate} class:once={typedPrivate && !onPrivate} title="Private" onmousedown={(e) => e.preventDefault()} onclick={() => { if (onEntry((id) => api.updateEntry(id, { private: !onPrivate }))) return; priv = !priv; input?.focus(); }}>
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 015 0v2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>Private
  </button>
  <button type="button" class="chip smart" data-help="smart" class:on={onImportant} class:once={typedImportant && !onImportant} title="Important: the next entry goes to the top of the lists once it is due" onmousedown={(e) => e.preventDefault()} onclick={() => { if (onEntry((id) => api.updateEntry(id, { important: !onImportant }))) return; important = !important; input?.focus(); }}>
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M8 1.8l1.9 3.9 4.3.6-3.1 3 .7 4.3L8 11.6l-3.8 2 .7-4.3-3.1-3 4.3-.6z" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>Important
  </button>
  <button type="button" class="chip smart plus" data-help="smart" class:on={onInbox || shownDue !== null} class:once={(typedInbox && !onInbox) || (!viewing && typedDue !== null && due === null) || typedEvery !== null} title={onInbox || shownDue !== null || typedEvery ? `More: ${[onInbox ? "Review" : "", shownDue ? "due " + dueText(shownDue) : "", typedEvery ? "repeats " + repeatLabel(typedEvery) : ""].filter(Boolean).join(", ")}` : "More: Review, due date"} aria-label="More: Review, due date" onmousedown={(e) => e.preventDefault()} onclick={(e) => openPopup("extras", e)}>▾</button>
{/snippet}

<!-- Whenever Spark gets focus (hotkey or click), the cursor goes into the line. -->
<svelte:window onfocus={() => { refreshChips(); refreshDue(); input?.focus(); }} onresize={() => { width = window.innerWidth; winH = window.innerHeight; measureSingle(); noteUserSize(); fit(false); }} onmousedown={(e) => { if (popup && !(e.target as HTMLElement).closest(".chip.more, .chip.plus")) closePopup(); }} onblur={onWindowBlur} />

<div class="spark-root" class:multi>
<div class="grid" bind:this={grid}>
<div class="grip" data-help="capture" data-tauri-drag-region></div>
<!-- Mouse down on a window button must not take focus from the line. The eye button (N5) gets its spot here. -->
<WindowButtons kind="spark" {hotkey} />
  <div class="line-wrap" data-help="capture">
    <div class="line-mirror" class:multi aria-hidden="true" bind:this={mirror}>{#each drawn as seg}{#if seg.kind}<span class="tok {seg.kind}" class:desc={seg.desc} class:fresh={seg.fresh} style:--tok-color={seg.color}>{seg.text}</span>{:else if seg.desc}<span class="desc">{seg.text}</span>{:else}{seg.text}{/if}{/each}</div>
    <!-- svelte-ignore a11y_autofocus -->
    {#if multi}
      <textarea
        id="line"
        aria-label="Type a thought"
        class:blurred
        readonly={blurred}
        class:editing
        class:saving={ghost !== ""}
        autocomplete="off"
        spellcheck="false"
        placeholder={helpNote ? "No help for that yet. What should it explain? Enter saves" : ""}
        bind:this={input}
        bind:value={line}
        oninput={() => { oninput(); syncMirror(); }}
        onscroll={syncMirror}
        {onkeydown}
      ></textarea>
    {:else}
    <input
      id="line"
      aria-label="Type a thought"
      class:blurred
      readonly={blurred}
      class:editing
      class:saving={ghost !== ""}
      type="text"
      autocomplete="off"
      spellcheck="false"
      placeholder={helpNote ? "No help for that yet. What should it explain? Enter saves" : ""}
      autofocus
      bind:this={input}
      bind:value={line}
      oninput={() => { oninput(); syncMirror(); }}
      onscroll={syncMirror}
      {onkeydown}
    />
    {/if}
    {#key saves}
      {#if ghost}<span class="ghost">{ghost}</span>{/if}
    {/key}
    {#if message}
      <!-- A short message fades in over the right end of the line and never adds a row. -->
      <span class="spark-msg" role="status" transition:fade={{ duration: ms() }}>{message}</span>
    {/if}
    {#if !helpNote}
      <!-- The empty line's hint, always the same, with key caps (a placeholder cannot show them). -->
      <span class="line-hint" class:multi class:gone={line !== "" || ghost !== ""} aria-hidden="true">Type a thought, remember on <kbd>Enter</kbd>, <kbd>Esc</kbd> returns to the previous program</span>
    {/if}
  </div>
  <div class="tags">
    <!-- The suggestion row and the chip row share one slot and crossfade. -->
    <div class="chip-slot">
    {#if hint !== null}
      <div class="chips suggest" role="listbox" transition:fade={{ duration: ms() }}>
        {#each suggestions as t, i (t.id)}
          <button type="button" class="chip" class:on={i === sel} onmousedown={(e) => e.preventDefault()} onclick={() => pick(t)}>{hintKind === "tag" ? "#" : ""}{t.name}</button>
        {:else}
          <span class="info">
            {#if hintKind === "tag"}{hint === "" ? "No tags yet" : `New tag "${hint}": press Enter`}
            {:else if hintKind === "plus"}{hint === "" ? "Type a name: Enter creates a new person" : `New person "${hint}": press Enter`}
            {:else}No active person matches{/if}
          </span>
        {/each}
      </div>
    {:else}
      <!-- Mouse down on a chip must not take focus from the line. -->
      <div class="chips" role="group" aria-label="Tags" bind:this={chipsEl} transition:fade={{ duration: ms() }}>
        {@render smartChips()}
        <span class="sep" aria-hidden="true"></span>
        {#each visibleRow as t (t.name.toLowerCase())}
          <button animate:tileFlip={{ duration: ms() }} in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip tagchip" data-help="capture" aria-pressed={isSelected(t)} class:on={isSelected(t)} class:once={pendingIds.has(t.id)} style:--tag-color={t.color ?? undefined} onmousedown={(e) => e.preventDefault()} onclick={() => toggle(t)}>{t.name}</button>
        {/each}
        {#if visibleRow.length < totalTags || (folding > 0 && keepMore)}
          <button in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip more" data-help="capture" class:lit={hiddenSelected} title={hiddenSelected ? "Selected tags are hidden here: click to see all" : "Show all tags"} onmousedown={(e) => e.preventDefault()} onclick={(e) => openPopup("tags", e)}>+{moreLabel(totalTags - visibleRow.length)}</button>
        {/if}
        {#if pItems.length > 0}
          <span class="sep" aria-hidden="true" in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }}></span>
          {#each pItems as it (it.key)}
            <button animate:tileFlip={{ duration: ms() }} in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip personchip" style:--tag-color={it.person?.color ?? fallbackColor(it.name)} data-help="persons" class:on={(it.active || it.once) && !it.off} aria-pressed={(it.active || it.once) && !it.off} class:once={it.once || it.off} class:off={it.off} title={it.off ? "Switched off for the entry you are typing" : "Person: click to toggle"} onmousedown={(e) => e.preventDefault()} onclick={() => it.person ? togglePerson(it.person) : removeTypedPerson(it.name)}><span class="nm">{it.name}</span></button>
          {/each}
        {/if}
        {#if pHidden > 0 || (folding > 0 && keepPersonMore)}
          <button in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip more" data-help="capture" title="Show all people" onmousedown={(e) => e.preventDefault()} onclick={(e) => openPopup("persons", e)}>+{personMoreLabel(pHidden)}</button>
        {/if}
      </div>
    {/if}
    </div>
    <div class="flags">
      {#if warning}
        <button in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} type="button" class="chip warn" data-help="capture" title={`${warning.text}. Click to open Settings.`} onmousedown={(e) => e.preventDefault()} onclick={openSettings}>⚠ {warning.word}</button>
      {/if}
      {#if dueCount > 0}
        <span in:slotIn={{ duration: ms() }} out:slotOut={{ duration: ms() }} class="dueinfo" data-help="reminders" title="Entries that are due. Manage them in TinkerBell.">{dueCount} due</span>
      {/if}
    </div>
  </div>
</div>
</div>
