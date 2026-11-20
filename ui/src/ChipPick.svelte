<script lang="ts">
  import type { Snippet } from "svelte";
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { api, type FolderNode } from "./lib/api";
  import { clickOutside, focusSelect } from "./lib/outside";

  // The tag or person row of the detail panel, the way Spark does it: the most common ones as chips,
  // a click switches one on or off, "+N" opens the full list, "Move to folder" files the entry's own
  // tags (or persons) into folders. The pool is read once per entry, so a chip never jumps when it is
  // switched on. Selected chips always show; the rest fill the free slots in the usual order.
  type Item = { id: number; name: string; color: string | null; hidden?: boolean; folder_id: number | null };
  let {
    kind,
    entryId,
    attached,
    slots,
    onattach,
    ondetach,
    onchange,
    tail,
  }: {
    kind: "tag" | "person";
    entryId: number;
    attached: Item[];
    slots: number;
    onattach: (id: number) => Promise<unknown> | void;
    ondetach: (id: number) => Promise<unknown> | void;
    /** Something other than the entry changed (a tag moved to a folder): sidebar refresh. */
    onchange: () => void;
    /** The typed "Add …" field, at the end of the row. */
    tail?: Snippet;
  } = $props();

  const word = $derived(kind === "tag" ? "tags" : "persons");
  let pool = $state<Item[]>([]);
  let all = $state<Item[]>([]);
  let loadedFor = -1;

  async function loadPool() {
    const [top, every] = kind === "tag" ? await Promise.all([api.chipTags(40), api.listTags()]) : await Promise.all([api.chipPersons(40), api.listPersons()]);
    pool = top;
    all = every.filter((x) => !x.hidden);
  }
  $effect(() => {
    const e = entryId;
    if (e !== loadedFor) {
      loadedFor = e;
      loadPool().catch(() => {});
    }
  });

  const on = $derived(new Set(attached.map((a) => a.id)));
  const visible = $derived.by(() => {
    const chosen = new Set(on);
    let free = Math.max(0, slots - on.size);
    for (const it of pool) {
      if (free === 0) break;
      if (!chosen.has(it.id)) {
        chosen.add(it.id);
        free--;
      }
    }
    // Pool order; a tag that is on but not in the pool (new, or hidden) goes last.
    const known = new Set(pool.map((p) => p.id));
    return [...pool.filter((p) => chosen.has(p.id)), ...attached.filter((a) => !known.has(a.id))];
  });
  const hiddenCount = $derived(Math.max(0, all.filter((a) => !visible.some((v) => v.id === a.id)).length));

  const flip = (it: Item) => (on.has(it.id) ? ondetach(it.id) : onattach(it.id));

  // Popovers: the full list and the folder mover. Only one is open; they sit under their button and do not push the row.
  let open = $state<"list" | "folder" | null>(null);
  let filter = $state("");
  let folders = $state<FolderNode[]>([]);
  let newFolder = $state("");
  let error = $state("");
  const shownAll = $derived(filter.trim() ? all.filter((a) => a.name.toLowerCase().includes(filter.trim().toLowerCase())) : all);

  function openList() {
    filter = "";
    open = open === "list" ? null : "list";
  }
  async function openFolder() {
    if (open === "folder") {
      open = null;
      return;
    }
    error = "";
    newFolder = "";
    try {
      folders = await api.folderNodes(kind);
    } catch (e) {
      error = String(e);
    }
    open = "folder";
  }

  async function moveTo(it: Item, value: string) {
    const folder = value === "" ? null : Number(value);
    try {
      await (kind === "tag" ? api.setTagFolder(it.id, folder) : api.setPersonFolder(it.id, folder));
      it.folder_id = folder;
      error = "";
      onchange();
    } catch (e) {
      error = String(e);
    }
  }

  async function makeFolder() {
    const name = newFolder.trim();
    if (!name) return;
    try {
      await api.createFolder(kind, name);
      folders = await api.folderNodes(kind);
      newFolder = "";
      error = "";
      onchange();
    } catch (e) {
      error = String(e);
    }
  }
</script>

<div class="pickrow" use:clickOutside={() => (open = null)}>
  <div class="chips">
    {#each visible as it (it.id)}
      <button type="button" class="chip {kind === 'tag' ? 'tagchip' : 'personchip'}" class:on={on.has(it.id)} aria-pressed={on.has(it.id)} style:--tag-color={it.color ?? undefined} onclick={() => flip(it)}>{it.name}</button>
    {/each}
    <button type="button" class="chip more" aria-expanded={open === "list"} aria-label="All {word}" onclick={openList}>{hiddenCount > 0 ? `+${hiddenCount}` : "…"}</button>
    {@render tail?.()}
    <button type="button" class="chip folderbtn" aria-expanded={open === "folder"} disabled={attached.length === 0} title={attached.length === 0 ? `Switch on a ${kind} first` : "Move to folder"} onclick={openFolder}>📁 Move to folder</button>
  </div>
  {#if open === "list"}
    <div class="pick-pop" transition:fade={{ duration: ms() }} role="dialog" aria-label="All {word}">
      <input class="d-input" placeholder="Filter" aria-label="Filter {word}" bind:value={filter} use:focusSelect onkeydown={(e) => e.key === "Escape" && (open = null)} />
      <div class="chips pick-list">
        {#each shownAll as it (it.id)}
          <button type="button" class="chip {kind === 'tag' ? 'tagchip' : 'personchip'}" class:on={on.has(it.id)} aria-pressed={on.has(it.id)} style:--tag-color={it.color ?? undefined} onclick={() => flip(it)}>{it.name}</button>
        {:else}
          <span class="info">No {word} found</span>
        {/each}
      </div>
    </div>
  {:else if open === "folder"}
    <div class="pick-pop" transition:fade={{ duration: ms() }} role="dialog" aria-label="Move to folder">
      {#each attached as it (it.id)}
        <label class="pick-move">
          <span class="f-text">{it.name}</span>
          <select class="d-input" value={it.folder_id === null ? "" : String(it.folder_id)} onchange={(e) => moveTo(it, e.currentTarget.value)}>
            <option value="">No folder</option>
            {#each folders as f (f.id)}<option value={String(f.id)}>{f.name}</option>{/each}
          </select>
        </label>
      {/each}
      <input class="d-input" placeholder="New folder…" aria-label="New folder name" bind:value={newFolder} onkeydown={(e) => (e.key === "Enter" ? makeFolder() : e.key === "Escape" && (open = null))} />
      {#if error}<p class="info">{error}</p>{/if}
    </div>
  {/if}
</div>
