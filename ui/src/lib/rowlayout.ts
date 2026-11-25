// One panel, one row layout (docs/ui-ux.md). A list panel shows all its rows in the same layout: "one" row (title, tags,
// due date in one line) when the panel is wide enough, "two" rows (tags above the title, due date on the right) when it
// is not. The panel decides, never a single row, and when the width crosses the line every row moves to the other layout
// together: the rows grow or shrink and the parts glide to their new places.
import { token } from "./motion";

const easeOut = "cubic-bezier(0.2, 0.8, 0.25, 1)";

// The panel (`.rows`, including the 30px button gutter on each side) switches to two rows below TWO_BELOW and back to
// one row above ONE_ABOVE. The gap between the two keeps a panel at the line from flipping back and forth.
export const TWO_BELOW = 640;
export const ONE_ABOVE = 680;

export function rowLayout(panel: HTMLElement) {
  let mode: "one" | "two" | "" = "";

  function wanted(width: number): "one" | "two" {
    if (mode === "two") return width > ONE_ABOVE ? "one" : "two";
    return width < TWO_BELOW ? "two" : "one";
  }

  function parts(row: HTMLElement): HTMLElement[] {
    return [...row.querySelectorAll<HTMLElement>(".row-hit > .lead, .row-hit > .text, .row-hit > .due, .row-hit > .meta > .tag, .row-hit > .meta > .lock")];
  }

  function apply(next: "one" | "two", animate: boolean) {
    const dur = animate ? token("--motion-layout", 320) : 0;
    const view = panel.getBoundingClientRect();
    // Only rows on screen animate; the others just switch.
    const rows = dur ? [...panel.querySelectorAll<HTMLElement>(".row:not(.leaving)")].filter((r) => { const b = r.getBoundingClientRect(); return b.bottom > view.top && b.top < view.bottom; }) : [];
    const before = new Map<HTMLElement, { h: number; at: Map<HTMLElement, [number, number]> }>();
    for (const row of rows) {
      const base = row.getBoundingClientRect();
      const at = new Map<HTMLElement, [number, number]>();
      for (const el of parts(row)) { const b = el.getBoundingClientRect(); at.set(el, [b.left - base.left, b.top - base.top]); }
      before.set(row, { h: base.height, at });
    }
    mode = next;
    panel.dataset.layout = next;
    panel.dispatchEvent(new Event("tb-layout")); // the chips fold to the new room at once (lib/fitchips.ts)
    for (const [row, was] of before) {
      const base = row.getBoundingClientRect();
      row.animate([{ height: `${was.h}px` }, { height: `${base.height}px` }], { duration: dur, easing: easeOut });
      for (const [el, [x, y]] of was.at) {
        const b = el.getBoundingClientRect();
        const dx = x - (b.left - base.left);
        const dy = y - (b.top - base.top);
        if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) continue;
        el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: dur, easing: easeOut });
      }
    }
  }

  function measure() {
    const width = panel.clientWidth;
    if (width === 0) return; // hidden (a screen crossfade): nothing to measure yet
    const next = wanted(width);
    if (next === mode) return;
    apply(next, mode !== ""); // the first measure only sets the layout
  }

  const ro = new ResizeObserver(measure);
  ro.observe(panel);
  panel.dataset.layout = "one";
  measure();
  return { destroy: () => ro.disconnect() };
}
