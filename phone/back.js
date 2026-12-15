// Android Back closes the topmost layer first (a back stack). Order = stacking order on screen:
// the confirm (z 130), the drawer (z 110), the overlays (z 100, later in the page = on top), the tour (z 60),
// then the footer's own layers and the edit. Nothing open: Back leaves the app.
export const BACK_ORDER = ["ask", "briefPrompt", "drawer", "actions", "filter", "batch", "settings", "about", "help", "focus", "briefDeck", "scan", "sheet", "tour", "pop", "compose", "edit"];

/** The layer Back closes, or null when only the plain list is showing. */
export function topLayer(open) {
  return BACK_ORDER.find((k) => open[k]) ?? null;
}
