// Pocket overlay discipline (UX2). Pure helpers, no DOM, so they can be tested without a page.
// The layer order itself lives in back.js (one stack for Back, Escape, inert and focus).

/** Layers that block everything behind them. The tour, the capture footer's own pop-ups and the edit are not modal. */
export const MODAL_LAYERS = ["ask", "briefPrompt", "drawer", "actions", "filter", "briefDeck", "batch", "settings", "about", "help", "focus", "scan", "sheet"];

/**
 * What the page should look like for the layers that are open.
 * `top` is the one layer that stays live, `covered` are open layers beneath it (inert), `pageInert` says the
 * list, filters and capture area behind everything are inert too.
 */
export function modalPlan(open, topLayer) {
  const shown = MODAL_LAYERS.filter((k) => open[k]);
  const top = shown.includes(topLayer) ? topLayer : (shown[0] ?? null); // MODAL_LAYERS is in Back order: first = topmost
  return { top, covered: shown.filter((k) => k !== top), pageInert: shown.length > 0 };
}

/**
 * Where Tab should go so focus never leaves the top layer. `items` are its focusable elements in order.
 * Returns the element to focus, or null when the browser's own Tab step is already right.
 */
export function tabTarget(items, active, shift) {
  if (!items.length) return null;
  const i = items.indexOf(active);
  if (i === -1) return shift ? items.at(-1) : items[0]; // focus is outside the layer: bring it in
  if (shift && i === 0) return items.at(-1);
  if (!shift && i === items.length - 1) return items[0];
  return null;
}

/**
 * Which element gets focus when a layer opens: the first item that says so, else null (leave focus alone).
 * `preferred` is a list of candidates in order of preference (for a confirm: Cancel before the action).
 */
export function firstFocus(preferred) {
  return preferred.find((el) => el) ?? null;
}

/**
 * Whether focus should go back to the opener when its layer closes. Not when the opener is gone, hidden or
 * inert, and not onto a text field on a touch screen (that would open the keyboard again).
 */
export function shouldRestore({ connected, inert, visible, textField, touch }) {
  return Boolean(connected && visible && !inert && !(textField && touch));
}
