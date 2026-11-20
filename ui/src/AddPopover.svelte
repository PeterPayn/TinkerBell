<script lang="ts">
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { clickOutside, focusSelect } from "./lib/outside";

  // A "+" button for a section header. It opens a small name field right under it, over the
  // list (fixed position, so nothing moves). Enter adds and closes; Esc or a click outside closes.
  let { label, placeholder, onadd, glyph = "+", folder = false }: { label: string; placeholder: string; onadd: (name: string) => void; glyph?: string; folder?: boolean } = $props();

  let open = $state(false);
  let value = $state("");
  let top = $state(0);
  let right = $state(0);
  let button: HTMLButtonElement;

  function toggle() {
    if (open) {
      open = false;
      return;
    }
    const r = button.getBoundingClientRect();
    top = r.bottom + 4;
    right = window.innerWidth - r.right;
    value = "";
    open = true;
  }

  function submit() {
    const name = value.trim();
    open = false;
    if (name) onadd(name);
  }
</script>

<button type="button" class="sec-add" class:folder aria-label={label} aria-expanded={open} bind:this={button} onclick={toggle}>{glyph}</button>
{#if open}
  <div class="name-pop" transition:fade={{ duration: ms() }} role="dialog" aria-label={label} style:top="{top}px" style:right="{right}px" use:clickOutside={(e) => {
    // A press on the plus itself is the toggle's job.
    if (!button.contains(e.target as Node)) open = false;
  }}>
    <input class="d-input" bind:value {placeholder} aria-label={placeholder} use:focusSelect
      onkeydown={(e) => {
        if (e.key === "Enter") submit();
        else if (e.key === "Escape") open = false;
      }} />
  </div>
{/if}
