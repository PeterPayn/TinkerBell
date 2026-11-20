<script lang="ts">
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { api, type PersonCount } from "./lib/api";
  import { droppable, reorderable } from "./lib/dnd";
  import { clickOutside, focusSelect } from "./lib/outside";
  import { createHider } from "./lib/hide.svelte";
  import EyeButton from "./EyeButton.svelte";

  let {
    persons,
    filters,
    ontoggle,
    onchange,
    onundo,
    ondropto,
    showHidden = false,
  }: {
    persons: PersonCount[];
    filters: number[];
    ontoggle: (id: number, additive: boolean) => void;
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
    ondropto?: (ids: number[], personId: number) => void;
    /** Hidden persons are listed (muted, with the struck eye) while this is on. */
    showHidden?: boolean;
  } = $props();

  const hider = createHider((id, hidden) => api.setPersonHidden(id, hidden), () => onchange());
  const shown = $derived(showHidden ? persons : persons.filter((p) => !p.hidden));

  let editId = $state<number | null>(null);
  let draft = $state("");
  let error = $state("");

  async function run(job: () => Promise<unknown>): Promise<boolean> {
    let ok = true;
    try {
      await job();
      error = "";
    } catch (e) {
      error = String(e);
      ok = false;
    }
    onchange();
    return ok;
  }

  const reorder = (dragId: number, targetId: number, after: boolean) => run(() => api.reorderPerson(dragId, targetId, after));

  function startEdit(p: PersonCount) {
    draft = p.name;
    editId = p.id;
  }

  /** Close the edit row and save a changed name. Used by Enter, Close and a click outside. */
  function finish(p: PersonCount) {
    const name = draft.trim();
    editId = null;
    if (name && name !== p.name) run(() => api.renamePerson(p.id, name));
  }

  async function remove(p: PersonCount) {
    editId = null;
    if (!(await run(() => api.deletePerson(p.id)))) return;
    onundo(`Person "${p.name}" deleted.`, async () => {
      await api.restorePerson(p.id);
      onchange();
    });
  }
</script>

{#if shown.length > 0}
  <div class="folders persons" data-help="persons">
    <ul class="f-tree">
      {#each shown as p (p.id)}
        <li class="f-item" class:fading={hider.isFading(p.id)} class:is-hidden={p.hidden}>
<div class="f-collapse">
          {#if editId === p.id}
            <div class="f-row f-editing" use:clickOutside={() => finish(p)}>
              <input class="d-input f-rename" bind:value={draft} aria-label="Person name" use:focusSelect
                onkeydown={(e) => {
                  if (e.key === "Enter") finish(p);
                  else if (e.key === "Escape") editId = null;
                }} />
              <button type="button" class="f-icon danger" aria-label="Delete person {p.name}" title="Delete" onclick={() => remove(p)}>🗑</button>
              <button type="button" class="f-icon" aria-label="Close" title="Close" onclick={() => finish(p)}>✕</button>
            </div>
          {:else}
            <div class="f-row" class:on={filters.includes(p.id)} use:droppable={{ ondrop: ondropto ? (ids) => ondropto(ids, p.id) : undefined }}
              use:reorderable={{ kind: "person", id: p.id, onreorder: reorder }}>
              <EyeButton off={p.hidden || hider.isPending(p.id)} label={p.hidden ? `Show person ${p.name}` : hider.isPending(p.id) ? `Keep person ${p.name}` : `Hide person ${p.name}`} onclick={() => hider.press(p.id, p.hidden)} />
              <button type="button" class="f-name" onclick={(e) => ontoggle(p.id, e.ctrlKey || e.metaKey)}>
                <span class="f-dot" style:background={p.color ?? "transparent"}></span>
                <span class="f-text">{p.name}</span>
                {#key p.count}<span class="count" in:fade={{ duration: ms() }}>{p.count || ""}</span>{/key}
              </button>
              <button type="button" class="f-edit" aria-label="Edit person {p.name}" onclick={() => startEdit(p)}>✎</button>
            </div>
          {/if}
        </div>
</li>
      {/each}
    </ul>
    {#if error}<p class="info">{error}</p>{/if}
  </div>
{/if}
