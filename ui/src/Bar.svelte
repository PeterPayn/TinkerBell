<script lang="ts">
  import { onMount } from "svelte";
  import { api, type Entry, type Tag } from "./lib/api";
  import { listenForDrops } from "./lib/drop";
  import BriefPrompt from "./BriefPrompt.svelte";
  import DueCard from "./DueCard.svelte";
  import { dayKey, hourOf } from "./lib/snooze";

  let line = $state("");
  let info = $state("");
  let input: HTMLInputElement;

  // Sticky state for the next entry: chosen tags and the private toggle stay on
  // after Enter, and so does the inbox toggle. Only a click clears them.
  let chips = $state<Tag[]>([]);
  let picked = $state<Tag[]>([]); // chosen tags, in the order they were chosen
  let priv = $state(false);
  let inbox = $state(false);
  let extras = $derived(picked.filter((t) => !chips.some((c) => c.id === t.id)));

  // `#` type-ahead. `hint` is the text after the `#` being typed, or null.
  let hint = $state<string | null>(null);
  let suggestions = $state<Tag[]>([]);
  let sel = $state(0);
  let lookup = 0;

  // Due counter and the cards that replace the line: the due walk-through and
  // the morning brief prompt. Rechecked every minute and whenever Spark gets focus.
  let dueCount = $state(0);
  let walking = $state(false);
  let asking = $state(false);

  async function refreshDue() {
    try {
      dueCount = await api.reviewCount();
      const now = await api.now();
      if (!asking && (await api.briefDue(dayKey(now), hourOf(now)))) {
        asking = true;
        walking = false;
      }
    } catch {
      // The counter is a convenience: a failed refresh shows the old number.
    }
  }
  refreshDue();
  setInterval(refreshDue, 60_000);

  function closeCard() {
    walking = false;
    asking = false;
    refreshDue();
    input?.focus();
  }

  function refreshChips() {
    api.chipTags().then((c) => (chips = c)).catch(() => {});
  }
  refreshChips();

  const isPicked = (t: Tag) => picked.some((p) => p.id === t.id);
  function toggle(t: Tag) {
    picked = isPicked(t) ? picked.filter((p) => p.id !== t.id) : [...picked, t];
    input?.focus();
  }
  function add(t: Tag) {
    if (!isPicked(t)) picked = [...picked, t];
  }

  // A `#word` is a tag when it ends with a space or Enter. It leaves the text and
  // becomes a chosen tag, which then stays on for the next lines.
  const TOKEN = /(^|\s)#([^\s#]+)/;
  async function takeTokens(text: string, all: boolean): Promise<string> {
    for (;;) {
      const m = TOKEN.exec(text);
      if (!m || (!all && !/\s/.test(text.slice(m.index + m[0].length, m.index + m[0].length + 1)))) return text;
      add(await api.findOrCreateTag(m[2]));
      text = text.slice(0, m.index) + (m[1] ? " " : "") + text.slice(m.index + m[0].length).replace(/^\s/, "");
      text = text.replace(/^\s+/, "");
    }
  }

  async function oninput() {
    if (editing) return;
    const before = line;
    const next = await takeTokens(line, false);
    if (line === before && next !== before) line = next;
    const m = /(^|\s)#([^\s#]*)$/.exec(line);
    hint = m ? m[2] : null;
    sel = 0;
    const mine = ++lookup;
    if (hint !== null) {
      const found = await api.findTags(hint);
      if (mine === lookup) {
        suggestions = found;
        // A name typed in full picks that tag, not a longer one that starts with it.
        sel = Math.max(0, found.findIndex((t) => t.name.toLowerCase() === hint!.toLowerCase()));
      }
    } else {
      suggestions = [];
    }
  }

  function closeHint() {
    hint = null;
    suggestions = [];
  }

  function pick(t: Tag) {
    line = line.replace(/(^|\s)#[^\s#]*$/, "$1").replace(/^\s+/, "");
    add(t);
    closeHint();
    input?.focus();
  }

  // Up-arrow walk through the newest entries. `at` -1 means not walking.
  let recent: Entry[] = [];
  let at = $state(-1);
  let draft = "";
  let walk: Promise<void> = Promise.resolve();
  let editing = $derived(at >= 0);

  // The saved-text ghost that fades out above the line. `saves` restarts it.
  let ghost = $state("");
  let saves = $state(0);
  let ghostTimer: ReturnType<typeof setTimeout>;

  api.status().then((s) => {
    const parts = [`Hotkey ${s.hotkey}: ${s.hotkey_ok ? "ok" : "NOT registered"}`];
    parts.push(`hidden from capture: ${s.hide_from_capture ? "on" : "off"}`);
    if (s.note) parts.push(s.note);
    info = parts.join(" · ");
  });

  // Files dropped on Spark go to the Inbox; the result shows on the info line.
  let infoTimer: ReturnType<typeof setTimeout>;
  onMount(() =>
    listenForDrops((message) => {
      const before = info;
      info = message;
      clearTimeout(infoTimer);
      infoTimer = setTimeout(() => (info = before), 6000);
      input?.focus();
    }),
  );

  function show(text: string) {
    ghost = text;
    saves += 1;
    clearTimeout(ghostTimer);
    ghostTimer = setTimeout(() => (ghost = ""), 450);
  }

  function stopWalking() {
    at = -1;
    recent = [];
    draft = "";
  }

  async function save() {
    const text = (editing ? line : await takeTokens(line, true)).trim();
    closeHint();
    if (!text) {
      line = ""; // a line of only tags just chooses them for the next thoughts
      return;
    }
    const id = editing ? recent[at].id : null;
    const walkState = { recent, at, draft };
    // The line clears at once, so the next thought can be typed right away.
    line = "";
    if (id !== null) stopWalking();
    try {
      if (id !== null) await api.updateEntryText(id, text);
      else await api.createEntry(text, picked.map((t) => t.id), priv, inbox);
      show(text);
    } catch (e) {
      if (line === "") {
        // Nothing is lost when a save fails: the text and the edit link come back.
        line = text;
        ({ recent, at, draft } = walkState);
      }
      info = e instanceof Error ? e.message : String(e);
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
  }

  function newer() {
    if (!editing) return;
    if (at > 0) {
      at -= 1;
      line = recent[at].text;
    } else {
      line = draft;
      stopWalking();
    }
  }

  function onkeydown(event: KeyboardEvent) {
    const listOpen = hint !== null && suggestions.length > 0;
    if (listOpen && (event.key === "Tab" || (event.key === "Enter" && hint !== ""))) {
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
        stopWalking();
      } else {
        api.releaseFocus();
      }
    }
  }
</script>

<!-- Whenever Spark gets focus (hotkey or click), the cursor goes into the line. -->
<svelte:window onfocus={() => { refreshChips(); refreshDue(); input?.focus(); }} />

<div class="spark-root">
<div class="grip" data-tauri-drag-region></div>
<div class="fields">
  <!-- Mouse down on a chip must not take focus from the line. -->
  <div class="chips" role="group" aria-label="Tags">
    {#each [...chips, ...extras] as t (t.id)}
      <button type="button" class="chip" class:on={isPicked(t)} onmousedown={(e) => e.preventDefault()} onclick={() => toggle(t)}>{t.name}</button>
    {/each}
    <span class="spacer"></span>
    {#if dueCount > 0}
      <button type="button" class="chip due" title="Walk through what is due" onmousedown={(e) => e.preventDefault()} onclick={() => { walking = !walking; asking = false; if (!walking) input?.focus(); }}>Due {dueCount}</button>
    {/if}
    <button type="button" class="chip flag" title="Open the main window" onmousedown={(e) => e.preventDefault()} onclick={() => api.openMain()}>Main</button>
    <button type="button" class="chip flag" class:on={inbox} title="Keep in the Inbox" onmousedown={(e) => e.preventDefault()} onclick={() => { inbox = !inbox; input?.focus(); }}>Inbox</button>
    <button type="button" class="chip flag" class:on={priv} title="Private" onmousedown={(e) => e.preventDefault()} onclick={() => { priv = !priv; input?.focus(); }}>Private</button>
  </div>
  {#if asking}
    <BriefPrompt onclose={closeCard} />
  {:else if walking}
    <DueCard onclose={closeCard} onchange={refreshDue} />
  {:else}
  <div class="line-wrap">
    <!-- svelte-ignore a11y_autofocus -->
    <input
      id="line"
      class:editing
      class:saving={ghost !== ""}
      type="text"
      autocomplete="off"
      spellcheck="false"
      placeholder="Type a thought, press Enter"
      autofocus
      bind:this={input}
      bind:value={line}
      {oninput}
      {onkeydown}
    />
    {#key saves}
      {#if ghost}<span class="ghost">{ghost}</span>{/if}
    {/key}
  </div>
  {#if hint !== null}
    <div class="suggest" role="listbox">
      {#each suggestions as t, i (t.id)}
        <button type="button" class="chip" class:on={i === sel} onmousedown={(e) => e.preventDefault()} onclick={() => pick(t)}>#{t.name}</button>
      {:else}
        <span class="info">{hint === "" ? "No tags yet" : `New tag "${hint}": press Space or Enter`}</span>
      {/each}
    </div>
  {:else}
    <p id="info" class="info">{info}</p>
  {/if}
  {/if}
</div>
</div>
