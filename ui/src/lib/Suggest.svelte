<script lang="ts" module>
  let made = 0;
</script>

<script lang="ts" generics="T extends Option">
  import { fade } from "svelte/transition";
  import { ms } from "./motion";
  import type { Option } from "./entryline";

  // A typed field with its suggestions as a dropdown under it (RV3 #7). The dropdown is a pane over the
  // content: it never pushes anything. Up/Down pick a suggestion, Enter takes it (or the typed text),
  // Tab fills the field with the top or picked one, Esc closes the dropdown. Used by the entry panel's
  // tag and person fields; the same look and keys wherever a tag or person is typed.
  let {
    placeholder,
    label,
    kind,
    find,
    onpick,
    onenter,
  }: {
    placeholder: string;
    label: string;
    kind: "tag" | "person";
    /** The suggestions for the typed text, best first. Empty text gets none. */
    find: (text: string) => Promise<T[]>;
    /** A suggestion was taken. Return false to keep the typed text. */
    onpick: (item: T) => Promise<boolean | void> | boolean | void;
    /** Enter on typed text that matches no suggestion. Return false to keep the typed text. */
    onenter: (text: string) => Promise<boolean | void> | boolean | void;
  } = $props();

  let text = $state("");
  let items = $state<T[]>([]);
  let active = $state(-1);
  let focused = $state(false);
  let right = $state(false);
  let field: HTMLInputElement;
  const listId = `sugg-${++made}`;
  const typedName = $derived(text.trim().replace(/^[#+]/, "").replace(/^"(.*)"$/, "$1").trim());
  const exact = $derived(!!typedName && items.some((i) => !i.near && i.fill.toLowerCase() === typedName.toLowerCase()));
  // Enter on a name that matches nothing creates it: say so, and offer it as a click too.
  const willCreate = $derived(!!typedName && !exact && !items.some((i) => i.smart));
  const real = $derived(items.filter((i) => !i.near));
  const nearItems = $derived(items.filter((i) => i.near));
  const open = $derived(focused && (items.length > 0 || willCreate));

  // Only the newest answer counts, so a slow lookup never shows suggestions for old text.
  let seq = 0;
  async function lookup() {
    const mine = ++seq;
    const found = text.trim() ? await find(text).catch(() => [] as T[]) : [];
    if (mine !== seq) return;
    items = found;
    active = -1;
    place();
  }

  // The dropdown opens to the right of the field, unless that would run past the panel's edge.
  function place() {
    const box = field?.closest<HTMLElement>(".detail, .newrow") ?? document.body;
    const r = field?.getBoundingClientRect();
    if (r) right = r.left + 200 > box.getBoundingClientRect().right;
  }

  function clear() {
    seq++;
    text = "";
    items = [];
    active = -1;
  }

  async function take(item: T) {
    if ((await onpick(item)) !== false) clear();
    field?.focus();
  }

  async function key(e: KeyboardEvent) {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!items.length) return;
      e.preventDefault();
      const n = items.length;
      active = e.key === "ArrowDown" ? (active + 1) % n : (active - 1 + n) % n;
    } else if (e.key === "Tab" && open && !e.shiftKey) {
      e.preventDefault();
      text = items[Math.max(active, 0)].fill;
      void lookup();
    } else if (e.key === "Escape" && open) {
      // Closes the dropdown only; a second Esc goes on (it closes the panel).
      e.stopPropagation();
      seq++;
      items = [];
      active = -1;
    } else if (e.key === "Enter") {
      e.preventDefault();
      const typed = text.trim();
      if (!typed) return;
      const exact = items.find((i) => i.fill.toLowerCase() === typed.replace(/^[#+]/, "").toLowerCase());
      const pick = active >= 0 ? items[active] : exact;
      if (pick) return void (await take(pick));
      if ((await onenter(typed)) !== false) clear();
    }
  }
</script>

<span class="sugg">
  <input class="d-tag" {placeholder} aria-label={label} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" bind:this={field} bind:value={text}
    oninput={lookup} onkeydown={key} onfocus={() => (focused = true)} onblur={() => (focused = false)} />
  {#if open}
    <!-- A press inside keeps the focus in the field, so the dropdown stays until a pick. -->
    <div id={listId} class="sugg-pop" class:right role="listbox" aria-label={label} tabindex="-1" transition:fade={{ duration: ms() }} onmousedown={(e) => e.preventDefault()}>
      {#each real as it (it.key)}
        <button type="button" role="option" tabindex="-1" aria-selected={items.indexOf(it) === active} class="chip {it.smart ? 'smart' : kind === 'tag' ? 'tagchip' : 'personchip'}" class:active={items.indexOf(it) === active}
          style:--tag-color={it.color ?? undefined} onclick={() => take(it)}>{it.label}</button>
      {/each}
      {#if willCreate}
        <button type="button" tabindex="-1" class="chip create" onclick={async () => { if ((await onenter(text.trim())) !== false) clear(); field?.focus(); }}>＋ New {kind}: “{typedName}” <kbd>↵</kbd></button>
      {/if}
      {#if nearItems.length > 0}
        <span class="sugg-near-label">Did you mean</span>
        {#each nearItems as it (it.key)}
          <button type="button" role="option" tabindex="-1" aria-selected={items.indexOf(it) === active} class="chip {kind === 'tag' ? 'tagchip' : 'personchip'} near" class:active={items.indexOf(it) === active}
            style:--tag-color={it.color ?? undefined} onclick={() => take(it)}>{it.label}</button>
        {/each}
      {/if}
    </div>
  {/if}
</span>
