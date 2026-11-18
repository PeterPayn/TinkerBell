<script lang="ts">
  // The all-tags list of Spark's tag row: smart tags first, then every topic
  // tag A-Z, with a filter on top. A name that does not exist can be created.
  import { onMount, type Snippet } from "svelte";
  import { api, type Tag } from "./lib/api";

  let {
    activeIds,
    onpick,
    onclose,
    children,
  }: { activeIds: number[]; onpick: (t: Tag) => void; onclose: () => void; children: Snippet } = $props();

  let all = $state<Tag[]>([]);
  let filter = $state("");
  let error = $state("");
  let box: HTMLInputElement;

  api.listTags().then((t) => (all = t)).catch((e) => (error = e instanceof Error ? e.message : String(e)));
  onMount(() => box?.focus());

  let name = $derived(filter.trim());
  let shown = $derived(all.filter((t) => t.name.toLowerCase().includes(name.toLowerCase())));
  let exact = $derived(all.some((t) => t.name.toLowerCase() === name.toLowerCase()));
  let canCreate = $derived(name !== "" && !exact);

  async function create() {
    try {
      onpick(await api.findOrCreateTag(name));
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  function onkeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onclose();
    } else if (event.key === "Enter") {
      event.preventDefault();
      // The tag you typed in full, else the only match, else a new tag.
      const hit = shown.find((t) => t.name.toLowerCase() === name.toLowerCase()) ?? (shown.length === 1 ? shown[0] : null);
      if (hit) onpick(hit);
      else if (canCreate) create();
    }
  }
</script>

<div class="picker" role="region" aria-label="All tags">
  <div class="picker-head">
    <input bind:this={box} bind:value={filter} {onkeydown} type="text" autocomplete="off" spellcheck="false" placeholder="Filter tags, Enter picks" aria-label="Filter tags" />
    <button type="button" class="chip" onclick={onclose}>Close</button>
  </div>
  <div class="picker-group">{@render children()}</div>
  <div class="picker-list">
    {#each shown as t (t.id)}
      <button type="button" class="chip" class:on={activeIds.includes(t.id)} onclick={() => onpick(t)}>{t.name}</button>
    {/each}
    {#if canCreate}
      <button type="button" class="chip fresh" onclick={create}>Create "{name}"</button>
    {/if}
    {#if error}<span class="info">{error}</span>{/if}
  </div>
</div>
