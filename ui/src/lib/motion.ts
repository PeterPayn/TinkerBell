import { cubicOut } from "svelte/easing";
// Every timing in the UI comes from a theme token (ui/themes/*.css), read through this file. 0 when the system
// asks for reduced motion, so nothing plays and every change is instant (same idea as phone/motion.js).
const reduced = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A theme time token in ms ("380ms" or "0.38s"); `fallback` when the theme does not set it; 0 under reduced motion. */
export function token(name: string, fallback: number): number {
  if (reduced()) return 0;
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const n = Number.parseFloat(value);
  if (!Number.isFinite(n)) return fallback;
  return value.endsWith("ms") ? n : value.endsWith("s") ? n * 1000 : n;
}

/** The steps of one effect, written at the token's default time and scaled with it: `const row = timing("--motion-row", 380); row(280)`.
 *  A theme that changes the token re-times the whole effect and keeps its rhythm. */
export function timing(name: string, def: number): (part: number) => number {
  const base = token(name, def);
  return (part) => (part * base) / def;
}

/** Duration of one fade (--fade). Svelte transitions and short waits that follow a CSS fade use it. */
export const ms = (): number => token("--fade", 0);

// List swap (new tag, status or search): rows that vanish fade out where they stand, without holding space,
// so the rows that stay glide (animate:flip) and new rows fade in. Rows already leaving through their own
// Done or Delete effect are skipped.
export function rowOut(node: HTMLElement, { duration }: { duration: number }) {
  if (node.classList.contains("leaving") || /\bfx-(green|red|delete|pass)\b/.test(node.className)) return { duration: 0 };
  const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = node;
  return { duration, css: (t: number) => `position:absolute;top:${offsetTop}px;left:${offsetLeft}px;width:${offsetWidth}px;height:${offsetHeight}px;opacity:${t};pointer-events:none;` };
}

// A row that measures itself (Spark's chips fold into "+N" step by step): things fade in, and fade out
// where they stand without holding space, so the measuring never counts a leaving chip. A chip added and
// removed again before it was ever drawn (one fold step) leaves at once instead of flashing.
export function slotIn(node: HTMLElement, { duration }: { duration: number }) {
  node.dataset.fresh = "1";
  requestAnimationFrame(() => requestAnimationFrame(() => delete node.dataset.fresh));
  return { duration, css: (t: number) => `opacity:${t}` };
}
export function slotOut(node: HTMLElement, { duration }: { duration: number }) {
  if (node.dataset.fresh) return { duration: 0 };
  return rowOut(node, { duration });
}

// `animate:` for list items and groups that change place or size: it moves them only. Svelte's flip also scales an
// element from its old size to its new size, so a group that shrank from 838 px to one 45 px row showed that row
// stretched over the whole old height and shrinking back. Nothing in a list ever changes size by animation.
export function glide(node: HTMLElement, { from, to }: { from: DOMRect; to: DOMRect }, { duration }: { duration: number }) {
  const own = getComputedStyle(node).transform;
  const base = own === "none" ? "" : own;
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  return { duration, easing: cubicOut, css: (_t: number, u: number) => `transform: ${base} translate(${u * dx}px, ${u * dy}px);` };
}
