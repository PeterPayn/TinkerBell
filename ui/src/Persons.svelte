<script lang="ts">
  import { errorText } from "./lib/errors";
  import { fade, slide } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { api, type FolderNode, type PersonCount } from "./lib/api";
  import FolderRow from "./FolderRow.svelte";
  import { droppable, reorderable } from "./lib/dnd";
  import { clickOutside, focusSelect } from "./lib/outside";
  import { createHider } from "./lib/hide.svelte";
  import EyeButton from "./EyeButton.svelte";

  let {
    persons,
    folders,
    folderFilters,
    onfolder,
    filters,
    ontoggle,
    onchange,
    onundo,
    ondropto,
    showHidden = false,
  }: {
    persons: PersonCount[];
    folders: FolderNode[];
    /** Folders that filter right now (any person inside matches). */
    folderFilters: number[];
    onfolder: (id: number, additive: boolean) => void;
    filters: number[];
    ontoggle: (id: number, additive: boolean) => void;
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
    ondropto?: (ids: number[], personId: number) => void;
    /** Hidden people are listed (muted, with the struck eye) while this is on. */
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
      error = errorText(e);
      ok = false;
    }
    onchange();
    return ok;
  }

  const byId = $derived(new Map(persons.map((p) => [p.id, p])));
  // A person dropped between rows takes the folder of the row it lands next to (none at the top level).
  const reorder = (dragId: number, targetId: number, after: boolean) =>
    run(async () => {
      const to = byId.get(targetId)?.folder_id ?? null;
      if ((byId.get(dragId)?.folder_id ?? null) !== to) await api.setPersonFolder(dragId, to);
      await api.reorderPerson(dragId, targetId, after);
    });
  const fileInto = (folderId: number) => (dragId: number) => {
    if (byId.get(dragId)?.folder_id !== folderId) run(() => api.setPersonFolder(dragId, folderId));
  };
  const folderHider = createHider((id, hidden) => api.setFolderHidden(id, hidden), () => onchange());
  // Hidden folders (and with them their people) drop out unless the eye lists them again.
  const shownFolders = $derived(showHidden ? folders : folders.filter((f) => !f.hidden));
  const folderIds = $derived(new Set(folders.map((f) => f.id)));
  const loose = $derived(shown.filter((p) => p.folder_id === null || !folderIds.has(p.folder_id)));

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

{#snippet row(p: PersonCount)}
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
              <button type="button" class="f-name" title={p.name} onclick={(e) => ontoggle(p.id, e.ctrlKey || e.metaKey)}>
                <span class="f-dot" style:background={p.color ?? "transparent"}></span>
                <span class="f-text">{p.name}</span>
                {#key p.count}<span class="count" in:fade={{ duration: ms() }}>{p.count || ""}</span>{/key}
              </button>
              <button type="button" class="f-edit" aria-label="Edit person {p.name}" onclick={() => startEdit(p)}>✎</button>
            </div>
          {/if}
        </div>
</li>
{/snippet}

{#if shown.length > 0 || folders.length > 0}
  <div class="folders persons" data-help="persons">
    {#each shownFolders as f (f.id)}
      <div class="f-item f-group" class:fading={folderHider.isFading(f.id)} class:is-hidden={f.hidden}>
        <div class="f-collapse">
          <FolderRow folder={f} kind="person" on={folderFilters.includes(f.id)} ontoggle={(add) => onfolder(f.id, add)} members={persons.filter((p) => p.folder_id === f.id).map((p) => p.id)} {onchange} {onundo} onfile={fileInto(f.id)} onhide={() => folderHider.press(f.id, f.hidden)} hidePending={folderHider.isPending(f.id)} />
          {#if !f.collapsed}
            <ul class="f-tree f-members" transition:slide={{ duration: ms() }}>
              {#each shown.filter((p) => p.folder_id === f.id) as p (p.id)}{@render row(p)}{/each}
            </ul>
          {/if}
        </div>
      </div>
    {/each}
    <ul class="f-tree">
      {#each loose as p (p.id)}{@render row(p)}{/each}
    </ul>
    {#if error}<p class="info">{error}</p>{/if}
  </div>
{/if}
