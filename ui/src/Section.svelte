<script lang="ts">
  import { slide } from "svelte/transition";
  import { ms } from "./lib/motion";
  import type { Snippet } from "svelte";
  import { uiState } from "./lib/uistate.svelte";

  // A sidebar section with a header that folds it. The state is remembered in the database
  // (settings key `ui.section.<id>`). An optional action (such as a "+") sits at the right end of the header.
  let { id, title, children, action, help }: { id: string; title: string; children: Snippet; action?: Snippet; help?: string } = $props();

  const key = () => `ui.section.${id}`;
  const closed = $derived(uiState.get(key()) === "closed");
  const toggle = () => uiState.set(key(), closed ? "open" : "closed");
</script>

<section class="side-section" aria-label={title} data-help={help}>
  <div class="sec-bar">
    <button type="button" class="sec-head" aria-expanded={!closed} onclick={toggle}>
      <span class="caret" class:open={!closed}>▸</span><span>{title}</span>
    </button>
    {#if action}{@render action()}{/if}
  </div>
  {#if !closed}<div class="sec-body" transition:slide={{ duration: ms() }}>{@render children()}</div>{/if}
</section>
