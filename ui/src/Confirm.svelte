<script lang="ts">
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { onMount } from "svelte";

  // Asks before a mass action (several entries at once) and says how many are changed.
  let { title, text, action, danger = false, onconfirm, oncancel }: {
    title: string;
    text: string;
    action: string;
    danger?: boolean;
    onconfirm: () => void;
    oncancel: () => void;
  } = $props();

  let cancel: HTMLButtonElement;
  // Focus starts on Cancel: a stray Enter never confirms a mass change.
  onMount(() => cancel?.focus());
</script>

<svelte:window onkeydown={(e) => e.key === "Escape" && (e.preventDefault(), e.stopPropagation(), oncancel())} />

<div class="modal-back" transition:fade|global={{ duration: ms() }} role="presentation" onclick={oncancel}>
  <div class="modal confirm" role="alertdialog" aria-modal="true" aria-label={title} tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={() => {}}>
    <header class="d-head"><span class="d-title">{title}</span></header>
    <p class="d-note">{text}</p>
    <div class="confirm-btns">
      <button type="button" class="chip" bind:this={cancel} onclick={oncancel}>Cancel</button>
      <button type="button" class="chip" class:danger class:accent={!danger} onclick={onconfirm}>{action}</button>
    </div>
  </div>
</div>
