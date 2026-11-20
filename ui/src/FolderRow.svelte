<script lang="ts">
  import FolderIcon from "./FolderIcon.svelte";
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { api, type FolderNode } from "./lib/api";
  import { reorderable, reorderDrop } from "./lib/dnd";
  import { clickOutside, focusSelect } from "./lib/outside";
  import EyeButton from "./EyeButton.svelte";

  // The header row of a folder in the Tags or People section: caret, name, count and an inline
  // pencil edit (rename, delete, close), like the tag and person rows. The caret opens or closes the
  // folder; the name filters by any of its members (OR). A tag or person dragged onto it goes into the
  // folder; the row itself can be dragged to reorder the folders.
  let {
    folder,
    kind,
    members,
    on = false,
    ontoggle,
    onchange,
    onundo,
    onfile,
    onhide,
    hidePending = false,
  }: {
    folder: FolderNode;
    kind: "tag" | "person";
    /** Ids of the tags or people inside, so Undo can put them back after a delete. */
    members: number[];
    /** The folder is a filter right now. */
    on?: boolean;
    /** Name clicked: filter by any tag (or person) inside. Ctrl+click adds it to the other filters. */
    ontoggle: (additive: boolean) => void;
    onchange: () => void;
    onundo: (label: string, run: () => Promise<void>) => void;
    /** A tag or person (by id) was dropped on the folder. */
    onfile: (dragId: number) => void;
    /** The eye was pressed (hide, keep, or show again). */
    onhide: () => void;
    /** The 2 second wait before hiding is running: the struck eye shows. */
    hidePending?: boolean;
  } = $props();

  let editing = $state(false);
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

  const toggle = () => run(() => api.setFolderCollapsed(folder.id, !folder.collapsed));
  const reorder = (dragId: number, targetId: number, after: boolean) => run(() => api.reorderFolder(dragId, targetId, after));

  function startEdit() {
    draft = folder.name;
    editing = true;
  }

  /** Close the edit row and save a changed name. Used by Enter, Close and a click outside. */
  function finish() {
    const name = draft.trim();
    editing = false;
    if (name && name !== folder.name) run(() => api.renameFolder(folder.id, name));
  }

  async function remove() {
    editing = false;
    const ids = [...members];
    if (!(await run(() => api.deleteFolder(folder.id)))) return;
    onundo(`Folder "${folder.name}" deleted. Its ${kind === "tag" ? "tags" : "people"} are back at the top.`, async () => {
      await api.restoreFolder(folder.id);
      for (const id of ids) await (kind === "tag" ? api.setTagFolder(id, folder.id) : api.setPersonFolder(id, folder.id));
      onchange();
    });
  }
</script>

{#if editing}
  <div class="f-row f-editing f-folder" use:clickOutside={() => finish()}>
    <input class="d-input f-rename" bind:value={draft} aria-label="Folder name" use:focusSelect
      onkeydown={(e) => {
        if (e.key === "Enter") finish();
        else if (e.key === "Escape") editing = false;
      }} />
    <button type="button" class="f-icon danger" aria-label="Delete folder {folder.name}" title="Delete folder" onclick={remove}>🗑</button>
    <button type="button" class="f-icon" aria-label="Close" title="Close" onclick={finish}>✕</button>
  </div>
{:else}
  <div class="f-row f-folder" class:on use:reorderable={{ kind: `folder-${kind}`, id: folder.id, onreorder: reorder }} use:reorderDrop={{ kind, onfile }}>
    <EyeButton off={folder.hidden || hidePending} label={folder.hidden ? `Show folder ${folder.name}` : hidePending ? `Keep folder ${folder.name}` : `Hide folder ${folder.name}`} onclick={onhide} />
    <button type="button" class="f-open" aria-label={folder.collapsed ? "Open folder" : "Close folder"} aria-expanded={!folder.collapsed} onclick={toggle}>{folder.collapsed ? "▸" : "▾"}</button>
    <button type="button" class="f-name" aria-pressed={on} title={kind === "tag" ? "Filter by any tag in this folder" : "Filter by any person in this folder"} onclick={(e) => ontoggle(e.ctrlKey || e.metaKey)}>
      <span class="f-glyph"><FolderIcon /></span>
      <span class="f-text">{folder.name}</span>
      {#key folder.count}<span class="count" in:fade={{ duration: ms() }}>{folder.count || ""}</span>{/key}
    </button>
    <button type="button" class="f-edit" aria-label="Edit folder {folder.name}" onclick={startEdit}>✎</button>
  </div>
{/if}
{#if error}<p class="info">{error}</p>{/if}
