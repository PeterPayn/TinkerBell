<script lang="ts">
  import { errorText } from "./lib/errors";
  import { api, type SavedView, type ViewSpec } from "./lib/api";
  import { clickOutside, focusSelect } from "./lib/outside";

  // Saved views: a named filter (status, tags, people, folders). A click applies it; the pencil
  // opens an edit row (rename, "Use current filters", delete). Saving asks for a name in the first row.
  let {
    views,
    current,
    onapply,
    onchange,
    onundo,
  }: {
    views: SavedView[];
    /** The filters that are on right now. */
    current: ViewSpec;
    onapply: (spec: ViewSpec) => void;
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
  } = $props();

  let editId = $state<number | null>(null);
  let draft = $state("");
  let saving = $state(false);
  let name = $state("");
  let error = $state("");

  const sameSet = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));
  const same = (a: ViewSpec, b: ViewSpec) =>
    a.list === b.list && sameSet(a.tag_ids, b.tag_ids) && sameSet(a.person_ids, b.person_ids) && sameSet(a.tag_folder_ids, b.tag_folder_ids) && sameSet(a.person_folder_ids, b.person_folder_ids);
  const plain = (spec: ViewSpec): ViewSpec => ({ list: spec.list, tag_ids: spec.tag_ids, person_ids: spec.person_ids, tag_folder_ids: spec.tag_folder_ids, person_folder_ids: spec.person_folder_ids });
  // A view of "All open with nothing filtered" says nothing, so there is nothing to save then.
  const empty = $derived(current.list === "all" && !current.tag_ids.length && !current.person_ids.length && !current.tag_folder_ids.length && !current.person_folder_ids.length);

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

  async function save() {
    const n = name.trim();
    if (!n) {
      saving = false;
      return;
    }
    if (await run(() => api.createView(n, plain(current)))) {
      saving = false;
      name = "";
    }
  }

  function startEdit(v: SavedView) {
    draft = v.name;
    editId = v.id;
  }

  /** Closes the edit row and saves a changed name. Used by Enter, Close and a click outside. */
  function finish(v: SavedView) {
    const n = draft.trim();
    editId = null;
    if (n && n !== v.name) run(() => api.renameView(v.id, n));
  }

  async function remove(v: SavedView) {
    editId = null;
    if (!(await run(() => api.deleteView(v.id)))) return;
    onundo(`View "${v.name}" deleted.`, async () => {
      await api.restoreView(v.id);
      onchange();
    });
  }

  async function useCurrent(v: SavedView) {
    editId = null;
    await run(() => api.updateView(v.id, plain(current)));
  }
</script>

<div class="folders views" data-help="views">
  <ul class="f-tree">
    {#each views as v (v.id)}
      <li class="f-item">
        {#if editId === v.id}
          <div class="f-row f-editing" use:clickOutside={() => finish(v)}>
            <input class="d-input f-rename" bind:value={draft} aria-label="View name" use:focusSelect
              onkeydown={(e) => {
                if (e.key === "Enter") finish(v);
                else if (e.key === "Escape") editId = null;
              }} />
            <button type="button" class="f-icon" aria-label="Use the current filters for {v.name}" title="Use the current filters" disabled={empty} onclick={() => useCurrent(v)}>⟳</button>
            <button type="button" class="f-icon danger" aria-label="Delete view {v.name}" title="Delete" onclick={() => remove(v)}>🗑</button>
            <button type="button" class="f-icon" aria-label="Close" title="Close" onclick={() => finish(v)}>✕</button>
          </div>
        {:else}
          <div class="f-row" class:on={same(v, current)}>
            <button type="button" class="f-name" title={v.name} onclick={() => onapply(plain(v))}>
              <span class="f-text">{v.name}</span>
            </button>
            <button type="button" class="f-edit" aria-label="Edit view {v.name}" onclick={() => startEdit(v)}>✎</button>
          </div>
        {/if}
      </li>
    {/each}
    <li class="f-item">
      {#if saving}
        <div class="f-row f-editing" use:clickOutside={() => (saving = false)}>
          <input class="d-input f-rename" bind:value={name} placeholder="View name" aria-label="View name" use:focusSelect
            onkeydown={(e) => {
              if (e.key === "Enter") save();
              else if (e.key === "Escape") saving = false;
            }} />
          <button type="button" class="f-icon" aria-label="Close" title="Close" onclick={() => (saving = false)}>✕</button>
        </div>
      {:else}
        <div class="f-row">
          <button type="button" class="f-name" disabled={empty} title={empty ? "Pick a status, tag or person first" : "Save the current filters as a view"} onclick={() => ((name = ""), (saving = true))}>
            <span class="f-text">+ Save current filters</span>
          </button>
        </div>
      {/if}
    </li>
  </ul>
  {#if error}<p class="info">{error}</p>{/if}
</div>
