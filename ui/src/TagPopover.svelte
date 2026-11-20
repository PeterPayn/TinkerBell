<script lang="ts">
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  // The full tag or person list of Spark. It opens upward from its "+N" button as a
  // vertical list. Clicking an item switches it on or off; the list stays open.
  type Item = { id: number; name: string; color: string | null; on: boolean; ref: unknown };
  let { left, kind, items, onpick }: { left: number; kind: "tags" | "persons"; items: Item[]; onpick: (ref: unknown) => void } = $props();
  // Keep the whole list inside the window.
  let x = $derived(Math.max(8, Math.min(left, window.innerWidth - 188)));
</script>

<div class="popover" transition:fade|global={{ duration: ms() }} style:margin-left="{x}px" role="listbox" aria-label={kind === "tags" ? "All tags" : "All persons"}>
  {#each items as it (it.id)}
    <button type="button" class="chip {kind === 'tags' ? 'tagchip' : 'personchip'}" class:on={it.on} style:--tag-color={it.color ?? undefined} onmousedown={(e) => e.preventDefault()} onclick={() => onpick(it.ref)}>{it.name}</button>
  {:else}
    <span class="info">{kind === "tags" ? "No tags yet" : "No persons yet"}</span>
  {/each}
</div>
