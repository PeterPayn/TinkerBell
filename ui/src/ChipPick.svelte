<script lang="ts">
  import type { Snippet } from "svelte";
  import { flip as tileFlip } from "svelte/animate";
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";
  import { api } from "./lib/api";
  import { clickOutside, focusSelect } from "./lib/outside";

  // A tag or person row the way Spark does it (entry panel, New entry): the most common ones as chips,
  // a click switches one on or off, "+N" opens the full list. The pool is read once per `poolKey` (the entry, or one
  // opening of the New entry row), so a chip never jumps when it is switched on. Selected chips always show; the rest
  // fill the free slots in the usual order. The caller holds `attached`: a saved entry's tags, or a draft (New entry).
  type Item = { id: number; name: string; color: string | null; hidden?: boolean; folder_id: number | null };
  let {
    kind,
    poolKey,
    attached,
    slots,
    onattach,
    ondetach,
    onchange,
    tail,
  }: {
    kind: "tag" | "person";
    /** The pool is read again only when this changes. */
    poolKey: number | string;
    attached: Item[];
    slots: number;
    onattach: (id: number, item: Item) => Promise<unknown> | void;
    ondetach: (id: number, item: Item) => Promise<unknown> | void;
    /** Something other than the entry changed (a tag moved to a folder): sidebar refresh. */
    onchange?: () => void;
    /** The typed "Add …" field, at the end of the row. */
    tail?: Snippet;
  } = $props();

  const word = $derived(kind === "tag" ? "tags" : "people");
  let pool = $state<Item[]>([]);
  let all = $state<Item[]>([]);
  let loadedFor: number | string | null = null;

  async function loadPool() {
    const [top, every] = kind === "tag" ? await Promise.all([api.chipTags(40), api.listTags()]) : await Promise.all([api.chipPersons(40), api.listPersons()]);
    pool = top;
    all = every.filter((x) => !x.hidden);
  }
  $effect(() => {
    const k = poolKey;
    if (k !== loadedFor) {
      loadedFor = k;
      loadPool().catch(() => {});
    }
  });

  const on = $derived(new Set(attached.map((a) => a.id)));
  const visible = $derived.by(() => {
    const chosen = new Set(on);
    let free = Math.max(0, slots - on.size);
    for (const it of pool) {
      if (free === 0) break;
      if (!chosen.has(it.id)) {
        chosen.add(it.id);
        free--;
      }
    }
    // Selected tiles, including new or hidden attachments, precede popular suggestions.
    return [...attached, ...pool.filter((p) => chosen.has(p.id) && !on.has(p.id))];
  });
  const hiddenCount = $derived(Math.max(0, all.filter((a) => !visible.some((v) => v.id === a.id)).length));

  const flip = (it: Item) => (on.has(it.id) ? ondetach(it.id, it) : onattach(it.id, it));

  // Popover: the full list. It sits under its button and does not push the row.
  let open = $state<"list" | null>(null);
  let filter = $state("");
  const shownAll = $derived(filter.trim() ? all.filter((a) => a.name.toLowerCase().includes(filter.trim().toLowerCase())) : all);

  function openList() {
    filter = "";
    open = open === "list" ? null : "list";
  }
</script>

<div class="pickrow" use:clickOutside={() => (open = null)}>
  <div class="chips">
    {#each visible as it (it.id)}
      <button animate:tileFlip={{ duration: ms() }} in:fade={{ duration: ms() }} type="button" class="chip {kind === 'tag' ? 'tagchip' : 'personchip'}" class:on={on.has(it.id)} aria-pressed={on.has(it.id)} style:--tag-color={it.color ?? undefined} onclick={() => flip(it)}>{it.name}</button>
    {/each}
    <button type="button" class="chip more" aria-expanded={open === "list"} aria-label="All {word}" onclick={openList}>{hiddenCount > 0 ? `+${hiddenCount}` : "…"}</button>
    {@render tail?.()}
  </div>
  {#if open === "list"}
    <div class="pick-pop" transition:fade={{ duration: ms() }} role="dialog" aria-label="All {word}">
      <input class="d-input" placeholder="Filter" aria-label="Filter {word}" bind:value={filter} use:focusSelect onkeydown={(e) => e.key === "Escape" && (open = null)} />
      <div class="chips pick-list">
        {#each shownAll as it (it.id)}
          <button type="button" class="chip {kind === 'tag' ? 'tagchip' : 'personchip'}" class:on={on.has(it.id)} aria-pressed={on.has(it.id)} style:--tag-color={it.color ?? undefined} onclick={() => flip(it)}>{it.name}</button>
        {:else}
          <span class="info">No {word} found</span>
        {/each}
      </div>
    </div>
  {/if}
</div>
