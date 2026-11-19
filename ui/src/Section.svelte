<script lang="ts">
  import type { Snippet } from "svelte";

  // A sidebar section with a header that folds it. The state is remembered in the
  // webview storage, which lives next to the exe.
  let { id, title, children }: { id: string; title: string; children: Snippet } = $props();

  const key = () => `tinkerbell.section.${id}`;
  let closed = $state(false);
  try {
    closed = localStorage.getItem(key()) === "closed";
  } catch {
    // Storage can be unavailable: the section simply starts open.
  }
  function toggle() {
    closed = !closed;
    try {
      localStorage.setItem(key(), closed ? "closed" : "open");
    } catch {
      // Not remembered, still works.
    }
  }
</script>

<section class="side-section" aria-label={title}>
  <button type="button" class="sec-head" aria-expanded={!closed} onclick={toggle}>
    <span class="caret">{closed ? "▸" : "▾"}</span><span>{title}</span>
  </button>
  {#if !closed}<div class="sec-body">{@render children()}</div>{/if}
</section>
