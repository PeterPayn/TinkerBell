// The little joy on Done.
import { els } from "./dom.js";
import { Haptics } from "./platform.js";
import { state } from "./store.js";
import { brief } from "./util.js";

// ---- a little joy: sparks from the box, a glow on the row, a friendly word, a short buzz. Settings can turn it off.
const DONE_WORDS = ["Done. Nice one!", "Crossed off.", "One less to carry.", "Well done!", "Look at you go."];
let lastWord = -1;
export function doneMessage(text) {
  if (!state.settings.celebrate) return `Marked done: ${brief(text)}`;
  let i;
  do { i = Math.floor(Math.random() * DONE_WORDS.length); } while (i === lastWord);
  lastWord = i;
  return `${DONE_WORDS[i]} ${brief(text)}`;
}

export function buzz(ms) {
  if (!state.settings.vibrate) return;
  if (Haptics) Haptics.impact({ style: ms > 15 ? "MEDIUM" : "LIGHT" }).catch(() => {});
  else navigator.vibrate?.(ms);
}

export function cheer(key) {
  buzz(18);
  if (!state.settings.celebrate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const li = els.list.querySelector(`li[data-key="${key}"]`);
  const box = li?.querySelector(".box");
  if (!li || !box) return;
  li.classList.remove("cheer");
  void li.offsetWidth;
  li.classList.add("cheer");
  setTimeout(() => li.classList.remove("cheer"), 1000);
  const burst = document.createElement("span");
  burst.className = "burst";
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 2 * Math.PI + Math.random() * 0.5;
    const r = 26 + Math.random() * 22;
    const sp = document.createElement("span");
    sp.className = "spark";
    sp.style.setProperty("--x", `${Math.cos(a) * r}px`);
    sp.style.setProperty("--y", `${Math.sin(a) * r}px`);
    burst.append(sp);
  }
  box.append(burst);
  setTimeout(() => burst.remove(), 800);
}
