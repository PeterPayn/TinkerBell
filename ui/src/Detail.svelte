<script lang="ts">
  import { errorText } from "./lib/errors";
  // Rarely needed fields (handed to, repeat, dates, history) sit behind "More". The choice stays when another entry opens.
  let showMore = $state(false);
  import { reveals } from "./lib/reveal.svelte";
  import { api, openUrl, type Detail, type HistoryRow, type Person, type Status, type Tag } from "./lib/api";
  import { fold } from "./lib/fold";
  import { findLinks } from "./lib/links";
  import { snap, snapshotChanged, forEntry } from "./lib/undo";
  import Attachments from "./Attachments.svelte";
  import ChipPick from "./ChipPick.svelte";
  import Suggest from "./lib/Suggest.svelte";
  import { similar } from "./lib/similar";
  import { systemChoices, type Option } from "./lib/entryline";
  import { smartOf } from "./lib/spark";
  import { systemWord } from "../../phone/compose.js";
  import { SNOOZE_CHOICES as TIMED_CHOICES, closestChoice, dayKey, fromInputDate, snoozeUntil, toInputDate, type SnoozeChoice } from "../../phone/snooze.js";
  import { WEEKDAY_SPECS, repeatLabel, repeatSpec } from "./lib/repeat";

  let {
    id,
    onchange,
    ondelete,
    ondone,
    onclose,
    reviewNext,
    nextAny = false,
    onundo,
    pinned = false,
    from = 0,
  }: {
    id: number;
    onchange: () => void;
    /** Deletes the entry the way the row's own Delete button does (the bin effect, the Undo toast). */
    ondelete: (id: number) => Promise<void>;
    /** Sets Done the way the row's Done button does. Resolves true when the row played it, false when the entry is not in the list. */
    ondone?: (id: number) => Promise<boolean>;
    onclose: () => void;
    /** Removes the entry from the Inbox and opens the next one. Shown for every entry that is in the Inbox, in any list. */
    reviewNext?: () => void;
    /** The brief: Next works on every entry, not only Inbox ones. */
    nextAny?: boolean;
    /** Offers the Undo toast for a single change. */
    onundo?: (label: string, run: () => Promise<void>) => void;
    /** The row is pinned on top of the list (opened from outside it): the header shows the pin too. */
    pinned?: boolean;
    /** Where the content slides in from, in px: positive from below (the new row is further down), 0 just fades. */
    from?: number;
  } = $props();

  let d = $state<Detail | null>(null);
  let hist = $state<HistoryRow[]>([]);
  let error = $state("");
  // Linked to a phone: "Remove from phone" shows.
  let onPhone = $state(false);
  let text = $state("");
  let description = $state("");
  let handedTo = $state("");
  let followUp = $state("");
  let showCal = $state(false);
  let calDate = $state("");
  let calTime = $state("09:00");
  let calMinutes = $state(30);
  let calNote = $state("");
  let holiday = $state<{ name: string; before: string; after: string } | null>(null);

  const locked = $derived((d?.private ?? false) && !reveals.get(id));
  const deleted = $derived(d?.deleted_at != null);
  const links = $derived(d ? findLinks(d.text + "\n" + d.description) : []);

  // Only the newest answer counts: an answer for an entry that is no longer open is dropped (like Main's list).
  let loadSeq = 0;
  async function load() {
    const mine = ++loadSeq;
    try {
      const fresh = await api.detail(id);
      if (fresh.private) await reveals.refresh(fresh.id);
      const rows = await api.history(fresh.id);
      if (mine !== loadSeq || id !== fresh.id) return;
      const r = fresh.private ? reveals.get(fresh.id) : undefined;
      const shown = r ? { ...fresh, text: r.text, description: r.description } : fresh;
      d = shown;
      hist = rows;
      onPhone = (await api.syncLinked().catch(() => [] as number[])).includes(fresh.id);
      text = shown.text;
      description = shown.description;
      handedTo = shown.handed_to ?? "";
      followUp = toInputDate(shown.follow_up_at);
    } catch (e) {
      if (mine === loadSeq) error = errorText(e);
    }
  }

  async function putOnPhone() {
    try {
      const peer = await api.syncPeer();
      if (!peer) { error = "No phone is known yet. Send once from the phone to the PC."; return; }
      await api.syncLink(peer.id, id);
      onPhone = true;
      onchange();
    } catch (e) {
      error = errorText(e);
    }
  }

  async function removeFromPhone() {
    try {
      await api.syncRemoveFromPhone(id);
      onPhone = false;
      onchange();
    } catch (e) {
      error = errorText(e);
    }
  }

  // A new entry starts clean: nothing from the last one stays open or typed. "More" stays as it was (intended).
  // The typed tag and person fields and their dropdowns sit inside the {#key} block below, so they start empty too.
  $effect(() => {
    void id;
    showCal = false;
    calNote = "";
    error = "";
    load();
  });

  // Quick due dates (Today, Tomorrow, Monday); the lit one matches the saved date, a second click clears it.
  let dueChoices = $state<{ label: string; date: string }[]>([]);
  $effect(() => {
    void id;
    (async () => {
      const today = dayKey(await api.now());
      const specs: [string, string][] = [["Today", "today"], ["Tomorrow", "tomorrow"], ["Monday", "monday"]];
      dueChoices = await Promise.all(specs.map(async ([label, spec]) => ({ label, date: (await api.parseDue(spec, today)) ?? "" })));
    })().catch(() => {});
  });
  const dueDate = $derived(toInputDate(d?.follow_up_at ?? null));
  const setDue = (date: string) => runUndo("Due date changed.", (eid) => api.updateEntry(eid, { follow_up_at: date ? fromInputDate(date) : null }));

  // Quiet hint when the snooze date is a public holiday. The date stays unless the owner moves it.
  $effect(() => {
    const date = toInputDate(d?.snooze_until ?? null);
    let stale = false;
    if (!date) holiday = null;
    else api.holidayHint(date).then((h) => { if (!stale) holiday = h; }).catch(() => { if (!stale) holiday = null; });
    return () => { stale = true; };
  });

  // When the reveal times out or the window loses focus, drop the real text.
  let wasShown = false;
  $effect(() => {
    const now = !!reveals.get(id);
    if (wasShown && !now) {
      if (d?.private) {
        text = "";
        description = "";
        d = { ...d, text: "", description: "" };
      }
      load();
    }
    wasShown = now;
  });

  /** Run a change, then refresh the panel and tell the list. False when it failed (the error line says why). */
  async function run(change: (eid: number) => Promise<unknown>, eid = id): Promise<boolean> {
    try {
      await forEntry(eid, change);
      if (id === eid) await load();
      onchange();
      return true;
    } catch (e) {
      if (id === eid) {
        await load();
        if (id === eid) error = errorText(e);
      }
      return false;
    }
  }

  const saveText = () => {
    if (!d || d.id !== id || locked || text.trim() === d.text) return;
    if (!text.trim()) return void (text = d.text);
    run((eid) => api.updateEntry(eid, { text }));
  };
  const saveDescription = () => {
    if (!d || d.id !== id || locked || description === d.description) return;
    run((eid) => api.updateEntry(eid, { description }));
  };
  const flag = (patch: { private?: boolean; inbox?: boolean; important?: boolean }) => runUndo("Flag changed.", (eid) => api.updateEntry(eid, patch));

  /** The quick dates next to the follow-up field fill it in; Hand off still decides. */
  async function quickFollowUp(choice: "tomorrow" | "next_monday") {
    followUp = toInputDate(snoozeUntil(choice, await api.now()));
  }
  const handOff = () => {
    if (!handedTo.trim()) return;
    const [to, due] = [handedTo, fromInputDate(followUp)];
    runUndo("Entry handed off.", (eid) => api.handOff(eid, to, due));
  };

  // The snooze option closest to the saved time is lit; "now" is refreshed whenever the time changes.
  let nowSecs = $state(Math.floor(Date.now() / 1000));
  $effect(() => {
    void d?.snooze_until;
    api.now().then((n) => (nowSecs = n)).catch(() => {});
  });
  const SNOOZE_CHOICES: { id: SnoozeChoice; label: string }[] = [...TIMED_CHOICES.map(([id, label]) => ({ id, label })), { id: "never", label: "Don't remind me" }];
  const closest = $derived(closestChoice(d?.snooze_until ?? null, d?.snooze_never ?? false, nowSecs));

  /** Like run, but offers Undo that puts back what the change altered: status, flags, dates, hand-off, repeat, tags, people, deleted. */
  async function runUndo(label: string, change: (eid: number) => Promise<unknown>, eid = id): Promise<boolean> {
    const before = d?.id === eid ? snap(d) : null;
    const ok = await run(change, eid);
    if (!ok || !before) return ok;
    try {
      const after = snap(await api.detail(eid));
      if (snapshotChanged(before, after)) {
        onundo?.(label, async () => {
          await api.restoreEntrySnapshot(eid, before, after);
          if (id === eid) await load();
          onchange();
        });
      }
    } catch (e) {
      if (id === eid) error = errorText(e);
    }
    return ok;
  }

  function snooze(choice: SnoozeChoice) {
    return runUndo("Snooze changed.", async (eid) => {
      const until = snoozeUntil(choice, await api.now());
      await api.updateEntry(eid, { snooze_until: until, snooze_never: choice === "never" });
    });
  }
  const snoozeDate = (value: string) =>
    runUndo("Snooze changed.", (eid) => api.updateEntry(eid, { snooze_until: fromInputDate(value), snooze_never: false }));

  function setRepeat(spec: string) {
    return runUndo("Repeat changed.", async (eid) => {
      const today = dayKey(await api.now());
      const rule = spec ? await api.parseRepeat(spec, today) : null;
      await api.setRecurrence(eid, rule, today);
    });
  }

  // The form opens on the follow-up date, else the next working day.
  async function openCalendarForm() {
    const eid = id;
    const date = followUp || toInputDate(snoozeUntil("tomorrow", await api.now()));
    if (id !== eid) return;
    calNote = "";
    calDate = date;
    showCal = true;
  }
  const addToCalendar = () => {
    const [date, time, minutes] = [calDate, calTime, calMinutes];
    return run(async (eid) => {
      await api.addToCalendar(eid, date, time, minutes);
      if (id === eid) {
        showCal = false;
        calNote = "Opened in your calendar app.";
      }
    });
  };

  // Tags and people are typed into a field with a dropdown of suggestions (lib/Suggest.svelte, #7).
  // A system word is never a personal tag (#44): the dropdown lists it first as a smart chip, and taking it sets the
  // system tag: Important, Private and Review switch on, due:… sets the due date, every:… sets Repeat. All with Undo.
  type TagOption = Option & { tag?: Tag; word?: string };
  type PersonOption = Option & { person: Person };

  async function systemLabel(word: string): Promise<string> {
    const s = await smartOf(word);
    if (s?.smart === "due") return s.date ? `Due: ${s.date}` : "Due: not a date yet";
    if (s?.smart === "every") return s.rule ? `Repeat: ${repeatLabel(s.rule)}` : "Repeat: not a rule yet";
    return { important: "Important", private: "Private", inbox: "Review" }[s?.smart as string] ?? word;
  }
  async function findTags(typed: string): Promise<TagOption[]> {
    const q = typed.trim().replace(/^#+/, "");
    const words = systemChoices(q);
    const smart = await Promise.all(words.map(async (word) => ({ key: `sys:${word}`, label: await systemLabel(word), fill: word, smart: true, word })));
    const found = q && !systemWord(q) ? (await api.findTags(q, 5)).filter((t) => !d?.tags.some((x) => x.id === t.id)) : [];
    const taken = new Set([...found.map((t) => t.id), ...(d?.tags.map((t) => t.id) ?? [])]);
    const near = q && !systemWord(q) && !smart.length ? similar(q, (await api.listTags()).filter((t) => !t.hidden && !taken.has(t.id))) : [];
    return [
      ...smart,
      ...found.map((t) => ({ key: `t${t.id}`, label: t.name, fill: t.name, color: t.color, tag: t })),
      ...near.map((t) => ({ key: `n${t.id}`, label: t.name, fill: t.name, color: t.color, tag: t, near: true })),
    ];
  }
  function setSystem(word: string): Promise<boolean> {
    return runUndo("System tag changed.", async (eid) => {
      const s = await smartOf(word);
      if (s?.smart === "important") return api.updateEntry(eid, { important: true });
      if (s?.smart === "private") return api.updateEntry(eid, { private: true });
      if (s?.smart === "inbox") return api.updateEntry(eid, { inbox: true });
      if (s?.smart === "due" && s.date) return api.updateEntry(eid, { follow_up_at: fromInputDate(s.date) });
      if (s?.smart === "every" && s.rule) return api.setRecurrence(eid, s.rule, dayKey(await api.now()));
      throw new Error(`"${word}" is not a day or rule I can read. Try due:fri, due:2026-12-24 or every:monday.`);
    });
  }
  const pickTag = (o: TagOption) => (o.word ? setSystem(o.word) : runUndo("Tag added.", (eid) => api.attachTag(eid, o.tag!.id)));
  function tagEnter(typed: string) {
    const name = typed.trim().replace(/^#+/, "");
    if (!name) return false;
    if (systemWord(name)) return setSystem(name);
    return runUndo("Tag added.", async (eid) => api.attachTag(eid, (await api.findOrCreateTag(name)).id));
  }

  // People: an unknown name is created.
  const bare = (s: string) => s.trim().replace(/^\+/, "").replace(/^"(.*)"$/, "$1").trim();
  async function findPersons(typed: string): Promise<PersonOption[]> {
    const q = bare(typed);
    const found = q ? (await api.findPersons(q, 5)).filter((p) => !d?.persons.some((x) => x.id === p.id)) : [];
    const taken = new Set([...found.map((p) => p.id), ...(d?.persons.map((p) => p.id) ?? [])]);
    const near = q ? similar(q, (await api.listPersons()).filter((p) => !p.hidden && !taken.has(p.id))) : [];
    return [
      ...found.map((p) => ({ key: `p${p.id}`, label: p.name, fill: p.name, color: p.color, person: p })),
      ...near.map((p) => ({ key: `n${p.id}`, label: p.name, fill: p.name, color: p.color, person: p, near: true })),
    ];
  }
  const pickPerson = (o: PersonOption) => runUndo("Person added.", (eid) => api.attachPerson(eid, o.person.id));
  function personEnter(typed: string) {
    const name = bare(typed);
    if (!name) return false;
    return runUndo("Person added.", async (eid) => api.attachPerson(eid, (await api.findOrCreatePerson(name)).id));
  }

  const remove = () => ondelete(id);

  // Done plays the row's own effect when the row is in the list; otherwise it is a plain status change.
  async function setDone() {
    const eid = id;
    if (ondone && (await ondone(eid))) {
      if (id === eid) await load();
      return;
    }
    await runUndo("Entry set to Done.", (target) => api.setStatus(target, "done"), eid);
  }

  const dateTime = (secs: number | null) =>
    secs === null ? "–" : new Date(secs * 1000).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

  const DATE_FIELDS = new Set(["follow_up_at", "snooze_until", "deleted_at", "closed_at"]);
  const FIELD_NAMES: Record<string, string> = {
    text: "Text",
    description: "Description",
    status: "Status",
    handed_to: "Handed to",
    follow_up_at: "Follow-up",
    private: "Private",
    inbox: "Review",
    snooze_until: "Snooze until",
    snooze_never: "Don't remind me",
    deleted_at: "Deleted",
    tag: "Tag",
    person: "Person",
    attachment: "Attachment",
  };
  function shown(field: string, v: string | null): string {
    if (v === null) return "–";
    if (DATE_FIELDS.has(field)) return dateTime(Number(v));
    if (v === "1") return "yes";
    if (v === "0") return "no";
    return v.length > 60 ? v.slice(0, 60) + "…" : v;
  }
</script>

<aside class="detail" aria-label="Entry detail">
  <header class="d-head">
    <!-- The header echoes the selected row: status dot, pin, the start of its text. -->
    <span class="d-title">
      {#if d}
        {#key d.id}
          <span class="d-title-in">
            {#if pinned}<svg class="d-pin" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6zM8 8.5V14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>{/if}
            <span class="dot {d.status}"></span>
            {#if d.important}<span class="imp-mark on" aria-label="Important">!</span>{/if}
            <span class="d-title-text" class:blur={locked}>{d.text}</span>
          </span>
        {/key}
      {:else}Entry{/if}
    </span>
    <button type="button" class="chip" onclick={onclose}>Close</button>
  </header>

  {#if reviewNext}
    <div class="d-review-wrap" class:open={!!d?.inbox || nextAny}>
      <div class="d-review-inner">
        <button type="button" class="d-review" class:with-row={nextAny} disabled={!d?.inbox && !nextAny} tabindex={d?.inbox || nextAny ? 0 : -1} data-help="sort" onclick={reviewNext}>Reviewed, next item</button>
        {#if nextAny}
          <div class="d-review-row">
            <button type="button" class="d-quick d-quick-done" aria-label="Done" onclick={setDone}>✓ Done</button>
            <button type="button" class="d-quick d-quick-del" aria-label="Delete" onclick={remove}>🗑 Delete</button>
          </div>
        {/if}
      </div>
    </div>
  {/if}

  {#if error}<p class="info d-error" transition:fold>{error} <button type="button" class="d-error-x" aria-label="Close message" onclick={() => (error = "")}>✕</button></p>{/if}

  {#if d}
  {#key d.id}
  <div class="d-swap" style:--from="{from}px">
    {#if deleted}
      <div class="d-banner">
        <span>Deleted {dateTime(d.deleted_at)}</span>
        <button type="button" class="chip on" onclick={() => runUndo("Entry restored.", (eid) => api.restoreEntry(eid))}>Restore</button>
      </div>
    {/if}
    <fieldset class="d-body" disabled={deleted}>

      <span class="d-label" data-help="reminders">
        Snooze: {d.snooze_never ? "never remind" : d.snooze_until ? dateTime(d.snooze_until) : "off"}
      </span>
      <div class="chips" data-help="reminders">
        {#each SNOOZE_CHOICES as c (c.id)}
          <button type="button" class="chip" class:on={closest === c.id} aria-pressed={closest === c.id} onclick={() => snooze(c.id)}>{c.label}</button>
        {/each}
        <input class="d-date" type="date" value={toInputDate(d.snooze_until)} onchange={(e) => snoozeDate(e.currentTarget.value)} aria-label="Pick a date" />
        <button type="button" class="chip" disabled={!d.snooze_until && !d.snooze_never} onclick={() => runUndo("Snooze cleared.", (eid) => api.updateEntry(eid, { snooze_until: null, snooze_never: false }))}>Clear</button>
      </div>
      {#if holiday}
        <div class="chips" transition:fold>
          <span class="d-label">{holiday.name} is a holiday. Move to the day before or after?</span>
          <button type="button" class="chip" onclick={() => snoozeDate(holiday!.before)}>Day before ({holiday.before})</button>
          <button type="button" class="chip" onclick={() => snoozeDate(holiday!.after)}>Day after ({holiday.after})</button>
        </div>
      {/if}

      <span class="d-label" data-help="sort">Status</span>
      <div class="chips" data-help="sort" role="group" aria-label="Status">
        {#each [["open", "Open"], ["waiting", "Waiting"], ["done", "Done"]] as [st, label] (st)}
          <button type="button" class="chip smart" class:on={d.status === st} aria-pressed={d.status === st} onclick={() => d!.status !== st && (st === "done" ? setDone() : runUndo(`Entry set to ${label}.`, (eid) => api.setStatus(eid, st as Status)))}>{label}</button>
        {/each}
      </div>

      <div class="chips d-flags">
        <button type="button" class="chip smart" class:on={d.private} aria-pressed={d.private} data-help="private" onclick={() => flag({ private: !d!.private })}>Private</button>
        <button type="button" class="chip smart" class:on={d.inbox} aria-pressed={d.inbox} data-help="smart" onclick={() => flag({ inbox: !d!.inbox })}>Review</button>
        <button type="button" class="chip smart" class:on={d.important} aria-pressed={d.important} data-help="smart" onclick={() => flag({ important: !d!.important })}>Important</button>
      </div>

      <div class="d-sep" role="separator"></div>
      <label class="d-label" for="d-text">Text</label>
      <textarea id="d-text" class="d-input" rows="2" bind:value={text} onblur={saveText} readonly={locked}></textarea>

      <label class="d-label" for="d-desc">Description</label>
      <textarea id="d-desc" class="d-input" rows="4" bind:value={description} onblur={saveDescription} readonly={locked}></textarea>
      {#if locked}<p class="d-note" transition:fold>Private: click the entry in the list to reveal it.</p>{/if}

      {#if links.length}
        <div class="d-links" transition:fold>
          {#each links as l (l.url)}
            {#if l.opens}<a href={l.url} onclick={(e) => (e.preventDefault(), openUrl(l.url).catch((err) => (error = errorText(err))))}>{l.url}</a>{:else}<span>{l.url}</span>{/if}
          {/each}
          {#if links.some((l) => !l.opens)}<span class="d-note">Only https links open.</span>{/if}
        </div>
      {/if}

      <Attachments {id} {locked} {onchange} {onundo} />

      <div class="d-sep" role="separator"></div>
      <span class="d-label" data-help="tags">Tags</span>
      <div data-help="tags">
        <ChipPick kind="tag" poolKey={id} attached={d.tags} slots={8} onattach={(t) => runUndo("Tag added.", (eid) => api.attachTag(eid, t))} ondetach={(t) => runUndo("Tag removed.", (eid) => api.detachTag(eid, t))} oncreate={(n) => tagEnter(n)} {onchange}>
          {#snippet tail()}<Suggest kind="tag" placeholder="Add tag…" label="Add tag" find={findTags} onpick={pickTag} onenter={tagEnter} />{/snippet}
        </ChipPick>
      </div>

      <span class="d-label" data-help="persons">People</span>
      <div data-help="persons">
        <ChipPick kind="person" poolKey={id} attached={d.persons} slots={6} onattach={(p) => runUndo("Person added.", (eid) => api.attachPerson(eid, p))} ondetach={(p) => runUndo("Person removed.", (eid) => api.detachPerson(eid, p))} oncreate={(n) => personEnter(n)} {onchange}>
          {#snippet tail()}<Suggest kind="person" placeholder="Add person…" label="Add person" find={findPersons} onpick={pickPerson} onenter={personEnter} />{/snippet}
        </ChipPick>
      </div>

      <div class="d-sep" role="separator"></div>
      <span class="d-label" data-help="reminders">Due: {dueDate || "off"}</span>
      <div class="chips" data-help="reminders">
        {#each dueChoices as c (c.label)}
          <button type="button" class="chip" class:on={!!c.date && dueDate === c.date} aria-pressed={!!c.date && dueDate === c.date} onclick={() => setDue(dueDate === c.date ? "" : c.date)}>{c.label}</button>
        {/each}
        <input class="d-date" type="date" value={dueDate} onchange={(e) => setDue(e.currentTarget.value)} aria-label="Due date" />
        <button type="button" class="chip" disabled={!dueDate} onclick={() => setDue("")}>Clear</button>
      </div>
      <span class="d-label" data-help="handoff">Handed to</span>
      <div class="chips" data-help="handoff">
        <input class="d-tag" placeholder="Name" bind:value={handedTo} aria-label="Handed to" />
        <input class="d-date" type="date" bind:value={followUp} aria-label="Follow-up date" />
        <button type="button" class="chip" onclick={() => quickFollowUp("tomorrow")}>Tomorrow</button>
        <button type="button" class="chip" onclick={() => quickFollowUp("next_monday")}>Next Monday</button>
        <button type="button" class="chip action" onclick={handOff} disabled={!handedTo.trim()}>
          {d.status === "waiting" ? "Update" : "Hand off"}
        </button>
        {#if d.handed_to}<button type="button" class="chip" onclick={() => runUndo("Taken back.", (eid) => api.takeBack(eid))}>Take back</button>{/if}
      </div>

      <span class="d-label" data-help="repeat">
        Repeat: {d.schedule ? `${repeatLabel(d.schedule.rule)}${d.schedule.paused ? " (paused)" : `, next ${d.schedule.next_date}`}` : "off"}
      </span>
      <div class="chips" data-help="repeat">
        <select class="d-date" aria-label="Repeat" value={repeatSpec(d.schedule?.rule)} onchange={(e) => setRepeat(e.currentTarget.value)}>
          <option value="">Does not repeat</option>
          <option value="day">Every day</option>
          <option value="weekdays">Every weekday</option>
          {#each WEEKDAY_SPECS as w (w)}<option value={w}>Every {w.charAt(0).toUpperCase() + w.slice(1)}</option>{/each}
          <option value="month">Every month, on today's day</option>
        </select>
        {#if d.schedule}
          <button type="button" class="chip" onclick={() => {
            const sch = d!.schedule!;
            runUndo(sch.paused ? "Repeat resumed." : "Repeat paused.", () => api.setSchedulePaused(sch.id, !sch.paused));
          }}>
            {d.schedule.paused ? "Resume" : "Pause"}
          </button>
        {/if}
      </div>

      <div class="d-sep" role="separator"></div>
      <div class="chips d-actions" data-help="reminders">
        <button type="button" class="chip action" disabled={d.private} title={d.private ? "Private entries are not sent to the calendar." : undefined} data-help="calendar" onclick={openCalendarForm}>Add to calendar</button>
        {#if !onPhone}<button type="button" class="chip action" data-help="phone" title="The task goes to the phone with the next Send to phone" onclick={putOnPhone}>Put on phone</button>{/if}
        {#if onPhone}<button type="button" class="chip action" data-help="phone" title="The task stays here and on the phone, but they stop updating each other" onclick={removeFromPhone}>Remove from phone</button>{/if}
        {#if !deleted}<button type="button" class="chip danger d-delete" onclick={remove}>Delete</button>{/if}
      </div>
      {#if calNote}<p class="d-note" role="status" transition:fold>{calNote}</p>{/if}
      {#if showCal}
        <div class="chips" transition:fold>
          <input class="d-date" type="date" bind:value={calDate} aria-label="Date" />
          <input class="d-date" type="time" bind:value={calTime} aria-label="Start time" />
          <select class="d-date" bind:value={calMinutes} aria-label="Length">
            {#each [15, 30, 45, 60, 90, 120] as m (m)}<option value={m}>{m} min</option>{/each}
          </select>
          <button type="button" class="chip on" onclick={addToCalendar} disabled={!calDate || !calTime}>Open in calendar</button>
          <button type="button" class="chip" onclick={() => (showCal = false)}>Cancel</button>
        </div>
      {/if}
    </fieldset>

    <button type="button" class="chip more" aria-expanded={showMore} onclick={() => (showMore = !showMore)}>{showMore ? "Less" : "More"}<span class="dd" class:up={showMore} aria-hidden="true">▾</span></button>
    {#if showMore}
    <div transition:fold>
    <fieldset class="d-body" disabled={deleted}>
      <dl class="d-dates">
        <dt>Created</dt><dd>{dateTime(d.created_at)}</dd>
        <dt>Modified</dt><dd>{dateTime(d.modified_at)}</dd>
        <dt>Closed</dt><dd>{dateTime(d.closed_at)}</dd>
      </dl>

    </fieldset>
    <span class="d-label">History</span>
    <ul class="d-hist">
      {#each [...hist].reverse() as h, i (i)}
        <li>
          <span class="when">{dateTime(h.at)}</span>
          <span>{FIELD_NAMES[h.field] ?? h.field}: {#if h.old !== null}{shown(h.field, h.old)} → {/if}{shown(h.field, h.new)}</span>
        </li>
      {:else}
        <li class="when">No changes yet.</li>
      {/each}
    </ul>
    </div>
    {/if}
  </div>
  {/key}
  {/if}
</aside>
