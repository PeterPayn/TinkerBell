<script lang="ts">
  import { fade } from "svelte/transition";
  import { ms as fadeMs } from "./lib/motion";
  import type { ListState } from "./lib/listState.svelte";
  let { panel }: { panel: ListState["panel"] } = $props();
  let pointer = $derived(panel.pointer);
  let pointerScroll = $derived(panel.pointerScroll);
</script>
  {#if pointer}
    <div class="d-pointer" class:edge={pointer.edge} class:jump={pointerScroll} style:left="{pointer.x}px" style:top="{pointer.y}px" style:clip-path={pointer.clip} aria-hidden="true" transition:fade={{ duration: fadeMs() }}>
      <span class="d-pointer-bar"></span>
      <svg viewBox="0 0 8 12" width="8" height="12"><path d="M0 6l8-6v12z" fill="currentColor" /></svg>
    </div>
  {/if}
