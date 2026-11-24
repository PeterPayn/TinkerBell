<script lang="ts">
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import FolderIcon from "./FolderIcon.svelte";
  import { clickOutside, focusSelect } from "./lib/outside";

  // The "+" of a section header. It opens a small menu right under it with two entries, "+ Tag"
  // (or "+ Person") and "+ Folder", split by a divider. Picking one turns the menu into a name
  // field. Enter adds and closes; Esc or a click outside closes. Fixed position and clamped to the
  // window, so nothing moves and nothing runs off the left edge.
  // `check` refuses a name with a short line under the field (a system word as a tag name, #44); Enter then does nothing.
  type Item = { label: string; placeholder: string; onadd: (name: string) => void; folder?: boolean; check?: (name: string) => string | null };
  let { label, items }: { label: string; items: [Item, Item] } = $props();

  const WIDTH = 200;
  let open = $state(false);
  let picked = $state<number | null>(null);
  let value = $state("");
  let top = $state(0);
  let left = $state(0);
  let button: HTMLButtonElement;
  const note = $derived(picked === null ? null : (items[picked].check?.(value.trim()) ?? null));

  function toggle() {
    if (open) {
      open = false;
      return;
    }
    const r = button.getBoundingClientRect();
    top = r.bottom + 4;
    left = Math.max(8, Math.min(r.right - WIDTH, window.innerWidth - WIDTH - 8));
    picked = null;
    value = "";
    open = true;
  }

  function submit() {
    const name = value.trim();
    const item = picked === null ? null : items[picked];
    if (note) return;
    open = false;
    if (name && item) item.onadd(name);
  }
</script>

<button type="button" class="sec-add" aria-label={label} aria-expanded={open} aria-haspopup="menu" title={label} bind:this={button} onclick={toggle}>+</button>
{#if open}
  <div class="name-pop" transition:fade={{ duration: ms() }} role="dialog" aria-label={label} style:top="{top}px" style:left="{left}px" style:width="{WIDTH}px" use:clickOutside={(e) => {
    // A press on the plus itself is the toggle's job.
    if (!button.contains(e.target as Node)) open = false;
  }}>
    {#if picked === null}
      {#each items as it, i (it.label)}
        {#if i > 0}<div class="pop-divider" role="separator"></div>{/if}
        <button type="button" class="pop-item" onclick={() => (picked = i)}>
          {#if it.folder}<FolderIcon size={13} />{:else}<span class="pop-plus" aria-hidden="true">+</span>{/if}{it.label}
        </button>
      {/each}
    {:else}
      <input class="d-input" bind:value placeholder={items[picked].placeholder} aria-label={items[picked].placeholder} use:focusSelect
        onkeydown={(e) => {
          if (e.key === "Enter") submit();
          else if (e.key === "Escape") open = false;
        }} />
      {#if note}<p class="pop-note" role="alert" transition:fade={{ duration: ms() }}>{note}</p>{/if}
    {/if}
  </div>
{/if}
