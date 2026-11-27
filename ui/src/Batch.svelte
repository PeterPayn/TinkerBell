<script lang="ts">
  import ChipPick from "./ChipPick.svelte";
  import Confirm from "./Confirm.svelte";
  import Modal from "./Modal.svelte";
  import { api } from "./lib/api";
  import { errorText } from "./lib/errors";
  import { readPaste, createFromPaste, type ReadPaste } from "./lib/batch";
  import { kept } from "./lib/batchKeep.svelte";
  import { batchPrompt, fixPrompt } from "../../phone/batch.js";
  import { dayKey } from "../../phone/snooze.js";

  // LLM batch (LB2): Copy prompt -> any LLM -> paste the answer -> many entries at once.
  // The prompt carries no app data (no tags, people, entries or dates): nothing leaves the app.
  // The chips apply to every entry; the paste's own #tags, +people and system words come on top.
  type Item = { id: number; name: string; color: string | null; hidden?: boolean; folder_id: number | null };
  let { onchange, onundo, say }: {
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
    say: (message: string) => void;
  } = $props();

  let wish = $state("");
  let paste = $state("");
  let read = $state<ReadPaste | null>(null);
  let tags = $state<Item[]>([]);
  let persons = $state<Item[]>([]);
  let priv = $state(false);
  let important = $state(false);
  let inbox = $state(true);
  let due = $state("");
  let asking = $state(false);
  let busy = $state(false);
  /** The failed lines of the latest paste: they stay after a batch is made and after leaving this screen, until the next paste or Clear. */
  const problems = $derived(kept.problems);
  let showProblems = $state(false);
  let result = $state("");
  /** The chip pool is read once per key: a new key after a batch shows the tags and people it made. */
  let pool = $state(0);

  let readSeq = 0;
  $effect(() => {
    const text = paste;
    const mine = ++readSeq;
    if (!text.trim()) {
      read = null;
      return;
    }
    readPaste(text).then((r) => {
      if (mine !== readSeq) return;
      read = r;
      kept.problems = r.problems;
      result = "";
    }).catch(() => {});
  });

  /** The newest batch still on record: Undo after the toast is gone (LB4). */
  let last = $state<{ at: number; ids: number[] } | null>(null);
  let undoing = $state(false);
  async function loadLast() {
    try { last = await api.lastBatch(); } catch { last = null; }
  }
  $effect(() => { loadLast(); });
  const lastWhen = $derived(last ? new Date(last.at * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
  async function undoLast() {
    if (!last || busy) return;
    undoing = false;
    try {
      const n = await api.undoBatch(last.ids);
      say(`${n} batch ${n === 1 ? "entry" : "entries"} moved to Deleted.`);
      onchange();
    } catch (e) {
      say(errorText(e));
    }
    await loadLast();
    pool++;
  }

  // Quick due dates, the same set as New entry.
  let dueChoices = $state<{ label: string; date: string }[]>([]);
  $effect(() => {
    (async () => {
      const today = dayKey(await api.now());
      const specs: [string, string][] = [["Today", "today"], ["Tomorrow", "tomorrow"], ["Monday", "monday"]];
      dueChoices = await Promise.all(specs.map(async ([label, spec]) => ({ label, date: (await api.parseDue(spec, today)) ?? "" })));
    })().catch(() => {});
  });

  async function copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      say(done);
    } catch (e) {
      say(errorText(e));
    }
  }

  const fresh = $derived(read ? read.items.length - read.seen : 0);
  const status = $derived(
    result ||
    (!read ? (problems.length
      ? `Paste the whole answer. ${problems.length} ${problems.length === 1 ? "line was" : "lines were"} not understood last time.`
      : "Paste the whole answer. Text around the block is ignored.") :
     `${read.items.length} ${read.items.length === 1 ? "entry" : "entries"} found` +
     (read.seen ? `, ${read.seen} already there` : "") +
     (problems.length ? `, ${problems.length} not understood` : "")),
  );

  async function create() {
    if (!read || busy) return;
    asking = false;
    busy = true;
    try {
      const report = await createFromPaste(read.items, {
        tagIds: tags.map((t) => t.id), persons, private: priv, inbox, important, due,
      });
      const ids = report.ids;
      result = `${ids.length} created` + (report.skipped ? `, ${report.skipped} already there` : "") +
        (problems.length ? `, ${problems.length} not understood` : "") + ".";
      paste = "";
      read = null;
      readSeq++;
      pool++;
      onchange();
      if (ids.length) onundo(`${ids.length} batch ${ids.length === 1 ? "entry" : "entries"} created.`, async () => {
        await api.undoBatch(ids);
        onchange();
        loadLast();
      });
      loadLast();
    } catch (e) {
      say(errorText(e));
    } finally {
      busy = false;
    }
  }
</script>

<section class="content batch-screen" data-help="batch" aria-label="LLM batch">
  <h1 class="brief-title">LLM batch</h1>
  <p class="d-note">Many entries at once from any LLM. The prompt holds only the format, nothing from TinkerBell.</p>

  <h2 class="brief-h">1. Copy the prompt</h2>
  <div class="batch-row">
    <input class="batch-wish" bind:value={wish} placeholder="What you want (optional), e.g. only my action items" aria-label="What you want" />
    <button type="button" class="chip accent" onclick={() => copy(batchPrompt(wish), "Prompt copied. Paste it into the LLM, then your material after it.")}>Copy prompt</button>
  </div>

  <h2 class="brief-h">2. Paste the answer</h2>
  <textarea class="batch-paste" bind:value={paste} placeholder="Paste the LLM answer here" aria-label="LLM answer" spellcheck="false"></textarea>
  <div class="batch-status" role="status">
    <span>{status}</span>
    {#if problems.length}
      <button type="button" class="chip warn" onclick={() => (showProblems = true)}>Show what did not work</button>
    {/if}
  </div>

  <h2 class="brief-h">3. Add to every entry</h2>
  <div class="newstrip batch-strip">
    <div class="ns-line">
      <ChipPick kind="tag" poolKey={`batch${pool}`} attached={tags} slots={6}
        onattach={(_, it) => { tags = [...tags.filter((t) => t.id !== it.id), it]; }}
        ondetach={(_, it) => { tags = tags.filter((t) => t.id !== it.id); }} />
    </div>
    <div class="ns-line">
      <ChipPick kind="person" poolKey={`batch${pool}`} attached={persons} slots={3}
        onattach={(_, it) => { persons = [...persons.filter((p) => p.id !== it.id), it]; }}
        ondetach={(_, it) => { persons = persons.filter((p) => p.id !== it.id); }} />
      <span class="ns-sep" aria-hidden="true"></span>
      <div class="chips" role="group" aria-label="Flags">
        <button type="button" class="chip smart" class:on={inbox} aria-pressed={inbox} onclick={() => (inbox = !inbox)}>Inbox</button>
        <button type="button" class="chip smart" class:on={priv} aria-pressed={priv} onclick={() => (priv = !priv)}>Private</button>
        <button type="button" class="chip smart" class:on={important} aria-pressed={important} onclick={() => (important = !important)}>Important</button>
      </div>
      <span class="ns-sep" aria-hidden="true"></span>
      <div class="chips" role="group" aria-label="Due date">
        {#each dueChoices as c (c.label)}
          <button type="button" class="chip" class:on={!!c.date && due === c.date} aria-pressed={!!c.date && due === c.date} onclick={() => (due = due === c.date ? "" : c.date)}>{c.label}</button>
        {/each}
        <input class="d-date" type="date" value={due} onchange={(e) => (due = e.currentTarget.value)} aria-label="Due date" />
      </div>
    </div>
  </div>

  <div class="confirm-btns batch-go">
    <button type="button" class="chip accent" disabled={!read || fresh <= 0 || busy} onclick={() => (asking = true)}>
      Create {fresh > 0 ? fresh : ""} {fresh === 1 ? "entry" : "entries"}
    </button>
    {#if last && last.ids.length}
      <button type="button" class="chip" disabled={busy} onclick={() => (undoing = true)}>
        Undo last batch ({last.ids.length}, {lastWhen})
      </button>
    {/if}
  </div>
</section>

{#if asking && read}
  <Confirm title="Create entries" action="Create"
    text={`Create ${fresh} ${fresh === 1 ? "entry" : "entries"}?` + (read.seen ? ` ${read.seen} already there are skipped.` : "") + (problems.length ? ` ${problems.length} ${problems.length === 1 ? "line was" : "lines were"} not understood.` : "")}
    onconfirm={create} oncancel={() => (asking = false)} />
{/if}

{#if undoing && last}
  <Confirm title="Undo last batch" action="Undo"
    text={`Move the ${last.ids.length} ${last.ids.length === 1 ? "entry" : "entries"} of the batch from ${lastWhen} to Deleted? Entries you already deleted stay as they are.`}
    onconfirm={undoLast} oncancel={() => (undoing = false)} />
{/if}

{#if showProblems}
  <Modal label="What did not work" cls="batch-problems" onclose={() => (showProblems = false)}>
    <header class="d-head"><span class="d-title">What did not work</span></header>
    <p class="d-note">Lines with a "not understood" word made their entry without it. Other lines made no entry. Copy the fix prompt into the LLM and paste its answer here again.</p>
    <ol class="batch-problem-list">
      {#each problems as p, i (i)}
        <li><code>{p.raw}</code><span>{p.reason}</span></li>
      {/each}
    </ol>
    <div class="confirm-btns">
      <button type="button" class="chip cancel" onclick={() => (showProblems = false)}>Close</button>
      <button type="button" class="chip" onclick={() => { kept.problems = []; showProblems = false; }}>Clear list</button>
      <button type="button" class="chip accent" onclick={() => copy(fixPrompt(problems), "Fix prompt copied.")}>Copy fix prompt</button>
    </div>
  </Modal>
{/if}
