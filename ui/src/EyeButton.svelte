<script lang="ts">
  // The hide / unhide eye. `off` draws the struck eye (hidden, or about to be). `head` is the
  // section-header variant (same size as the "+"), `pressed` lights it while hidden items are listed.
  // `win` is the title-bar variant (12 px, no focus on mouse down, hover text and help id of its own).
  let { off, label, onclick, head = false, pressed, win = false, title, helpId, dim = false }: {
    off: boolean; label: string; onclick: () => void; head?: boolean; pressed?: boolean;
    win?: boolean; title?: string; helpId?: string; dim?: boolean;
  } = $props();
  const size = $derived(win ? 12 : 14);
</script>

<button type="button" class={win ? "wbtn eye" : head ? "sec-add sec-eye" : "f-hide"} class:off class:on={win && off} class:disabled={dim} data-help={helpId}
  aria-label={label} aria-pressed={pressed} title={title ?? label} onmousedown={win ? (e) => e.preventDefault() : undefined} {onclick}>
  <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
    <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round" />
    <circle cx="8" cy="8" r="2" fill="none" stroke="currentColor" stroke-width="1.3" />
    <path class="strike" d="M3 13L13 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
  </svg>
</button>
