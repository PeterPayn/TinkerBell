<script module lang="ts">
  // Open modals, oldest first. Only the last one answers Esc and the Tab key.
  const stack: symbol[] = [];
</script>

<script lang="ts">
  import { onMount, type Snippet } from "svelte";
  import { fade } from "svelte/transition";
  import { ms } from "./lib/motion";

  // The one dialog shell: backdrop, frame, fade, Esc, and focus. Focus moves in on open and back to
  // the element that opened it on close (focus restoration); Tab stays inside (focus trap). With
  // two modals open, Esc and the backdrop act on the top one only.
  let { label, cls = "", role = "dialog", helpId, backdropClose = true, leaving = false, focus, onclose, children }: {
    label: string;
    cls?: string;
    role?: "dialog" | "alertdialog";
    helpId?: string;
    /** A click on the backdrop calls `onclose`. Off for dialogs that must be answered. */
    backdropClose?: boolean;
    leaving?: boolean;
    /** CSS selector of the element that gets focus first; default: the first button or field. */
    focus?: string;
    /** Esc (and the backdrop) land here. */
    onclose: () => void;
    children: Snippet;
  } = $props();

  const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])';
  const id = Symbol();
  let frame: HTMLDivElement;
  const isTop = () => stack[stack.length - 1] === id;

  onMount(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    stack.push(id);
    const first = (focus ? frame.querySelector<HTMLElement>(focus) : null) ?? frame.querySelector<HTMLElement>(FOCUSABLE) ?? frame;
    first.focus();
    return () => {
      const i = stack.indexOf(id);
      if (i >= 0) stack.splice(i, 1);
      if (opener?.isConnected) opener.focus();
    };
  });

  function onwindowkey(e: KeyboardEvent) {
    if (e.key !== "Escape" || !isTop()) return;
    e.preventDefault();
    e.stopPropagation();
    onclose();
  }

  function trap(e: KeyboardEvent) {
    if (e.key !== "Tab" || !isTop()) return;
    const items = [...frame.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null);
    if (items.length === 0) return e.preventDefault();
    const at = items.indexOf(document.activeElement as HTMLElement);
    const next = e.shiftKey ? (at <= 0 ? items.length - 1 : at - 1) : at === items.length - 1 ? 0 : at + 1;
    e.preventDefault();
    items[next].focus();
  }
</script>

<svelte:window onkeydown={onwindowkey} />

<div class="modal-back" transition:fade|global={{ duration: ms() }} role="presentation" onclick={() => backdropClose && isTop() && onclose()}>
  <div class="modal {cls}" class:leaving data-help={helpId} {role} aria-modal="true" aria-label={label} tabindex="-1" bind:this={frame}
    onclick={(e) => e.stopPropagation()} onkeydown={trap}>
    {@render children()}
  </div>
</div>
