<script lang="ts">
  import { api, type TagNode } from "./lib/api";
  import { droppable, reorderable } from "./lib/dnd";

  let {
    tags,
    filters,
    ontoggle,
    onchange,
    onundo,
    ondropto,
  }: {
    tags: TagNode[];
    filters: number[];
    ontoggle: (id: number) => void;
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
    ondropto?: (ids: number[], tagId: number) => void;
  } = $props();

  let closed = $state<Set<number>>(new Set());
  let editId = $state<number | null>(null);
  let error = $state("");
  let newTop = $state("");
  let newChild = $state("");

  const kids = $derived.by(() => {
    const m = new Map<number | null, TagNode[]>();
    for (const t of tags) {
      const list = m.get(t.parent_id) ?? [];
      list.push(t);
      m.set(t.parent_id, list);
    }
    return m;
  });
  const editing = $derived(tags.find((t) => t.id === editId) ?? null);

  /** The tag and everything below it: none of these may become its parent. */
  function below(id: number): Set<number> {
    const out = new Set<number>([id]);
    for (const t of kids.get(id) ?? []) for (const x of below(t.id)) out.add(x);
    return out;
  }
  const parentChoices = $derived.by(() => {
    if (!editing) return [];
    const banned = below(editing.id);
    return tags.filter((t) => !banned.has(t.id));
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
  const reorder = (dragId: number, targetId: number, after: boolean) => run(() => api.reorderTag(dragId, targetId, after));

  const create = (name: string, parent: number | null) =>
    run(async () => {
      if (name.trim()) await api.createTag(name, parent);
    });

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
  <li>
    <div class="f-row" class:on={filters.includes(t.id)} style="padding-left: {depth * 14}px" use:droppable={{ ondrop: ondropto ? (ids) => ondropto(ids, t.id) : undefined }}
      use:reorderable={{ kind: "tag", id: t.id, accept: sibling(t), onreorder: reorder }}>
      {#if sub.length}
        <button type="button" class="f-open" aria-label={closed.has(t.id) ? "Expand" : "Collapse"} onclick={() => toggleOpen(t.id)}>{closed.has(t.id) ? "▸" : "▾"}</button>
      {:else}
        <span class="f-open"></span>
      {/if}
      <button type="button" class="f-name" onclick={() => ontoggle(t.id)}>
        <span class="f-dot" style:background={t.color_effective ?? "transparent"}></span>
        <span class="f-text">{t.pinned ? "★ " : ""}{t.name}</span>
        <span class="count">{t.count || ""}</span>
      </button>
      <button type="button" class="f-edit" aria-label="Edit tag {t.name}" onclick={() => (editId = editId === t.id ? null : t.id)}>✎</button>
    </div>
    {#if sub.length && !closed.has(t.id)}
      <ul class="f-tree">
        {#each sub as c (c.id)}{@render node(c, depth + 1)}{/each}
      </ul>
    {/if}
  </li>
{/snippet}

<div class="folders">
  <ul class="f-tree">
    {#each kids.get(null) ?? [] as t (t.id)}{@render node(t, 0)}{/each}
  </ul>
  <input class="d-input f-new" bind:value={newTop} placeholder="New tag  (Enter)" aria-label="New top-level tag"
    onkeydown={(e) => {
      if (e.key === "Enter") {
        create(newTop, null);
        newTop = "";
      }
    }} />

  {#if editing}
    {#key editing.id}
      <div class="f-editor">
        <label class="d-label" for="tag-name">Name</label>
        <input id="tag-name" class="d-input" value={editing.name}
          onchange={(e) => run(() => api.renameTag(editing.id, e.currentTarget.value))} />

        <label class="d-label" for="tag-parent">Inside</label>
        <select id="tag-parent" class="d-input" value={editing.parent_id ?? ""}
          onchange={(e) => run(() => api.moveTag(editing.id, e.currentTarget.value === "" ? null : Number(e.currentTarget.value)))}>
          <option value="">Top level</option>
          {#each parentChoices as p (p.id)}<option value={p.id}>{p.name}</option>{/each}
        </select>

        <div class="f-line">
          <label class="d-check"><input type="checkbox" checked={editing.pinned}
            onchange={(e) => run(() => api.setTagPinned(editing.id, e.currentTarget.checked))} /> Pinned</label>
          <input type="color" aria-label="Color" value={editing.color_effective ?? "#888888"}
            onchange={(e) => run(() => api.setTagColor(editing.id, e.currentTarget.value))} />
          {#if editing.parent_id !== null}
            <button type="button" class="chip" disabled={editing.color === null} onclick={() => run(() => api.setTagColor(editing.id, null))}>Inherit</button>
          {/if}
        </div>

        <input class="d-input" bind:value={newChild} placeholder="New child tag  (Enter)" aria-label="New child tag"
          onkeydown={(e) => {
            if (e.key === "Enter") {
              create(newChild, editing.id);
              newChild = "";
            }
          }} />
        <div class="f-line">
          <button type="button" class="chip danger" onclick={() => remove(editing)}>Delete tag</button>
          <button type="button" class="chip" onclick={() => (editId = null)}>Close</button>
        </div>
      </div>
    {/key}
  {/if}
  {#if error}<p class="info">{error}</p>{/if}
</div>
