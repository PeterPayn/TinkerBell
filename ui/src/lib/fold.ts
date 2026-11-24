// Svelte transition for content that appears inside the entry panel: folds open and fades, in the theme's --fade time.
import { slide } from "svelte/transition";
import { ms } from "./motion";

export function fold(node: HTMLElement) {
  const s = slide(node, { duration: ms() });
  return { ...s, css: (t: number, u: number) => `${s.css?.(t, u) ?? ""};opacity:${t}` };
}
