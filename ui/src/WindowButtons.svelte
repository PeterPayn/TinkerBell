<script lang="ts">
  import { api } from "./lib/api";

  // The same three buttons in both windows: hand-over, minimize, close.
  let { kind, hotkey = "" }: { kind: "spark" | "main"; hotkey?: string } = $props();

  const spark = $derived(kind === "spark");
  const handOverText = $derived(spark ? "Call TinkerBell" : "Hand over to Spark");
  const minimizeText = $derived(spark ? `Hide Spark (${hotkey} brings it back)` : "Minimize");
</script>

<!-- Mouse down on a window button must not take focus from the line. -->
<div class="winbtns" role="group" aria-label="Window">
  <button type="button" class="wbtn" title={handOverText} aria-label={handOverText} onmousedown={(e) => e.preventDefault()} onclick={() => api.handOver(kind)}>
    {#if spark}
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 2H2.5A.5.5 0 0 0 2 2.5v7a.5.5 0 0 0 .5.5h7a.5.5 0 0 0 .5-.5V7"/><path d="M7 2h3v3M10 2 5.5 6.5"/></svg>
    {:else}
      <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"><path d="M6.8 1.5 3 6.5h2.7L5.2 10.5 9 5.5H6.3z"/></svg>
    {/if}
  </button>
  <button type="button" class="wbtn" title={minimizeText} aria-label={spark ? "Hide Spark" : "Minimize TinkerBell"} onmousedown={(e) => e.preventDefault()} onclick={() => api.minimizeWindow(kind)}>
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M2.5 6h7"/></svg>
  </button>
  <button type="button" class="wbtn close" title={spark ? "Close Spark" : "Close TinkerBell"} aria-label={spark ? "Close Spark" : "Close TinkerBell"} onmousedown={(e) => e.preventDefault()} onclick={() => api.closeWindow(kind)}>
    <svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"><path d="M3 3l6 6M9 3 3 9"/></svg>
  </button>
</div>
