<script lang="ts">
  import { onMount } from "svelte";
  import Detail from "./Detail.svelte";
  import Brief from "./Brief.svelte";
  import { reveals } from "./lib/reveal.svelte";
  import Folders from "./Folders.svelte";
  import Persons from "./Persons.svelte";
  import About from "./About.svelte";
  import DatabaseDialog from "./DatabaseDialog.svelte";
  import EndOfDay from "./EndOfDay.svelte";
  import PileUps from "./PileUps.svelte";
  import WindowButtons from "./WindowButtons.svelte";
  import Help from "./Help.svelte";
  import Settings from "./Settings.svelte";
  import { dayKey } from "./lib/snooze";
  import { api, onFolderImport, type ShellStatus, type List, type PersonCount, type Row, type Sort, type TagNode } from "./lib/api";
  import { describe, importFiles, listenForDrops } from "./lib/drop";

  const lists: { id: List; label: string }[] = [
    { id: "inbox", label: "Inbox" },
    { id: "review", label: "Review" },
    { id: "open", label: "Open" },
    { id: "waiting", label: "Waiting" },
    { id: "done", label: "Done" },
    { id: "all", label: "All" },
    { id: "deleted", label: "Deleted" },
  ];
  const sorts: { id: Sort; label: string }[] = [
    { id: "created", label: "Created" },
    { id: "modified", label: "Modified" },
    { id: "status", label: "Status" },
    { id: "tag", label: "Tag" },
  ];

  let list = $state<List>("open");
  let sort = $state<Sort>("created");
  let query = $state("");
  let rows = $state<Row[]>([]);
  let counts = $state<Partial<Record<List, number>>>({});
  let error = $state("");
  let selected = $state<number | null>(null);
  let drawer = $state(false);
  // Picking a list closes the drawer (below 760 px).
  $effect(() => {
    void [list, showBrief, showHelp, showSettings];
    drawer = false;
  });
  let showBrief = $state(false);
  let showAbout = $state(false);
  let showDatabase = $state(false);
  let showEndOfDay = $state(false);
  let showHelp = $state(false);
  let showSettings = $state(false);
  let undo = $state<{ label: string; run: () => Promise<void> } | null>(null);
  let tags = $state<TagNode[]>([]);
  const colorOf = $derived(new Map(tags.map((t) => [t.name, t.color_effective])));
  let filters = $state<number[]>([]);
  // Persons are a flat list with their own filter. It combines with the tag filter (AND).
  let persons = $state<PersonCount[]>([]);
  let personFilters = $state<number[]>([]);
  let undoTimer: ReturnType<typeof setTimeout>;
  let search: HTMLInputElement;
  let picker: HTMLInputElement;
  let notice = $state("");
  let noticeTimer: ReturnType<typeof setTimeout>;
  // Startup messages that stay until the next start: failed settings, read-only database.
  let alert = $state("");
  let autostart = $state(false);

  api.status().then((s: ShellStatus) => {
    autostart = s.autostart;
    alert = s.note ?? "";
  });

  async function toggleAutostart() {
    try {
      autostart = await api.setAutostart(!autostart);
    } catch (e) {
      say(`Autostart failed: ${e}`);
    }
  }

  // Newest request wins, so a slow answer never overwrites a newer one.
  let seq = 0;
  async function load() {
    const mine = ++seq;
    try {
      const found = await api.browse(list, query, sort, filters, personFilters);
      if (mine === seq) {
        rows = found;
        error = "";
      }
    } catch (e) {
      if (mine === seq) error = String(e);
    }
  }

  async function loadCounts() {
    for (const l of lists) {
      counts[l.id] = (await api.browse(l.id, "", "created", filters, personFilters)).length;
    }
  }

  $effect(() => {
    // Re-run when any of the choices change.
    void [list, sort, query, filters, personFilters];
    load();
  });

  $effect(() => {
    // The list counts only follow the tag filter, not each keystroke.
    void [filters, personFilters];
    loadCounts();
  });

  onMount(async () => {
    // Repeating entries that came due while the app was closed.
    try {
      await api.runRecurrences(dayKey(await api.now()));
    } catch {
      // A failed run only means the copies come at the next try.
    }
    await Promise.all([loadCounts(), loadTags(), loadPersons()]);
    // Open on the Inbox when it has something, else on Open.
    if ((counts.inbox ?? 0) > 0) list = "inbox";
    search?.focus();
    // Entries come in from Spark while this window is hidden: refresh on focus.
    window.addEventListener("focus", () => {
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

  function say(message: string) {
    notice = message;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = ""), 7000);
  }

  function imported(message: string) {
    say(message);
    refresh();
  }

  async function pickFiles() {
    const files = [...(picker.files ?? [])];
    picker.value = "";
    if (files.length) imported(await importFiles(files));
  }

  async function exportAll() {
    try {
      say(`Exported to ${await api.exportCsv()}`);
    } catch (e) {
      say(`Export failed: ${e}`);
    }
  }

  // Spark can send this window to an entry ("Do now") or to the brief.
  async function goto() {
    const target = await api.gotoTake();
    if (target === "brief") {
      showBrief = true;
      selected = null;
    } else if (target?.startsWith("entry:")) {
      showBrief = false;
      selected = Number(target.slice(6));
    }
  }

  async function loadTags() {
    tags = await api.tagTree();
    // A filter on a deleted tag drops out.
    const live = new Set(tags.map((t) => t.id));
    if (filters.some((id) => !live.has(id))) filters = filters.filter((id) => live.has(id));
  }

  async function loadPersons() {
    persons = await api.personCounts();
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

  function togglePersonFilter(id: number) {
    personFilters = personFilters.includes(id) ? personFilters.filter((f) => f !== id) : [...personFilters, id];
    selected = null;
  }

  function toggleFilter(id: number) {
    filters = filters.includes(id) ? filters.filter((f) => f !== id) : [...filters, id];
    selected = null;
  }

  function offerUndo(label: string, run: () => Promise<void>) {
    undo = { label, run };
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

  function deleted(id: number) {
    selected = null;
    offerUndo("Entry deleted.", async () => {
      await api.restoreEntry(id);
      selected = id;
    });
    refresh();
  }

  async function undoDelete() {
    if (undo === null) return;
    const job = undo;
    undo = null;
    await job.run();
    refresh();
  }

  const typing = (target: EventTarget | null) =>
    target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;

  function onKey(e: KeyboardEvent) {
    if (showAbout) return;
    if ((e.key === "/" && !typing(e.target)) || (e.key === "f" && e.ctrlKey)) {
      e.preventDefault();
      search?.focus();
    } else if (e.key === "?" && !typing(e.target)) {
      e.preventDefault();
      showHelp = true;
      showBrief = false;
      showSettings = false;
      selected = null;
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !typing(e.target) && !showBrief && !showHelp && !showSettings && rows.length > 0) {
      e.preventDefault();
      const at = rows.findIndex((r) => r.id === selected);
      const next = e.key === "ArrowDown" ? Math.min(at + 1, rows.length - 1) : Math.max(at - 1, 0);
      open(rows[at === -1 ? 0 : next]);
    } else if (e.key === "Delete" && !typing(e.target) && selected !== null && list !== "deleted") {
      e.preventDefault();
      const id = selected;
      api.deleteEntry(id).then(() => deleted(id));
    } else if (e.key === "Escape" && query !== "") {
      query = "";
    } else if (e.key === "Escape" && selected !== null && !(e.target instanceof HTMLTextAreaElement)) {
      selected = null;
    }
  }

  function day(secs: number): string {
    return new Date(secs * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  }
</script>

<svelte:window onkeydown={onKey} onblur={() => reveals.hideAll()} />

<div class="main-root">
<header class="titlebar" data-tauri-drag-region>
  <button type="button" class="chip menu-btn" aria-label="Open lists" onclick={() => (drawer = !drawer)}>☰</button>
  <span class="tb-name" data-tauri-drag-region>TinkerBell</span>
  <WindowButtons kind="main" />
</header>
<div class="main-body" class:has-detail={selected !== null}>
  <nav class="lists" class:open={drawer} aria-label="Lists">
    <h1>TinkerBell</h1>
    <button type="button" class="list" class:on={showBrief} onclick={() => ((showBrief = true), (showHelp = false), (showSettings = false), (selected = null))}>
      <span>Morning brief</span>
    </button>
    <button type="button" class="list" title="Celebrate everything you finished" onclick={() => (showEndOfDay = true)}><span>End of day</span></button>
    {#each lists as l (l.id)}
      <button type="button" class="list" class:on={!showBrief && !showHelp && !showSettings && list === l.id} onclick={() => ((list = l.id), (showBrief = false), (showHelp = false), (showSettings = false), (selected = null))}>
        <span>{l.label}</span><span class="count">{counts[l.id] ?? ""}</span>
      </button>
    {/each}
    <button type="button" class="list" class:on={showHelp} onclick={() => ((showHelp = true), (showBrief = false), (showSettings = false), (selected = null))}><span>Help ( ? )</span></button>
    <button type="button" class="list" class:on={showSettings} onclick={() => ((showSettings = true), (showBrief = false), (showHelp = false), (selected = null))}><span>Settings</span></button>
    <button type="button" class="list" onclick={() => (showDatabase = true)}><span>Database…</span></button>
    <button type="button" class="list" onclick={() => (showAbout = true)}><span>About</span></button>
    <Folders {tags} {filters} ontoggle={toggleFilter} onchange={refresh} onundo={offerUndo} />
    <Persons {persons} filters={personFilters} ontoggle={togglePersonFilter} onchange={refresh} onundo={offerUndo} />
  </nav>

  {#if showBrief}
    <Brief onopen={(id) => (selected = id)} />
  {:else if showHelp}
    <Help />
  {:else if showSettings}
    <Settings ondatabase={() => (showDatabase = true)} />
  {:else}
  <section class="content">
    {#if alert}<p class="alert" role="alert">{alert}</p>{/if}
    <header class="tools">
      <input bind:this={search} bind:value={query} class="search" type="search" placeholder="Search  ( / )" aria-label="Search" />
      <span class="sorts" role="group" aria-label="Sort by">
        {#each sorts as s (s.id)}
          <button type="button" class="chip" class:on={sort === s.id} onclick={() => (sort = s.id)}>{s.label}</button>
        {/each}
      </span>
      <span class="sorts" role="group" aria-label="Import and export">
        <button type="button" class="chip" title="Import a .txt or .csv file (or drop it on the window)" onclick={() => picker.click()}>Import</button>
        <button type="button" class="chip" title="Save all entries as CSV next to the exe" onclick={exportAll}>Export</button>
      </span>
      <button type="button" class="chip" class:on={autostart} title="Start TinkerBell when Windows starts" onclick={toggleAutostart}>Autostart</button>
      <input bind:this={picker} type="file" accept=".txt,.csv,.md" multiple hidden onchange={pickFiles} />
    </header>

    {#if filters.length || personFilters.length}
      <div class="filters" role="group" aria-label="Filters">
        {#each filters as id (id)}
          {@const t = tags.find((x) => x.id === id)}
          {#if t}
            <button type="button" class="chip on" onclick={() => toggleFilter(id)}>
              <span class="f-dot" style:background={t.color_effective ?? "transparent"}></span>{t.name} ✕
            </button>
          {/if}
        {/each}
        {#each personFilters as id (id)}
          {@const p = persons.find((x) => x.id === id)}
          {#if p}
            <button type="button" class="chip on personchip" onclick={() => togglePersonFilter(id)}>+{p.name} ✕</button>
          {/if}
        {/each}
        <button type="button" class="chip" onclick={() => ((filters = []), (personFilters = []))}>Clear</button>
      </div>
    {/if}

    {#if list === "review"}<PileUps onchange={refresh} />{/if}

    {#if error}
      <p class="info">{error}</p>
    {:else if rows.length === 0}
      <p class="empty">{query ? "Nothing found." : "Nothing here."}</p>
    {:else}
      <ul class="rows">
        {#each rows as r (r.id)}
          <li class="row" class:sel={selected === r.id}>
            <button type="button" class="row-hit" onclick={() => open(r)}>
            <span class="dot {r.status}" title={r.status}></span>
            <span class="text" class:blur={r.private && !reveals.get(r.id)}>{r.private ? (reveals.get(r.id)?.text ?? r.text) : r.text}</span>
            <span class="meta">
              {#if r.private}<span class="lock" title="Private">{reveals.get(r.id) ? "🔓" : "🔒"}</span>{/if}
              {#each r.tags as t (t)}<span class="tag" style:--tag-color={colorOf.get(t) ?? undefined} class:plain={!colorOf.get(t)}>{t}</span>{/each}
              {#each r.persons as p (p)}<span class="tag person">+{p}</span>{/each}
              {#if r.handed_to}<span class="tag plain">→ {r.handed_to}</span>{/if}
              <span class="date">{day(r.created_at)}</span>
            </span>
            </button>
          </li>
        {/each}
      </ul>
    {/if}
  </section>
  {/if}

  {#if selected !== null}
    <Detail id={selected} onchange={refresh} ondeleted={deleted} onclose={() => (selected = null)} />
  {/if}
</div>
</div>

{#if showEndOfDay}
  <EndOfDay onclose={() => (showEndOfDay = false)} />
{/if}
{#if showDatabase}
  <DatabaseDialog onclose={() => (showDatabase = false)} />
{/if}
{#if showAbout}
  <About onclose={() => (showAbout = false)} />
{/if}

{#if undo !== null}
  <div class="toast" role="status">
    <span>{undo.label}</span>
    <button type="button" class="chip on" onclick={undoDelete}>Undo</button>
  </div>
{/if}

{#if notice !== ""}
  <div class="toast notice" role="status" style:bottom={undo !== null ? "62px" : undefined}>{notice}</div>
{/if}
