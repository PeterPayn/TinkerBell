// Duration of one fade, read from the theme (--fade). 0 when the system asks for reduced motion.
export const ms = (): number => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fade")) || 0;

// List swap (new tag, status or search): rows that vanish fade out where they stand, without holding space,
// so the rows that stay glide (animate:flip) and new rows fade in. Rows already leaving through their own
// Done or Delete effect are skipped.
export function rowOut(node: HTMLElement, { duration }: { duration: number }) {
  if (node.classList.contains("leaving") || /\bfx-(green|red|delete|pass)\b/.test(node.className)) return { duration: 0 };
  const { offsetTop, offsetLeft, offsetWidth, offsetHeight } = node;
  return { duration, css: (t: number) => `position:absolute;top:${offsetTop}px;left:${offsetLeft}px;width:${offsetWidth}px;height:${offsetHeight}px;opacity:${t};pointer-events:none;` };
}
