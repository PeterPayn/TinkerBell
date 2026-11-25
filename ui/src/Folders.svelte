<script lang="ts">
  import { errorText } from "./lib/errors";
  import { fade, slide } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { api, type FolderNode, type TagNode } from "./lib/api";
  import FolderRow from "./FolderRow.svelte";
  import { droppable, reorderable } from "./lib/dnd";
  import { clickOutside, focusSelect } from "./lib/outside";
  import { reservedNote } from "./lib/entryline";
  import { createHider } from "./lib/hide.svelte";
  import EyeButton from "./EyeButton.svelte";

  let {
    tags,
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
    tags: TagNode[];
    folders: FolderNode[];
    /** Folders that filter right now (any tag inside matches). */
    folderFilters: number[];
    onfolder: (id: number, additive: boolean) => void;
    filters: number[];
    ontoggle: (id: number, additive: boolean) => void;
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
    ondropto?: (ids: number[], tagId: number) => void;
    /** Hidden tags are listed (muted, with the struck eye) while this is on. */
    showHidden?: boolean;
  } = $props();

  let editId = $state<number | null>(null);
  let draft = $state("");
  let error = $state("");

  const hider = createHider((id, hidden) => api.setTagHidden(id, hidden), () => onchange());
  const folderHider = createHider((id, hidden) => api.setFolderHidden(id, hidden), () => onchange());

  // Tags are a flat list (no tag inside a tag). Hidden ones drop out unless the eye lists them.
  const shown = $derived(showHidden ? tags : tags.filter((t) => !t.hidden));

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

  const byId = $derived(new Map(tags.map((t) => [t.id, t])));
  // A tag dropped between rows takes the folder of the row it lands next to (none at the top level).
  const reorder = (dragId: number, targetId: number, after: boolean) =>
    run(async () => {
      const to = byId.get(targetId)?.folder_id ?? null;
      if ((byId.get(dragId)?.folder_id ?? null) !== to) await api.setTagFolder(dragId, to);
      await api.reorderTag(dragId, targetId, after);
    });
  const fileInto = (folderId: number) => (dragId: number) => {
    if (byId.get(dragId)?.folder_id !== folderId) run(() => api.setTagFolder(dragId, folderId));
  };
  const roots = $derived(shown);
  // Hidden folders (and with them their tags) drop out unless the eye lists them again.
  const shownFolders = $derived(showHidden ? folders : folders.filter((f) => !f.hidden));
  const folderIds = $derived(new Set(folders.map((f) => f.id)));
  const loose = $derived(roots.filter((t) => t.folder_id === null || !folderIds.has(t.folder_id)));

  function startEdit(t: TagNode) {
    draft = t.name;
    editId = t.id;
  }

  /** Close the edit row and save a changed name. Used by Enter, Close and a click outside.
   *  A system word is refused (#44): Enter keeps the row open with its line, Close and a click outside drop the change. */
  function finish(t: TagNode, enter = false) {
    const name = draft.trim();
    if (reservedNote(name)) {
      if (!enter) editId = null;
      return;
    }
    editId = null;
    if (name && name !== t.name) run(() => api.renameTag(t.id, name));
  }

  async function remove(t: TagNode) {
    editId = null;
    if (!(await run(() => api.deleteTag(t.id)))) return;
    onundo(`Tag "${t.name}" deleted.`, async () => {
      await api.restoreTag(t.id);
      onchange();
    });
  }
</script>

{#snippet node(t: TagNode)}
  <li class="f-item" class:fading={hider.isFading(t.id)} class:is-hidden={t.hidden}>
<div class="f-collapse">
    {#if editId === t.id}
      <div class="f-row f-editing" use:clickOutside={() => finish(t)}>
        <input class="d-input f-rename" bind:value={draft} aria-label="Tag name" use:focusSelect
          onkeydown={(e) => {
            if (e.key === "Enter") finish(t, true);
            else if (e.key === "Escape") editId = null;
          }} />
        {#if reservedNote(draft)}<p class="f-note-pop" role="alert" transition:fade={{ duration: ms() }}>{reservedNote(draft)}</p>{/if}
        <input type="color" class="f-color" aria-label="Color" value={t.color ?? "#888888"}
          onchange={(e) => run(() => api.setTagColor(t.id, e.currentTarget.value))} />
        <button type="button" class="f-icon" class:on={t.pinned} aria-pressed={t.pinned} aria-label="Pin tag" title="Pin"
          onclick={() => run(() => api.setTagPinned(t.id, !t.pinned))}>★</button>
        <button type="button" class="f-icon danger" aria-label="Delete tag {t.name}" title="Delete" onclick={() => remove(t)}>🗑</button>
        <button type="button" class="f-icon" aria-label="Close" title="Close" onclick={() => finish(t)}>✕</button>
      </div>
    {:else}
      <div class="f-row" class:on={filters.includes(t.id)} use:droppable={{ ondrop: ondropto ? (ids) => ondropto(ids, t.id) : undefined }}
        use:reorderable={{ kind: "tag", id: t.id, onreorder: reorder }}>
        <EyeButton off={t.hidden || hider.isPending(t.id)} label={t.hidden ? `Show tag ${t.name}` : hider.isPending(t.id) ? `Keep tag ${t.name}` : `Hide tag ${t.name}`} onclick={() => hider.press(t.id, t.hidden)} />
        <button type="button" class="f-name" title={t.name} onclick={(e) => ontoggle(t.id, e.ctrlKey || e.metaKey)}>
          <span class="f-dot" style:background={t.color ?? "transparent"}></span>
          <span class="f-text">{t.pinned ? "★ " : ""}{t.name}</span>
          {#key t.count}<span class="count" in:fade={{ duration: ms() }}>{t.count || ""}</span>{/key}
        </button>
        <button type="button" class="f-edit" aria-label="Edit tag {t.name}" onclick={() => startEdit(t)}>✎</button>
      </div>
    {/if}
  </div>
</li>
{/snippet}

<div class="folders" data-help="tags">
  {#each shownFolders as f (f.id)}
    {@const inside = roots.filter((t) => t.folder_id === f.id)}
    <div class="f-item f-group" class:fading={folderHider.isFading(f.id)} class:is-hidden={f.hidden}>
      <div class="f-collapse">
        <FolderRow folder={f} kind="tag" on={folderFilters.includes(f.id)} ontoggle={(add) => onfolder(f.id, add)} members={tags.filter((t) => t.folder_id === f.id).map((t) => t.id)} {onchange} {onundo} onfile={fileInto(f.id)} onhide={() => folderHider.press(f.id, f.hidden)} hidePending={folderHider.isPending(f.id)} />
        {#if !f.collapsed}
          <ul class="f-tree f-members" transition:slide={{ duration: ms() }}>
            {#each inside as t (t.id)}{@render node(t)}{/each}
          </ul>
        {/if}
      </div>
    </div>
  {/each}
  <ul class="f-tree">
    {#each loose as t (t.id)}{@render node(t)}{/each}
  </ul>
  {#if error}<p class="info">{error}</p>{/if}
</div>
