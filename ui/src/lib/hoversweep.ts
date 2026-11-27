import { ms } from "./motion";

/**
 * Hover wave for fast mouse moves. The browser only re-checks `:hover` once per frame, so a quick
 * sweep down the list jumps over rows and they never light up. This reads every pointer sample
 * (coalesced events too) and gives each row between two samples the `swept` class for one fade-in
 * time; the CSS treats `.swept` like `:hover`, so the skipped row lights up and trails off in the wave.
 * A row the pointer just left gets the same hold, so its fade-in plays to the end before the slow fade-out starts.
 */
export function hoverSweep(node: HTMLElement) {
  let lastY: number | null = null;
  let current: Element | null = null;
  const timers = new Map<Element, ReturnType<typeof setTimeout>>();

  function mark(el: Element) {
    clearTimeout(timers.get(el));
    el.classList.add("swept");
    timers.set(
      el,
      setTimeout(() => {
        el.classList.remove("swept");
        timers.delete(el);
      }, ms() * 0.7),
    );
  }

  function sweep(from: number, to: number) {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    for (const row of node.querySelectorAll(".row")) {
      const r = row.getBoundingClientRect();
      if (r.bottom < lo || r.top > hi) continue;
      // The row under the pointer is lit by :hover already.
      if (to >= r.top && to <= r.bottom) continue;
      mark(row);
    }
  }

  function move(e: PointerEvent) {
    if (e.pointerType !== "mouse") return;
    const row = (e.target as Element | null)?.closest(".row") ?? null;
    if (current && current !== row) mark(current);
    current = row;
    const samples = e.getCoalescedEvents?.() ?? [];
    if (samples.length === 0) samples.push(e);
    for (const s of samples) {
      // Small steps cannot skip a row; only scan when the pointer jumped.
      if (lastY !== null && Math.abs(s.clientY - lastY) > 8) sweep(lastY, s.clientY);
      lastY = s.clientY;
    }
  }

  const reset = () => {
    if (current) mark(current);
    current = null;
    lastY = null;
  };

  node.addEventListener("pointermove", move);
  node.addEventListener("pointerleave", reset);
  return {
    destroy() {
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerleave", reset);
      timers.forEach((t) => clearTimeout(t));
    },
  };
}
