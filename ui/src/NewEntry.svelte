<script lang="ts">
  import { errorText } from "./lib/errors";
  import { untrack } from "svelte";
  import ChipPick from "./ChipPick.svelte";
  import { api } from "./lib/api";
  import { readCaptureLine, resolveCaptureTokens, smartOf, tokenNames } from "./lib/spark";
  import { plusNames, personHint, quoteName, TRAILING } from "./lib/persons";
  import { dropToken } from "./lib/entryline";
  import { ms } from "./lib/motion";
  import { dayKey, fromInputDate } from "../../phone/snooze.js";

  // The "+ New entry" row (RV3 #43): the text field plus a strip of chips, Spark-style. Tags, then people, the most
  // common in fixed slots, "+N" for all; Private, Important and the due date. A click switches a chip on or off for
  // the draft. The draft starts as the open filters and stays for the next entry until clicked off or the row closes.
  // Typing works like Spark: `#tag`, `+name`, `-name`, and system words (`#important`, `#due:fri`, `#every:mon`);
  // a typed tag or person lights its chip, and clicking a lit typed chip takes the word out of the text.
  type Item = { id: number; name: string; color: string | null; hidden?: boolean; folder_id: number | null };
  let {
    tagFilters,
    personFilters,
    tags,
    persons,
    onsaved,
    onclose,
    onerror,
  }: {
    tagFilters: number[];
    personFilters: number[];
    /** All tags and people the sidebar knows: the draft starts with the filtered ones, typed names light theirs. */
    tags: Item[];
    persons: Item[];
    /** The entry was made. `origin` is the text field, `chips` the lit chips: the capture motion starts from them. */
    onsaved: (id: number, origin: DOMRect, chips: HTMLElement[]) => Promise<void>;
    onclose: () => void;
    onerror: (message: string) => void;
  } = $props();

  let text = $state("");
  // Esc drops the typed text first (it turns red, falls, goes grey and fades: the opposite of a save); Esc on an empty line closes the row.
  let dropped = $state("");
  let drops = $state(0);
  let dropTimer: ReturnType<typeof setTimeout>;
  function drop(): boolean {
    if (!text.trim()) return false;
    dropped = text;
    drops += 1;
    text = "";
    clearTimeout(dropTimer);
    dropTimer = setTimeout(() => (dropped = ""), ms() * 2.25);
    return true;
  }
  /** The ✕: drops what is typed (it falls first), then closes the row. */
  function cancelAndClose() {
    if (drop()) setTimeout(onclose, ms() * 2.25);
    else onclose();
  }
  /** Tab completes the `#tag` or `+name` being typed at the end of the line, like Spark; it never leaves the field then. */
  async function completeWord(e: KeyboardEvent) {
    const tag = /(?<=^|\s)#([^\s#]*)$/.exec(text);
    const person = tag ? null : personHint(text, false);
    if (!tag && person?.kind !== "plus") return; // nothing being typed: Tab moves on as usual
    e.preventDefault();
    const typed = text;
    const part = tag ? tag[1] : person!.text;
    const found = (tag ? await api.findTags(part) : await api.findPersons(part)).filter((x) => !x.hidden);
    if (!found.length || text !== typed) return;
    const low = part.toLowerCase();
    const best = found.find((x) => x.name.toLowerCase() === low) ?? found[0];
    text = tag ? typed.replace(/(?<=^|\s)#[^\s#]*$/, `#${best.name} `) : typed.replace(TRAILING("+"), `+${quoteName(best.name)} `);
  }
  let field: HTMLInputElement;
  let strip: HTMLDivElement;
  let draftTags = $state<Item[]>(untrack(() => tagFilters.flatMap((id) => tags.filter((t) => t.id === id))));
  let draftPersons = $state<Item[]>(untrack(() => personFilters.flatMap((id) => persons.filter((p) => p.id === id))));
  let priv = $state(false);
  let important = $state(false);
  let due = $state("");

  $effect(() => field.focus());
  /** "+ New entry" clicked again while the row is open. */
  export const focus = () => field.focus();

  // What the typed text lights: known tags and people by name, and the system words.
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const typedTags = $derived(tokenNames(text, false).flatMap((n) => tags.filter((t) => same(t.name, n))));
  const typedPersons = $derived(plusNames(text, false).flatMap((n) => persons.filter((p) => same(p.name, n))));
  const union = (a: Item[], b: Item[]) => [...a, ...b.filter((x) => !a.some((y) => y.id === x.id))];
  const shownTags = $derived(union(draftTags, typedTags));
  const shownPersons = $derived(union(draftPersons, typedPersons));

  let typed = $state<{ private?: string; important?: string; due?: { word: string; date: string } }>({});
  let typedSeq = 0;
  $effect(() => {
    const names = tokenNames(text, false);
    const mine = ++typedSeq;
    (async () => {
      const found: typeof typed = {};
      for (const name of names) {
        const s = await smartOf(name);
        if (s?.smart === "private" || s?.smart === "important") found[s.smart] = name;
        else if (s?.smart === "due" && s.date) found.due = { word: name, date: s.date };
      }
      if (mine === typedSeq) typed = found;
    })().catch(() => {});
  });

  // Quick due dates, the same set as the entry panel.
  let dueChoices = $state<{ label: string; date: string }[]>([]);
  $effect(() => {
    (async () => {
      const today = dayKey(await api.now());
      const specs: [string, string][] = [["Today", "today"], ["Tomorrow", "tomorrow"], ["Monday", "monday"]];
      dueChoices = await Promise.all(specs.map(async ([label, spec]) => ({ label, date: (await api.parseDue(spec, today)) ?? "" })));
    })().catch(() => {});
  });
  const shownDue = $derived(typed.due?.date ?? due);

  function attach(list: "tags" | "persons", item: Item) {
    if (list === "tags") draftTags = union(draftTags, [item]);
    else draftPersons = union(draftPersons, [item]);
  }
  function detach(list: "tags" | "persons", item: Item) {
    if (list === "tags") {
      draftTags = draftTags.filter((t) => t.id !== item.id);
      text = dropToken(text, "#", item.name);
    } else {
      draftPersons = draftPersons.filter((p) => p.id !== item.id);
      text = dropToken(text, "+", item.name);
    }
    field.focus();
  }
  function toggleFlag(which: "private" | "important") {
    const word = typed[which];
    if (word) text = dropToken(text, "#", word);
    else if (which === "private") priv = !priv;
    else important = !important;
    field.focus();
  }
  function setDue(date: string) {
    if (typed.due) text = dropToken(text, "#", typed.due.word);
    due = date;
    field.focus();
  }

  // Saving reads the line the way Spark does: the first `#` and `+` words make tags and people, system words set
  // the system tags, a typed `-name` drops a draft person for this entry.
  let saving = false;
  // Enter finishes a word being typed the way a space does: an existing tag, person or system word lights its chip
  // and the entry saves a beat later; a brand-new word only finishes (the second Enter saves).
  let finishing = false;
  async function enter() {
    if (finishing) return;
    const open = /(?<=^|\s)([#+])([^\s#+]+)$/.exec(text);
    if (open) {
      const [, sign, word] = open;
      const known = sign === "#" ? !!(await smartOf(word)) || tags.some((t) => same(t.name, word)) : persons.some((p) => same(p.name, word));
      text += " ";
      if (!known) return;
      finishing = true;
      await new Promise((r) => setTimeout(r, ms()));
      finishing = false;
    }
    void save();
  }

  async function save() {
    const raw = text.trim();
    if (!raw || saving) return;
    saving = true;
    try {
      const { text: line, names, plus, off } = readCaptureLine(raw, draftPersons.map((p) => p.name));
      if (!line) return onerror("Tags and people go with an entry: add some text first.");
      const { tagIds, personIds, asPrivate, asInbox, asImportant, dueDate, repeat } = await resolveCaptureTokens({
        names, plus, off, tagIds: draftTags.map((t) => t.id), persons: draftPersons,
        private: priv, inbox: false, important, due,
      });
      const origin = field.getBoundingClientRect();
      const chips = [...strip.querySelectorAll<HTMLElement>(".chip.on")];
      const entry = await api.captureEntry({ text: line, tagIds, personIds, private: asPrivate, inbox: asInbox, important: asImportant,
        followUpAt: dueDate ? fromInputDate(dueDate) : null, repeat: repeat ?? null, today: dayKey(await api.now()) });
      // Like Spark: the due date and Important go with one entry; tags, people and Private stay for the next.
      if (text.trim() === raw) text = "";
      due = "";
      important = false;
      await onsaved(entry.id, origin, chips);
    } catch (e) {
      onerror(errorText(e));
    } finally {
      saving = false;
    }
  }
</script>

<input bind:this={field} bind:value={text} class:dropping={dropped !== ""} placeholder="New entry: Enter saves, Esc clears" aria-label="New entry"
  onkeydown={(e) => {
    if (e.key === "Enter") void enter();
    else if (e.key === "Tab" && !e.shiftKey) void completeWord(e);
    else if (e.key === "Escape") {
      e.stopPropagation();
      if (!drop()) onclose();
    }
  }} />
{#key drops}{#if dropped}<span class="drop-ghost" aria-hidden="true">{dropped}</span>{/if}{/key}
<button type="button" class="ne-close" aria-label="Cancel and close" onclick={cancelAndClose}>
  <span class="ne-label">Cancel and close</span>
  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
</button>
<div class="newstrip" bind:this={strip} data-help="tags">
  <div class="ns-line">
    <ChipPick kind="tag" poolKey="new" attached={shownTags} slots={6} onattach={(_, it) => attach("tags", it)} ondetach={(_, it) => detach("tags", it)} />
  </div>
  <div class="ns-line">
    <ChipPick kind="person" poolKey="new" attached={shownPersons} slots={3} onattach={(_, it) => attach("persons", it)} ondetach={(_, it) => detach("persons", it)} />
    <span class="ns-sep" aria-hidden="true"></span>
    <div class="chips" role="group" aria-label="Flags">
      <button type="button" class="chip smart" class:on={priv || !!typed.private} aria-pressed={priv || !!typed.private} data-help="private" onclick={() => toggleFlag("private")}>Private</button>
      <button type="button" class="chip smart" class:on={important || !!typed.important} aria-pressed={important || !!typed.important} data-help="smart" onclick={() => toggleFlag("important")}>Important</button>
    </div>
    <span class="ns-sep" aria-hidden="true"></span>
    <div class="chips" role="group" aria-label="Due date" data-help="reminders">
      {#each dueChoices as c (c.label)}
        <button type="button" class="chip" class:on={!!c.date && shownDue === c.date} aria-pressed={!!c.date && shownDue === c.date} onclick={() => setDue(shownDue === c.date ? "" : c.date)}>{c.label}</button>
      {/each}
      <input class="d-date" type="date" value={shownDue} onchange={(e) => setDue(e.currentTarget.value)} aria-label="Due date" />
    </div>
  </div>
</div>
