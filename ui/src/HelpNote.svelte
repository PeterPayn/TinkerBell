<script lang="ts">
  import { onMount } from "svelte";
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";

  // A small pop-in near the click in help mode: shown when what was clicked has no help text.
  // It does not take focus; it fades away on its own unless you start typing.
  let { x, y, onsave, onclose }: { x: number; y: number; onsave: (text: string) => Promise<void>; onclose: () => void } = $props();

  let text = $state("");
  let focused = $state(false);
  let saved = $state(false);

  const left = $derived(Math.max(8, Math.min(x + 12, window.innerWidth - 300)));
  const top = $derived(Math.max(8, Math.min(y + 14, window.innerHeight - 110)));

  onMount(() => {
    const timer = setTimeout(() => {
      if (!text && !focused) onclose();
    }, 12000);
    return () => clearTimeout(timer);
  });

  async function save() {
    const t = text.trim();
    if (!t) return;
    await onsave(t);
    saved = true;
    setTimeout(onclose, 2200);
  }
</script>

<div class="help-note" transition:fade|global={{ duration: ms() }} role="status" style:left="{left}px" style:top="{top}px">
  {#if saved}
    <p>Noted. It is in Review with the tag help-request.</p>
  {:else}
    <p>No help for this yet. Should it be explained? Note it here.</p>
    <div class="help-note-row">
      <input class="d-input" bind:value={text} placeholder="What should it explain?" aria-label="What should it explain?"
        onfocus={() => (focused = true)} onblur={() => (focused = false)}
        onkeydown={(e) => {
          if (e.key === "Enter") void save();
        }} />
      <button type="button" class="chip" aria-label="Dismiss" onclick={onclose}>✕</button>
    </div>
  {/if}
</div>
