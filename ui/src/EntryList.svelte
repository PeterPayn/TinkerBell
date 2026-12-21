<script lang="ts">
  // The two phone tags are system records, not tags the user sees; the phone mark shows the state instead.
  const SYSTEM_TAGS = new Set(["tophone", "fromphone"]);
  let sortLeave: ReturnType<typeof setTimeout>;
  import { fade, slide } from "svelte/transition";
  import { ms, rowOut, glide } from "./lib/motion";
  import { fitChips } from "./lib/fitchips";
  import { rowLayout } from "./lib/rowlayout";
  import { hoverSweep } from "./lib/hoversweep";
  import { reveals } from "./lib/reveal.svelte";
  import FolderIcon from "./FolderIcon.svelte";
  import NewEntry from "./NewEntry.svelte";
  import PileUps from "./PileUps.svelte";
  import type { ListState } from "./lib/listState.svelte";
  import type { Row } from "./lib/api.gen";

  // An empty result with filters on: the active chips blink red, so a forgotten filter gets noticed.
  let filtersEl: HTMLElement | undefined = $state();
  let lastBlink = 0;
  $effect(() => {
    const tick = vm.blinkTick;
    if (tick === lastBlink) return;
    lastBlink = tick;
    const dur = ms();
    if (!filtersEl || dur === 0) return;
    const css = getComputedStyle(filtersEl);
    const red = css.getPropertyValue("--danger").trim() || "#d9534f";
    const ink = css.getPropertyValue("--on-accent").trim() || "#1a1a1a";
    for (const chip of filtersEl.querySelectorAll<HTMLElement>(".chip.on")) {
      chip.animate(
        [{}, { backgroundColor: red, borderColor: red, color: ink, offset: 0.25 }, {}, { backgroundColor: red, borderColor: red, color: ink, offset: 0.75 }, {}],
        { duration: dur * 4, easing: "ease-in-out" },
      );
    }
  });
  let { vm }: { vm: ListState } = $props();
  let alert = $derived(vm.alert);
  let sortOpen = $derived(vm.sortOpen);
  let sortPicked = $derived(vm.sortPicked);
  let sortLabel = $derived(vm.sortLabel);
  let sort = $derived(vm.sort);
  let list = $derived(vm.list);
  let checked = $derived(vm.checked);
  let rows = $derived(vm.rows);
  let allChecked = $derived(vm.allChecked);
  let someChecked = $derived(vm.someChecked);
  // The gutter beside a row counts as the row: hovering it summons the buttons (CSS), and a click there acts at once,
  // even while the button is still gliding in. Returns true when the click was a gutter click.
  function gutterAct(e: MouseEvent, r: Row): boolean {
    const li = e.currentTarget as HTMLElement;
    const b = li.getBoundingClientRect();
    if (e.clientX >= b.left && e.clientX <= b.right) return false;
    if ([...li.classList].some((c) => c.startsWith("fx-")) || li.classList.contains("leaving")) return true;
    const onLeft = e.clientX < b.left;
    const done = onLeft !== document.documentElement.hasAttribute("data-swap");
    if (!done && list === "deleted") return true;
    void rowAct(r, done ? leftFx : "delete");
    return true;
  }
  let filters = $derived(vm.filters);
  let tags = $derived(vm.tags);
  let tagFolderFilters = $derived(vm.tagFolderFilters);
  let tagFolders = $derived(vm.tagFolders);
  let personFilters = $derived(vm.personFilters);
  let persons = $derived(vm.persons);
  let personFolderFilters = $derived(vm.personFolderFilters);
  let personFolders = $derived(vm.personFolders);
  let adding = $derived(vm.adding);
  let error = $derived(vm.error);
  let rowGroups = $derived(vm.rowGroups);
  let selected = $derived(vm.selected);
  let leavingId = $derived(vm.leavingId);
  let marked = $derived(vm.marked);
  let leftLabel = $derived(vm.leftLabel);
  let leftFx = $derived(vm.leftFx);
  let colorOf = $derived(vm.colorOf);
  let personColor = $derived(vm.personColor);
  // The controller is created once by Main and remains stable across screens.
  let { startNew, pickSort, dropRestore, ticked, dropStatus, dropDelete, checkAll, listLabel, toggleFilter, toggleFolderFilter, togglePersonFilter, refresh, newSaved, load, emptyLine, dragStart, rowClick, rowAct, dueOf, fadeMs, sorts } = $derived(vm);
</script>

  <section class="content list-view">
    {#if alert}
      <div class="alert" role="alert" transition:fade={{ duration: ms() }}>
        <span>{alert}</span><button type="button" aria-label="Dismiss warning" onclick={() => (vm.alert = "")}>✕</button>
      </div>
    {/if}
    <header class="tools" data-help="sort">
      <input bind:this={vm.search} bind:value={vm.query} data-help="keys-main" class="search" type="search" placeholder="Search  ( / )" aria-label="Search" />
      <button type="button" class="chip accent" data-help="move" title="Add an entry here" onclick={startNew}>+ New entry</button>
      <button type="button" class="chip" data-help="batch" title="Many entries at once from an LLM answer" onclick={() => vm.view("batch")}>LLM batch</button>
      {#if vm.phoneIds.size > 0 || vm.onPhone}
        <button type="button" class="chip" class:on={vm.onPhone} aria-pressed={vm.onPhone} data-help="phone" title="Only the tasks that are linked to your phone" onclick={() => (vm.onPhone = !vm.onPhone)}>On phone</button>
      {/if}
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="sort-menu" class:open={sortOpen} class:picked={sortPicked} data-help="sort"
        onmouseenter={() => clearTimeout(sortLeave)}
        onmouseleave={() => { clearTimeout(sortLeave); sortLeave = setTimeout(() => { vm.sortOpen = false; vm.sortPicked = false; }, 400); }}
        onfocusout={(e) => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) vm.sortOpen = false; }}
        onkeydown={(e) => { if (e.key === "Escape" && sortOpen) { e.stopPropagation(); vm.sortOpen = false; (e.currentTarget as HTMLElement).querySelector<HTMLElement>(".sort-btn")?.focus(); } }}>
        <button type="button" class="chip sort-btn" aria-haspopup="menu" aria-expanded={sortOpen} title="Sort the list"
          onclick={(e) => {
            // Hovering already shows the menu, so a click keeps it open; a click never closes it (the old toggle shut it at once).
            vm.sortOpen = true;
            vm.sortPicked = false;
          }}>
          <span class="sort-label">Sort by</span>{sortLabel}<span class="dd" aria-hidden="true">▾</span>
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
    <div class="filter-row">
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
    <div class="filters" role="group" aria-label="Filters" data-help="tags" bind:this={filtersEl}>
      <input type="checkbox" class="row-check" data-help="move" aria-label="Select all" disabled={rows.length === 0} checked={allChecked} indeterminate={someChecked} onclick={checkAll} />
      {#if list !== "all"}
        <button type="button" class="chip tagchip on" transition:fade={{ duration: ms() }} title="Status filter: click to show All" onclick={() => (vm.list = "all")}>{listLabel(list)} ✕</button>
      {/if}
      {#each filters as id (id)}
        {@const t = tags.find((x) => x.id === id)}
        {#if t}
          <button type="button" class="chip tagchip on" transition:fade={{ duration: ms() }} style:--tag-color={t.color ?? undefined} onclick={() => toggleFilter(id)}>{t.name} ✕</button>
        {/if}
      {/each}
      {#each tagFolderFilters as id (id)}
        {@const f = tagFolders.find((x) => x.id === id)}
        {#if f}<button type="button" class="chip tagchip on" transition:fade={{ duration: ms() }} title="Any tag in this folder" onclick={() => toggleFolderFilter("tag", id)}><FolderIcon size={12} /> {f.name} ✕</button>{/if}
      {/each}
      {#each personFilters as id (id)}
        {@const p = persons.find((x) => x.id === id)}
        {#if p}
          <button type="button" class="chip on personchip" transition:fade={{ duration: ms() }} style:--tag-color={persons.find((x) => x.id === id)?.color ?? undefined} onclick={() => togglePersonFilter(id)}>{p.name} ✕</button>
        {/if}
      {/each}
      {#each personFolderFilters as id (id)}
        {@const f = personFolders.find((x) => x.id === id)}
        {#if f}<button type="button" class="chip on personchip" transition:fade={{ duration: ms() }} title="Any person in this folder" onclick={() => toggleFolderFilter("person", id)}><FolderIcon size={12} /> {f.name} ✕</button>{/if}
      {/each}
      {#if vm.onPhone}
        <button type="button" class="chip tagchip on" transition:fade={{ duration: ms() }} title="Only tasks on the phone: click to show all" onclick={() => (vm.onPhone = false)}>On phone ✕</button>
      {/if}
      {#if vm.query.trim()}
        <button type="button" class="chip tagchip on termchip" transition:fade={{ duration: ms() }} title="Search term: click to remove it from the search line" onclick={() => (vm.query = "")}>“{vm.query.trim()}” ✕</button>
      {/if}
      {#if vm.onPhone || list !== "all" || filters.length || personFilters.length || tagFolderFilters.length || personFolderFilters.length || vm.query.trim()}
        <button type="button" class="chip" transition:fade={{ duration: ms() }} onclick={() => ((vm.list = "all"), (vm.onPhone = false), (vm.filters = []), (vm.personFilters = []), (vm.tagFolderFilters = []), (vm.personFolderFilters = []), (vm.query = ""))}>Clear</button>
      {/if}
    </div>
    </div>

    {#if list === "inbox"}<div transition:slide={{ duration: ms() }}><PileUps onchange={refresh} /></div>{/if}

    {#if adding}
      <div class="newrow" transition:slide={{ duration: fadeMs() }}>
        <NewEntry bind:this={vm.newEntry} tagFilters={filters} {personFilters} {tags} {persons} onsaved={newSaved} onerror={vm.say}
          onclose={() => {
            vm.adding = false;
            vm.captureTop = [];
            void load();
          }} />
      </div>
    {/if}

    {#if error}
      <p class="info" transition:fade={{ duration: ms() }}>{error}</p>
    {:else if rows.length === 0}
      <p class="empty" in:fade={{ duration: fadeMs() }}>
        <svg class="empty-art" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M7.5 12.5l3 3 6-7" /></svg>
        <span class="empty-line">{emptyLine()}</span>
      </p>
    {:else}
      <div class="rows" class:any-ticked={checked.size > 0} data-help="move" use:rowLayout use:hoverSweep out:rowOut={{ duration: fadeMs() }}>
        {#each rowGroups as g (g.key)}
        <div class="list-group" animate:glide={{ duration: ms() }} transition:slide={{ duration: ms() }}>
        {#if g.title}<h3 class="brief-h">{g.title}</h3>{/if}
        <ul class="row-group">
        {#each g.rows as r (r.id)}
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions (the inner button is the keyboard route) -->
          <li class="row" data-id={r.id} animate:glide={{ duration: ms() }} in:fade={{ duration: fadeMs() }} out:rowOut={{ duration: fadeMs() }} class:acts={selected === r.id || checked.has(r.id)} class:sel={selected === r.id} class:leaving={leavingId === r.id} class:checked={checked.has(r.id)} class:pinned={marked.includes(r.id)} draggable={list !== "deleted"} ondragstart={(e) => dragStart(e, r)}
            onclick={(e) => { if (!gutterAct(e, r)) rowClick(e, r, rows.indexOf(r)); }}>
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
            <span class="lead">
              {#if marked.includes(r.id)}
                <span class="pin" title="Pinned: opened from outside this list" transition:slide={{ axis: "x", duration: ms() }}>
                  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 2h4l-.5 4 2.5 2.5H4L6.5 6zM8 8.5V14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" /></svg>
                </span>
              {/if}
              <span class="dot {r.status}" title={r.status === "open" ? undefined : r.status}></span>
            </span>
            <span class="imp-mark" class:on={r.important} aria-label={r.important ? "Important" : undefined}>{r.important ? "!" : ""}</span>
            <span class="text" class:blur={r.private && !reveals.get(r.id)}>{r.private ? (reveals.get(r.id)?.text ?? r.text) : r.text}<span class="attachment-count" class:empty={!r.attachment_count} aria-label={`${r.attachment_count} attachments`}>{r.attachment_count ? `📎 ${r.attachment_count}` : ""}</span></span>

            <span class="meta" use:fitChips={r.tags.filter((n) => !SYSTEM_TAGS.has(n.toLowerCase())).join("|") + "#" + r.persons.join("|") + "#" + (r.handed_to ?? "")}>
              {#if vm.phoneIds.has(r.id)}{@const ps = vm.phoneStates.get(r.id) ?? "both"}<span class="lock phone-mark" class:pending={ps === "pending"} data-help="phone" title={ps === "to_phone" ? "On the phone: changes go there, the phone keeps its own" : ps === "pending" ? "On the phone: a change here is waiting for the next Send to phone" : "On the phone: in sync, both ways"}><svg viewBox="0 0 22 16" width="18" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="13.5" y="1.5" width="6" height="13" rx="1.5" />{#if ps === "to_phone"}<path d="M1.5 8h9M8 5l3 3-3 3" />{:else}<path d="M2 6.5a4 4 0 0 1 7-1.5M10 2v3H7M9 9.5a4 4 0 0 1-7 1.5M1 14v-3h3" />{/if}</svg></span>{/if}
              {#if r.private}<span class="lock" data-help="private" title="Private"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d={reveals.get(r.id) ? "M5.5 7V5a2.5 2.5 0 0 1 4.9-.7" : "M5.5 7V5a2.5 2.5 0 0 1 5 0v2"} /></svg></span>{/if}
              {#each r.tags.filter((n) => !SYSTEM_TAGS.has(n.toLowerCase())) as t (t)}<span class="tag fit" data-help="tags" style:--tag-color={colorOf.get(t) ?? undefined} class:plain={!colorOf.get(t)}>{t}</span>{/each}
              {#each r.persons as p (p)}<span class="tag person fit" data-help="persons" style:--tag-color={personColor.get(p) ?? undefined}>{p}</span>{/each}
              {#if r.handed_to}<span class="tag plain fit" data-help="handoff">→ {r.handed_to}</span>{/if}
              <span class="tag plain more gone" aria-hidden="true" style:max-width="0px"></span>
            </span>
            <span class="due" class:late={dueOf(r).late} data-help="reminders">{dueOf(r).text}</span>
            </button>
          </li>
        {/each}
        </ul>
        </div>
        {/each}
      </div>
    {/if}
  </section>

