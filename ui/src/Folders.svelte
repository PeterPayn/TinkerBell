<script lang="ts">
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { slide } from "svelte/transition";
  import { api, type FolderNode, type TagNode } from "./lib/api";
  import FolderRow from "./FolderRow.svelte";
  import { droppable, reorderable } from "./lib/dnd";
  import { clickOutside, focusSelect } from "./lib/outside";
  import { createHider } from "./lib/hide.svelte";
  import EyeButton from "./EyeButton.svelte";

  let {
    tags,
    folders,
    filters,
    ontoggle,
    onchange,
    onundo,
    ondropto,
    showHidden = false,
  }: {
    tags: TagNode[];
    folders: FolderNode[];
    filters: number[];
    ontoggle: (id: number, additive: boolean) => void;
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
    ondropto?: (ids: number[], tagId: number) => void;
    /** Hidden tags are listed (muted, with the struck eye) while this is on. */
    showHidden?: boolean;
  } = $props();

  let closed = $state<Set<number>>(new Set());
  let editId = $state<number | null>(null);
  let draft = $state("");
  let error = $state("");

  const hider = createHider((id, hidden) => api.setTagHidden(id, hidden), () => onchange());

  // Hidden tags drop out of the list; a tag whose parent dropped out moves up to the top.
  const shown = $derived(showHidden ? tags : tags.filter((t) => !t.hidden));
  const kids = $derived.by(() => {
    const m = new Map<number | null, TagNode[]>();
    const ids = new Set(shown.map((t) => t.id));
    for (const t of shown) {
      const key = t.parent_id !== null && ids.has(t.parent_id) ? t.parent_id : null;
      const list = m.get(key) ?? [];
      list.push(t);
      m.set(key, list);
    }
    return m;
  });

  function toggleOpen(id: number) {
    const next = new Set(closed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    closed = next;
  }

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

  const byId = $derived(new Map(tags.map((t) => [t.id, t])));
  // Tags change places only among their siblings (same parent).
  const sibling = (of: TagNode) => (dragId: number) => byId.get(dragId)?.parent_id === of.parent_id;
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
  const roots = $derived(kids.get(null) ?? []);
  const folderIds = $derived(new Set(folders.map((f) => f.id)));
  const loose = $derived(roots.filter((t) => t.folder_id === null || !folderIds.has(t.folder_id)));

  function startEdit(t: TagNode) {
    draft = t.name;
    editId = t.id;
  }

  /** Close the edit row and save a changed name. Used by Enter, Close and a click outside. */
  function finish(t: TagNode) {
    const name = draft.trim();
    editId = null;
    if (name && name !== t.name) run(() => api.renameTag(t.id, name));
  }

  async function remove(t: TagNode) {
    const children = (kids.get(t.id) ?? []).map((c) => c.id);
    editId = null;
    if (!(await run(() => api.deleteTag(t.id)))) return;
    onundo(`Tag "${t.name}" deleted.`, async () => {
      await api.restoreTag(t.id);
      for (const c of children) await api.moveTag(c, t.id);
      onchange();
    });
  }
</script>

{#snippet node(t: TagNode, depth: number)}
  {@const sub = kids.get(t.id) ?? []}
  <li class="f-item" class:fading={hider.isFading(t.id)} class:is-hidden={t.hidden}>
<div class="f-collapse">
    {#if editId === t.id}
      <div class="f-row f-editing" style="padding-left: {depth * 14}px" use:clickOutside={() => finish(t)}>
        <input class="d-input f-rename" bind:value={draft} aria-label="Tag name" use:focusSelect
          onkeydown={(e) => {
            if (e.key === "Enter") finish(t);
            else if (e.key === "Escape") editId = null;
          }} />
        <input type="color" class="f-color" aria-label="Color" value={t.color_effective ?? "#888888"}
          onchange={(e) => run(() => api.setTagColor(t.id, e.currentTarget.value))} />
        <button type="button" class="f-icon" class:on={t.pinned} aria-pressed={t.pinned} aria-label="Pin tag" title="Pin"
          onclick={() => run(() => api.setTagPinned(t.id, !t.pinned))}>★</button>
        <button type="button" class="f-icon danger" aria-label="Delete tag {t.name}" title="Delete" onclick={() => remove(t)}>🗑</button>
        <button type="button" class="f-icon" aria-label="Close" title="Close" onclick={() => finish(t)}>✕</button>
      </div>
    {:else}
      <div class="f-row" class:on={filters.includes(t.id)} style="padding-left: {depth * 14}px" use:droppable={{ ondrop: ondropto ? (ids) => ondropto(ids, t.id) : undefined }}
        use:reorderable={{ kind: "tag", id: t.id, accept: sibling(t), onreorder: reorder }}>
        {#if sub.length}
          <button type="button" class="f-open" aria-label={closed.has(t.id) ? "Expand" : "Collapse"} onclick={() => toggleOpen(t.id)}>{closed.has(t.id) ? "▸" : "▾"}</button>
        {:else}
          <span class="f-open"></span>
        {/if}
        <EyeButton off={t.hidden || hider.isPending(t.id)} label={t.hidden ? `Show tag ${t.name}` : hider.isPending(t.id) ? `Keep tag ${t.name}` : `Hide tag ${t.name}`} onclick={() => hider.press(t.id, t.hidden)} />
        <button type="button" class="f-name" onclick={(e) => ontoggle(t.id, e.ctrlKey || e.metaKey)}>
          <span class="f-dot" style:background={t.color_effective ?? "transparent"}></span>
          <span class="f-text">{t.pinned ? "★ " : ""}{t.name}</span>
          {#key t.count}<span class="count" in:fade={{ duration: ms() }}>{t.count || ""}</span>{/key}
        </button>
        <button type="button" class="f-edit" aria-label="Edit tag {t.name}" onclick={() => startEdit(t)}>✎</button>
      </div>
    {/if}
    {#if sub.length && !closed.has(t.id)}
      <ul class="f-tree">
        {#each sub as c (c.id)}{@render node(c, depth + 1)}{/each}
      </ul>
    {/if}
  </div>
</li>
{/snippet}

<div class="folders" data-help="tags">
  {#each folders as f (f.id)}
    {@const inside = roots.filter((t) => t.folder_id === f.id)}
    <div class="f-group">
      <FolderRow folder={f} kind="tag" members={tags.filter((t) => t.folder_id === f.id).map((t) => t.id)} {onchange} {onundo} onfile={fileInto(f.id)} />
      {#if !f.collapsed}
        <ul class="f-tree f-members" transition:slide={{ duration: ms() }}>
          {#each inside as t (t.id)}{@render node(t, 0)}{/each}
        </ul>
      {/if}
    </div>
  {/each}
  <ul class="f-tree">
    {#each loose as t (t.id)}{@render node(t, 0)}{/each}
  </ul>
  {#if error}<p class="info">{error}</p>{/if}
</div>
