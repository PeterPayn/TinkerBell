/** Help mode: on while the yellow ? is pressed. Shared by Spark and TinkerBell. */
export const helpMode = $state({ on: false });

export function setHelp(on: boolean) {
  helpMode.on = on;
  document.body.classList.toggle("help-mode", on);
}

/**
 * While help mode is on, a click is taken before the thing under it can act. `handler` gets the help id
 * of the nearest `data-help` element (null when there is none). Esc ends the mode. Returns the cleanup.
 */
export function installHelpMode(handler: (topic: string | null, e: MouseEvent) => void): () => void {
  const click = (e: MouseEvent) => {
    if (!helpMode.on) return;
    const target = e.target as HTMLElement;
    if (target.closest(".help-q, .help-note")) return;
    e.preventDefault();
    e.stopPropagation();
    handler(target.closest("[data-help]")?.getAttribute("data-help") ?? null, e);
  };
  const key = (e: KeyboardEvent) => {
    if (helpMode.on && e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setHelp(false);
    }
  };
  window.addEventListener("click", click, true);
  window.addEventListener("keydown", key, true);
  return () => {
    window.removeEventListener("click", click, true);
    window.removeEventListener("keydown", key, true);
  };
}

/** A short, readable description of what was clicked, for a help request. Never reads entry text. */
export function describeClick(target: HTMLElement): string {
  const el = target.closest("button, a, input, select, textarea, label, h1, h2, h3, li, section, nav, header") ?? target;
  const field = el as HTMLInputElement;
  // Only controls and headings read their text. Lists and rows can hold entry text (maybe private): they are named by tag and class only.
  const readsText = el.matches("button, a, label, h1, h2, h3, nav, header");
  const label = (el.getAttribute("aria-label") || el.getAttribute("title") || field.placeholder || (readsText ? el.textContent : "") || "").replace(/\s+/g, " ").trim().slice(0, 40);
  const cls = [...el.classList].slice(0, 2).join(".");
  const kind = el.tagName.toLowerCase() + (cls ? "." + cls : "");
  return label ? `"${label}" (${kind})` : kind;
}
