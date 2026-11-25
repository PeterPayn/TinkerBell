// Shared geometry-based motion for TinkerBell Pocket and the desktop UI.
const duration = (token, fallback) => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return 0;
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return value ? parseFloat(value) * (value.endsWith("ms") ? 1 : 1000) : fallback;
};
/** One fade, the beat a chip needs to light before the entry is saved (0 under reduced motion). */
export const finishMs = () => duration("--fade", 200);
const active = new WeakMap();
export function moveTiles(before) {
  const ms = duration("--tile-motion", 220);
  for (const [node, rect] of before) {
    if (!node.isConnected || node.classList.contains("leaving")) continue;
    active.get(node)?.cancel();
    const to = node.getBoundingClientRect();
    const x = rect.left - to.left, y = rect.top - to.top;
    if (!ms || (Math.abs(x) < .5 && Math.abs(y) < .5)) continue;
    const animation = node.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: "none" }], { duration: ms, easing: "cubic-bezier(.2,.8,.25,1)" });
    active.set(node, animation);
  }
}

// Text lifts into a card, chips meet it, then it settles into the reserved first row.
// The real row owns its layout space throughout; only the visual copy travels.
export async function captureCard(row, origin, chips = []) {
  const ms = duration("--capture-motion", 820);
  if (!ms || !row.isConnected) return;
  const target = row.getBoundingClientRect();
  const ghost = row.cloneNode(true);
  ghost.removeAttribute("id");
  for (const el of ghost.querySelectorAll("[id]")) el.removeAttribute("id");
  ghost.setAttribute("aria-hidden", "true");
  ghost.inert = true;
  ghost.classList.remove("entering");
  ghost.classList.add("capture-flight");
  Object.assign(ghost.style, { left: `${target.left}px`, top: `${target.top}px`, width: `${target.width}px`, height: `${target.height}px` });
  document.body.append(ghost);
  const copies = [];
  const tokens = [...ghost.querySelectorAll(".tok, .tag")];
  for (const token of tokens) token.style.opacity = "0";
  row.classList.add("capture-reserved");
  const startX = origin.left - target.left, startY = origin.top - target.top;
  const meetY = Math.max(0, startY - Math.max(65, target.height));
  try {
    const flight = ghost.animate([
      { transform: `translate(${startX}px,${startY}px) scale(.94)`, opacity: .6, offset: 0 },
      { transform: `translate(0,${meetY}px) scale(1.02)`, opacity: 1, offset: .3 },
      { transform: `translate(0,${meetY}px) scale(1.02)`, opacity: 1, offset: .5 },
      { transform: "translate(0,-5px) scale(1)", offset: .87 },
      { transform: "translate(0,2px) scale(1)", offset: .95 },
      { transform: "none", opacity: 1, offset: 1 },
    ], { duration: ms, easing: "cubic-bezier(.2,.7,.25,1)", fill: "both" });
    tokens.forEach((token, i) => {
      token.animate([{ opacity: 0, transform: "scale(.7)" }, { opacity: 1, transform: "none" }], { delay: ms * .4 + Math.min(i * 18, 70), duration: ms * .16, fill: "forwards" });
    });
    chips.slice(0, 8).forEach((chip, i) => {
      const rect = chip.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const copy = chip.cloneNode(true);
      copy.classList.add("capture-chip");
      copy.setAttribute("aria-hidden", "true");
      copy.inert = true;
      Object.assign(copy.style, { left: `${rect.left}px`, top: `${rect.top}px`, width: `${rect.width}px`, height: `${rect.height}px` });
      document.body.append(copy); copies.push(copy);
      copy.animate([
        { transform: "none", opacity: .9 },
        { transform: `translate(${target.left + target.width / 2 - rect.left - rect.width / 2}px,${target.top + meetY - rect.top}px) scale(.55)`, opacity: 0 },
      ], { delay: ms * .22 + i * 12, duration: ms * .3, easing: "ease-in", fill: "both" });
    });
    await flight.finished;
    // Another capture may have reserved a row above this one during its flight.
    if (row.isConnected) {
      const live = row.getBoundingClientRect();
      const dx = live.left - target.left, dy = live.top - target.top;
      if (Math.abs(dx) > .5 || Math.abs(dy) > .5) {
        await ghost.animate([{ transform: "none" }, { transform: `translate(${dx}px,${dy}px)` }], { duration: duration("--tile-motion", 220), easing: "ease-out", fill: "forwards" }).finished;
      }
    }
  } catch {
    // A cancelled animation still reveals the saved row and removes every visual copy.
  } finally {
    ghost.remove(); copies.forEach((el) => el.remove());
    row.classList.remove("capture-reserved");
  }
}
