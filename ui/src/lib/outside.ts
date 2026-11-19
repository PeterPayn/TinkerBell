/** Calls `handler` on a press anywhere outside `node`. Runs in the capture phase, so it fires before the click that caused it. */
export function clickOutside(node: HTMLElement, handler: (e: PointerEvent) => void) {
  let current = handler;
  const down = (e: PointerEvent) => {
    if (!node.contains(e.target as Node)) current(e);
  };
  window.addEventListener("pointerdown", down, true);
  return {
    update(next: (e: PointerEvent) => void) {
      current = next;
    },
    destroy() {
      window.removeEventListener("pointerdown", down, true);
    },
  };
}

/** Focuses the field and selects its text. */
export function focusSelect(node: HTMLInputElement) {
  node.focus();
  node.select();
}
