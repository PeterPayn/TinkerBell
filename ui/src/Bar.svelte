<script lang="ts">
  import { onMount, tick } from "svelte";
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

  // `#word` tokens in the line. They stay in the line and only become tags of
  // this one entry when Enter is pressed. The sticky chips are never touched.
  let pending = $state<{ name: string; tag: Tag | null }[]>([]);
  let resolveRun = 0;
  let hotkey = $state("Win+Y");
  let pendingIds = $derived(new Set(pending.flatMap((p) => (p.tag ? [p.tag.id] : []))));
  let loose = $derived(pending.filter((p) => !p.tag || !chips.some((c) => c.id === p.tag!.id)));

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
  // Names of the `#word` tokens in a line. Without `last`, a token still being
  // typed (no space after it yet) is left out.
  function tokenNames(text: string, last: boolean): string[] {
    const names: string[] = [];
    for (const m of text.matchAll(/(?<=^|\s)#([^\s#]+)/g)) {
      if (!last && m.index + m[0].length === text.length) continue;
      if (!names.some((n) => n.toLowerCase() === m[1].toLowerCase())) names.push(m[1]);
    }
    return names;
  }
  const stripTokens = (text: string) => text.replace(/(?<=^|\s)#[^\s#]+\s?/g, "").trim();

  function clearPending() {
    resolveRun++; // a lookup still running must not bring the chips back
    pending = [];
  }

  async function resolvePending() {
    const mine = ++resolveRun;
    const out: { name: string; tag: Tag | null }[] = [];
    for (const name of editing ? [] : tokenNames(line, false)) {
      const found = await api.findTags(name, 50);
      out.push({ name, tag: found.find((t) => t.name.toLowerCase() === name.toLowerCase()) ?? null });
    }
    if (mine === resolveRun) pending = out;
  }

  async function oninput() {
    resolvePending();
    const m = /(^|\s)#([^\s#]*)$/.exec(editing ? "" : line);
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
    line = line.replace(/(?<=^|\s)#[^\s#]*$/, `#${t.name} `);
    closeHint();
    resolvePending();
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
    hotkey = s.hotkey;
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

  function flash(message: string) {
    const before = info;
    info = message;
    clearTimeout(infoTimer);
    infoTimer = setTimeout(() => (info = before), 4000);
  }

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
    const raw = line;
    const names = editing ? [] : tokenNames(raw, true);
    const text = (editing ? raw : stripTokens(raw)).trim();
    closeHint();
    if (!text) {
      // Tags apply to the entry being saved, so a line of only tags saves nothing.
      if (names.length > 0) flash("Tags go with an entry: add some text first");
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
      } else {
        const ids = picked.map((t) => t.id);
        for (const name of names) {
          const tag = await api.findOrCreateTag(name);
          if (!ids.includes(tag.id)) ids.push(tag.id);
        }
        await api.createEntry(text, ids, priv, inbox);
      }
      show(text);
    } catch (e) {
      if (line === "") {
        // Nothing is lost when a save fails: the text and the edit link come back.
        line = raw;
        ({ recent, at, draft } = walkState);
        resolvePending();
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
    // Tab completes the name in the line. Enter completes it only when the typed
    // part is not already a whole tag name; otherwise Enter saves the entry.
    const partial = listOpen && hint !== "" && suggestions[sel].name.toLowerCase() !== hint!.toLowerCase();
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

  // Responsive layout (N3): the fewest rows that fit, decided by width.
  // 1 row from 1400 px, 2 rows from 760 px, else 3. Give-way order when tight:
  // the hint hides, then tag chips fold into "+N", then the next layout.
  const ROW_FLOOR: Record<number, number> = { 1: 56, 2: 96, 3: 140 };
  const MAX_H = 220;
  let width = $state(window.innerWidth);
  let rows = $derived(width >= 1400 ? 1 : width >= 760 ? 2 : 3);
  let card = $derived(asking || walking);
  let grid: HTMLDivElement;
  let chipsEl: HTMLDivElement | undefined = $state();
  let hintOn = $state(true);
  let shown = $state(Infinity); // sticky chips shown before "+N"
  let expanded = $state(false); // "+N" pressed: chips wrap and the window grows
  let ready = false;

  function needed(): number {
    if (card) return MAX_H;
    return Math.min(MAX_H, Math.max(ROW_FLOOR[rows], grid ? grid.offsetHeight : 0));
  }
  // `snap`: set the height to what the layout needs. Otherwise only grow when
  // the window is too short, so a taller window the user dragged stays as it is.
  function fit(snap: boolean) {
    const need = needed();
    if (snap ? Math.abs(window.innerHeight - need) > 1 : window.innerHeight < need) {
      api.setSparkHeight(need).catch(() => {});
    }
  }
  async function fold() {
    hintOn = rows === 2;
    shown = Infinity;
    if (rows === 3 || expanded) return;
    await tick();
    if (hintOn && chipsEl && chipsEl.scrollWidth > chipsEl.clientWidth) {
      hintOn = false;
      await tick();
    }
    let n = chips.length;
    while (chipsEl && chipsEl.scrollWidth > chipsEl.clientWidth && n > 0) {
      n--;
      shown = n;
      await tick();
    }
  }
  $effect(() => {
    void [width, rows, chips.length, loose.length, expanded];
    fold().then(() => tick()).then(() => fit(false));
  });
  $effect(() => {
    void [rows, card, expanded];
    tick().then(() => {
      fit(ready);
      ready = true;
    });
  });
</script>

<!-- Whenever Spark gets focus (hotkey or click), the cursor goes into the line. -->
<svelte:window onfocus={() => { refreshChips(); refreshDue(); input?.focus(); }} onresize={() => { width = window.innerWidth; fit(false); }} />

<div class="spark-root r{rows}" class:card>
<div class="grid" bind:this={grid}>
<div class="grip" data-tauri-drag-region></div>
<!-- Mouse down on a window button must not take focus from the line. The eye button (N5) gets its spot here. -->
<div class="winbtns" role="group" aria-label="Window">
  <button type="button" class="wbtn" title="Open TinkerBell" aria-label="Open TinkerBell" onmousedown={(e) => e.preventDefault()} onclick={() => api.openMain()}>
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 2H2.5A.5.5 0 0 0 2 2.5v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5V7"/><path d="M7 2h3v3M10 2 5.5 6.5"/></svg>
  </button>
  <button type="button" class="wbtn" title="Minimize" aria-label="Minimize Spark" onmousedown={(e) => e.preventDefault()} onclick={() => api.minimizeSpark()}>
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M2.5 6h7"/></svg>
  </button>
  <button type="button" class="wbtn close" title={`Close Spark (${hotkey} brings it back)`} aria-label="Close Spark" onmousedown={(e) => e.preventDefault()} onclick={() => api.closeSpark()}>
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M3 3l6 6M9 3 3 9"/></svg>
  </button>
</div>
{#if card}
  <div class="card-area">
    {#if asking}
      <BriefPrompt onclose={closeCard} />
    {:else}
      <DueCard onclose={closeCard} onchange={refreshDue} />
    {/if}
  </div>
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
  <div class="tags">
    {#if hint !== null}
      <div class="chips suggest" role="listbox">
        {#each suggestions as t, i (t.id)}
          <button type="button" class="chip" class:on={i === sel} onmousedown={(e) => e.preventDefault()} onclick={() => pick(t)}>#{t.name}</button>
        {:else}
          <span class="info">{hint === "" ? "No tags yet" : `New tag "${hint}": press Enter`}</span>
        {/each}
      </div>
    {:else}
      <!-- Mouse down on a chip must not take focus from the line. -->
      <div class="chips" class:wrap={expanded} role="group" aria-label="Tags" bind:this={chipsEl}>
        {#each chips.slice(0, shown) as t (t.id)}
          <button type="button" class="chip" class:on={isPicked(t)} class:once={pendingIds.has(t.id)} onmousedown={(e) => e.preventDefault()} onclick={() => toggle(t)}>{t.name}</button>
        {/each}
        {#if shown < chips.length}
          <button type="button" class="chip more" title="Show all tags" onmousedown={(e) => e.preventDefault()} onclick={() => { expanded = true; input?.focus(); }}>+{chips.length - shown}</button>
        {/if}
        {#each loose as p (p.name.toLowerCase())}
          <span class="chip once" class:fresh={!p.tag} title="Only for the entry you are typing">#{p.name}{p.tag ? "" : " · new"}</span>
        {/each}
        {#if expanded}
          <button type="button" class="chip more" title="Fold the tags again" onmousedown={(e) => e.preventDefault()} onclick={() => { expanded = false; input?.focus(); }}>Fewer</button>
        {/if}
      </div>
    {/if}
    <div class="flags">
      {#if dueCount > 0}
        <button type="button" class="chip due" title="Walk through what is due" onmousedown={(e) => e.preventDefault()} onclick={() => { walking = !walking; asking = false; if (!walking) input?.focus(); }}>Due {dueCount}</button>
      {/if}
      <button type="button" class="chip flag" class:on={inbox} title="Keep in the Inbox" onmousedown={(e) => e.preventDefault()} onclick={() => { inbox = !inbox; input?.focus(); }}>Inbox</button>
      <button type="button" class="chip flag" class:on={priv} title="Private" onmousedown={(e) => e.preventDefault()} onclick={() => { priv = !priv; input?.focus(); }}>Private</button>
    </div>
  </div>
  <p id="info" class="hint">{info || (hintOn && rows === 2 ? "Enter save · ↑↓ recent" : "")}</p>
{/if}
</div>
</div>
