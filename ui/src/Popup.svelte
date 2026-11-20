<script lang="ts">
  import { tick } from "svelte";
  import { api, onListItems, type ListItem, type ListKind } from "./lib/api";

  // Spark's full tag or person list, in its own small window above Spark. The window never takes
  // focus, so typing stays in Spark's line. Spark sends the items; a click goes back to Spark.
  let kind = $state<ListKind>("tags");
  let items = $state<ListItem[]>([]);
  let box: HTMLDivElement | undefined = $state();

  onListItems(async (p) => {
    kind = p.kind;
    items = p.items;
    await tick();
    // The shell sizes the window to the content and shows it, so it never flashes at a wrong size.
    if (box) api.listPlace(box.scrollHeight + 2).catch(() => {});
  });
</script>

<div class="list-box" bind:this={box} role="listbox" aria-label={kind === "tags" ? "All tags" : kind === "persons" ? "All people" : "More"}>
  {#each items as it (it.id)}
    <button type="button" class="chip {kind === 'tags' ? 'tagchip' : kind === 'persons' ? 'personchip' : 'smart'}" class:on={it.on} style:--tag-color={it.color ?? undefined} onmousedown={(e) => e.preventDefault()} onclick={() => api.listPick(kind, it.id)}>{it.name}</button>
  {:else}
    <span class="info">{kind === "tags" ? "No tags yet" : "No people yet"}</span>
  {/each}
</div>
