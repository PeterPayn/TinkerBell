/** Spark draft, typed tokens and entry walk. Owned by one Bar instance. */
import { fallbackColor, systemWord } from "../../../phone/compose.js";
import { onMount, tick } from "svelte";
import { ms } from "./motion";
import { helpMode, installHelpMode, setHelp, describeClick } from "./helpmode.svelte";
import { api, hasShell, onEntriesChanged, onListPick, onMinute, type Detail, type Entry, type Person, type Tag } from "./api";
import { minusNames, plusNames, personHint, quoteName, TRAILING } from "./persons";
import { listenForDrops } from "./drop";
import { dayKey, endOfDay, fromInputDate, hourOf, SOON_DAYS, toInputDate } from "../../../phone/snooze.js";
import { readCaptureLine, resolveCaptureTokens, smartOf, stripTokens, tokenNames, type Pending } from "./spark";
import { repeatLabel } from "./repeat";
import { createSparkSize } from "./sparkSize.svelte";
import { errorText } from "./errors";

export function createSparkDraft() {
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
  const PERSON_ROW = 1; // fewest person slots; tags and people fold together at about 2:1, tags winning (owner, 2026-12-07; was 3 slots kept first)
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
  // The `#word` or `+word` at the very end of the line, still being typed ("" when there is none).
  const tailWord = (sign: "#" | "+") => new RegExp(String.raw`(?<=^|\s)${sign === "+" ? String.raw`\+` : "#"}([^\s#+]+)$`, "u").exec(line)?.[1] ?? "";
  // Takes a typed system word (#private, #important) out of the line again; its chip switches off with it.
  function removeTypedSmart(kind: "private" | "important") {
    for (const p of pending.filter((x) => x.smart === kind)) line = line.replace(new RegExp(String.raw`(^|\s)#${reEsc(p.name)}(?=\s|$)`, "giu"), "$1");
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
  const BRIEF_DELAY_MS = 1000;
  let briefDelayed = false;

  // `copies`: also make the copies of repeating entries. Only at start and on focus; the backend's
  // minute job makes them otherwise. Never on a change event: that would answer a write with a write.
  async function refreshDue(copies = false) {
    try {
      const now = await api.now();
      // A read-only database must not stop the counter.
      if (copies) await api.runRecurrences(dayKey(now)).catch(() => 0);
      dueCount = await api.reviewCount();
      const due = await api.briefDue(dayKey(now), hourOf(now));
      if (asking && !due) asking = false; // the brief was done in TinkerBell (or answered elsewhere)
      if (asking) api.listShow("brief", []).catch(() => {}); // Spark came back from the tray: the brief is still waiting
      if (!asking && due) {
        // An empty brief is not worth asking about. It is checked again every minute,
        // so it still shows up once something becomes due.
        const b = await api.brief(endOfDay(now), endOfDay(now, SOON_DAYS));
        if (b.due.length + b.added.length + b.soon.length + b.untouched.length > 0) {
          // At start Spark is up first; the brief slides out of it a moment later.
          if (!briefDelayed) {
            briefDelayed = true;
            await new Promise((done) => setTimeout(done, BRIEF_DELAY_MS));
          }
          asking = true;
        }
      }
    } catch {
      // The counter is a convenience: a failed refresh shows the old number.
    }
  }
  refreshDue(true);
  // The backend says when to look again (a write anywhere, the minute tick). The dev server has no
  // backend events, so there the page keeps its own minute timer.
  if (hasShell()) {
    onEntriesChanged(() => void refreshDue());
    onMinute(() => void refreshDue());
  } else {
    setInterval(() => void refreshDue(true), 60_000);
  }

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
        flash(errorText(e));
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
  // "＋ New tag" / "＋ New person" is the first row of those lists. When the word being typed is new, it names it.
  const NEW_ITEM = -1;
  const newItem = (kind: "tags" | "persons") => {
    const word = tailWord(kind === "tags" ? "#" : "+");
    const known = kind === "tags" ? allTags.some((t) => t.name.toLowerCase() === word.toLowerCase()) : personChips.some((p) => p.name.toLowerCase() === word.toLowerCase());
    const noun = kind === "tags" ? "tag" : "person";
    return { id: NEW_ITEM, name: word && !known ? `＋ New ${noun}: “${word}”` : `＋ New ${noun}`, color: null, on: false };
  };
  // The click either finishes the new word being typed (a space after it) or starts one (# or +) in Spark's own line,
  // which keeps the focus; the usual suggestion row there shows the look-alikes. The list closes.
  function startNew(kind: "tags" | "persons") {
    const sign = kind === "tags" ? "#" : "+";
    const word = tailWord(sign);
    const known = kind === "tags" ? allTags.some((t) => t.name.toLowerCase() === word.toLowerCase()) : personChips.some((p) => p.name.toLowerCase() === word.toLowerCase());
    if (word && !known) line += " ";
    else line = line === "" || /\s$/.test(line) ? line + sign : `${line} ${sign}`;
    void oninput();
    syncMirror();
    closePopup();
  }
  const listItems = () =>
    popup?.kind === "extras"
      ? [
          { id: 1, name: "Review", color: null, on: onInbox },
          ...EXTRA_DUES.map((d, i) => ({ id: i + 2, name: d.label, color: null, on: dueSteps[i] != null && shownDue === dueSteps[i] })),
          ...(typedEvery ? [{ id: REPEAT_ITEM, name: `Repeat: ${repeatLabel(typedEvery)}`, color: null, on: true }] : []),
        ]
      : popup?.kind === "tags"
        ? [newItem("tags"), ...[...row, ...allTags.filter((t) => !row.some((r) => r.id === t.id))].map((t) => ({ id: t.id, name: t.name, color: t.color, on: isSelected(t) }))]
        : [newItem("persons"), ...personChips.map((p) => ({ id: p.id, name: p.name, color: p.color, on: activePersons.some((x) => x.id === p.id) }))];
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
        if (p.id === NEW_ITEM) return startNew("tags");
        const t = row.find((x) => x.id === p.id) ?? allTags.find((x) => x.id === p.id);
        if (t) toggle(t);
      } else {
        if (p.id === NEW_ITEM) return startNew("persons");
        const x = personChips.find((c) => c.id === p.id);
        if (x) togglePerson(x);
      }
    }),
  );
  $effect(() => {
    void [popup, allTags, personChips, activeTags, activePersons, pending, onInbox, shownDue, dueSteps, typedEvery, line];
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
    // A word counts when it is finished by a space: #tony lights Tony, #important lights Important. The word still
    // being typed only drives the suggestion row.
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
          ? (await api.findTags(hint)).filter((t) => !t.hidden) // hidden names are not offered; typing one in full still works
          : hintKind === "plus"
            ? (await api.findPersons(hint)).filter((p) => !p.hidden)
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

  // Enter finishes a word being typed the way a space does: an existing tag, person or system word lights its chip
  // (and glides forward) and the entry saves a beat later; a brand-new word only finishes, so the dashed "new" chip
  // shows first and the second Enter saves.
  let finishing = false;
  async function enterKey() {
    if (finishing) return;
    const tag = editing ? "" : tailWord("#");
    const person = editing || tag ? "" : tailWord("+");
    if (tag || person) {
      const known = tag
        ? !!(await smartOf(tag)) || (await api.findTags(tag, 50)).some((t) => t.name.toLowerCase() === tag.toLowerCase())
        : (await api.findPersons(person, 50)).some((p) => p.name.toLowerCase() === person.toLowerCase());
      closeHint();
      line += " ";
      syncMirror();
      await resolvePending();
      if (!known) {
        input?.focus();
        return;
      }
      finishing = true;
      await new Promise((r) => setTimeout(r, ms()));
      finishing = false;
    }
    save();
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

  // Esc on a typed line drops it: the text turns red, falls, goes grey and fades (the opposite of the saved-text ghost).
  let dropped = $state("");
  let drops = $state(0);
  let dropTimer: ReturnType<typeof setTimeout>;
  function dropLine(text: string) {
    if (!text.trim()) return;
    dropped = text;
    drops += 1;
    clearTimeout(dropTimer);
    dropTimer = setTimeout(() => (dropped = ""), ms() * 2.25);
  }

  function stopWalking() {
    at = -1;
    recent = [];
    draft = "";
    entryView = null;
  }

  // While a save is on its way, Enter and the save action do nothing: no double entry.
  let saving = false;
  async function save() {
    if (saving) return;
    saving = true;
    try {
      await saveLine();
    } finally {
      saving = false;
    }
  }

  async function saveLine() {
    if (helpNote) {
      await saveHelpNote();
      return;
    }
    const raw = line;
    const { text, description, names, plus, off } = readCaptureLine(raw, pickedPersons.map((p) => p.name), editing);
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
        const { tagIds: ids, personIds, asPrivate, asInbox, asImportant, dueDate, repeat } = await resolveCaptureTokens({
          names, plus, off, tagIds: picked.map((t) => t.id), persons: pickedPersons,
          private: priv, inbox, important, due,
        });
        // One write: the entry, its repeat and its description land together or not at all.
        await api.captureEntry({ text, tagIds: ids, personIds, private: asPrivate, inbox: asInbox, important: asImportant,
          followUpAt: dueDate ? fromInputDate(dueDate) : null, repeat: repeat ?? null, today: dayKey(await api.now()), description });
        due = null;
        important = false;
        refreshChips();
      }
      show(text);
    } catch (e) {
      const why = errorText(e);
      if (line === "") {
        // Nothing is lost when a save fails: text, tags, people, flags, due date, repeat and the edit link stay as typed.
        line = raw;
        ({ recent, at, draft } = walkState);
        resolvePending();
        if (at >= 0) void showEntry();
        flash(why);
      } else {
        flash(`Not saved: ${text.length > 40 ? `${text.slice(0, 40)}…` : text}. ${why}`);
      }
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
      if (size.multi && event.shiftKey) return; // a new line: the description
      event.preventDefault();
      void enterKey();
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      walk = walk.then(older); // queued, so fast key repeat never loses a step
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      walk = walk.then(newer);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (line !== "" || editing) {
        dropLine(line);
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
    const re = /(?<=^|\s)(?:#([^\s#]+)|\+(?:"([^"]+)"|(\p{L}[\p{L}\p{N}_'’-]*)))(?=\s|$)/gu;
    const out: Seg[] = [];
    let last = 0;
    for (const m of line.matchAll(re)) {
      // The word still being typed (nothing after it) is drawn only when it already names a known tag, person or
      // keyword, so it takes its colour while typing. Unknown words stay plain until a space follows.
      if (m.index + m[0].length === line.length) {
        const typedName = (m[1] ?? m[2] ?? m[3]).toLowerCase();
        const open: Seg | null = m[1] !== undefined
          ? systemWord(m[1])
            ? { text: m[0], kind: "smart" }
            : (() => { const t = [...chips, ...allTags].find((x) => x.name.toLowerCase() === typedName); return t ? { text: m[0], kind: "tag" as const, color: t.color ?? fallbackColor(t.name) } : null; })()
          : (() => { const p = personChips.find((x) => x.name.toLowerCase() === typedName); return p ? { text: m[0], kind: "person" as const, color: p.color ?? undefined } : null; })();
        if (!open) continue;
        if (m.index > last) out.push({ text: line.slice(last, m.index) });
        out.push(open);
        last = m.index + m[0].length;
        continue;
      }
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

  const size = createSparkSize({
    get row() { return row; }, get chips() { return chips; },
    get pHidden() { return pHidden; }, get pItems() { return pItems; },
    get personCap() { return personCap; }, set personCap(v) { personCap = v; },
    PERSON_MAX, PERSON_ROW, isSelected,
  });
  // Folding shows every chip, then folds them back one by one. It runs only when what the top row shows
  // really changes: each keystroke rebuilds the typed lists as new arrays with the same content, and
  // refolding on those made the row shake while typing. A text key only changes when the content does.
  const foldKey = $derived(
    JSON.stringify([size.width, row.map((t) => t.name), activeTags.length, activePersons.length, viewing, personChips.map((p) => p.name), pickedPersons.length, typedPersons.map((p) => p.name), effDue, important, warning?.word, dueCount > 0]),
  );
  $effect(() => {
    void foldKey;
    const refold = () => size.fold().then(() => tick()).then(() => { size.firstWidth(); size.fit(true); });
    void refold();
    // Once more when the chips have faded in and out: a fold that ran while a chip was still leaving measured too
    // little room and left chips in "+N" (a lit tag that went away again did not give its slot back).
    const settle = setTimeout(() => void refold(), ms() * 1.3);
    return () => clearTimeout(settle);
  });
  $effect(() => {
    // A single-line input cannot hold line breaks: snapping back joins the lines with spaces.
    if (!size.multi && line.includes("\n")) line = line.replace(/\s*\n+\s*/g, " ");
  });
  $effect(() => {
    void size.multi;
    const at = input?.selectionStart ?? null;
    tick().then(() => {
      if (!input) return;
      input.focus();
      if (at !== null) input.setSelectionRange(Math.min(at, input.value.length), Math.min(at, input.value.length));
    });
  });
  $effect(() => {
    tick().then(() => size.fit(true));
  });

  return {
    get line() { return line; }, set line(value: typeof line) { line = value; },
    get input() { return input; }, set input(value: typeof input) { input = value; },
    get grid() { return size.grid; }, set grid(value: HTMLDivElement) { size.grid = value; },
    get mirror() { return mirror; }, set mirror(value: typeof mirror) { mirror = value; },
    get chipsEl() { return size.chipsEl; }, set chipsEl(value: HTMLDivElement | undefined) { size.chipsEl = value; },
    get width() { return size.width; }, set width(value: number) { size.width = value; },
    get winH() { return size.winH; }, set winH(value: number) { size.winH = value; },
    get priv() { return priv; }, set priv(value: typeof priv) { priv = value; },
    get important() { return important; }, set important(value: typeof important) { important = value; },
    get onPrivate() { return onPrivate; },
    get typedPrivate() { return typedPrivate; },
    get onImportant() { return onImportant; },
    get typedImportant() { return typedImportant; },
    get onInbox() { return onInbox; },
    get shownDue() { return shownDue; },
    get typedInbox() { return typedInbox; },
    get viewing() { return viewing; },
    get typedDue() { return typedDue; },
    get due() { return due; },
    get typedEvery() { return typedEvery; },
    get hotkey() { return hotkey; },
    get popup() { return popup; },
    get multi() { return size.multi; },
    get drawn() { return drawn; },
    get blurred() { return blurred; },
    get editing() { return editing; },
    get ghost() { return ghost; },
    get dropped() { return dropped; },
    get drops() { return drops; },
    get helpNote() { return helpNote; },
    get saves() { return saves; },
    get message() { return message; },
    get hint() { return hint; },
    get suggestions() { return suggestions; },
    get sel() { return sel; },
    get hintKind() { return hintKind; },
    get visibleRow() { return size.visibleRow; },
    get pendingIds() { return pendingIds; },
    get totalTags() { return size.totalTags; },
    get folding() { return size.folding; },
    get keepMore() { return size.keepMore; },
    get hiddenSelected() { return size.hiddenSelected; },
    get pItems() { return pItems; },
    get pHidden() { return pHidden; },
    get keepPersonMore() { return size.keepPersonMore; },
    get warning() { return warning; },
    get dueCount() { return dueCount; },
    onEntry,
    openPopup,
    refreshChips,
    refreshDue,
    measureSingle: size.measureSingle,
    noteUserSize: size.noteUserSize,
    fit: size.fit,
    closePopup,
    onWindowBlur,
    oninput,
    syncMirror,
    onkeydown,
    pick,
    isSelected,
    toggle,
    moreLabel: size.moreLabel,
    togglePerson,
    removeTypedPerson,
    removeTypedSmart,
    personMoreLabel: size.personMoreLabel,
    openSettings,
    dueText,
  };
}

export type SparkDraft = ReturnType<typeof createSparkDraft>;
