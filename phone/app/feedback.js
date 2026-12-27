// Toast and confirm popup.
import { els } from "./dom.js";

// ---- toast with optional action
// The fade time lives in style.css (--fade); code that waits for a fade reads it from there.
export const FADE_MS = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fade")) || 200;

let toastTimer;
let toastClear;
export function toast(message, action) {
  clearTimeout(toastTimer);
  clearTimeout(toastClear);
  els.toast.replaceChildren(document.createTextNode(message));
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "link";
    b.textContent = action.label;
    b.onclick = () => { action.run(); hideToast(); };
    els.toast.append(b);
  }
  els.toast.classList.add("on");
  toastTimer = setTimeout(hideToast, 6000);
}
// The toast fades out first; its content goes only after that.
function hideToast() {
  clearTimeout(toastTimer);
  els.toast.classList.remove("on");
  clearTimeout(toastClear);
  toastClear = setTimeout(() => els.toast.replaceChildren(), FADE_MS + 50);
}

// ---- confirm popup (no browser dialogs)
export function ask(text, yesLabel, noLabel = "Cancel", head = "", tone = "") {
  return new Promise((resolve) => {
    els.askHead.textContent = head;
    els.askHead.hidden = !head;
    els.askHead.className = tone || "title";
    els.askYes.classList.toggle("danger-act", tone === "danger"); // a heavier outline and a "!" mark: not colour alone
    els.askText.textContent = text;
    els.askText.style.whiteSpace = "pre-line";
    els.askYes.textContent = yesLabel;
    els.askNo.textContent = noLabel;
    els.askNo.hidden = noLabel === ""; // a plain message has one button
    els.ask.hidden = false;
    const end = (v) => { els.ask.hidden = true; els.askNo.hidden = false; els.askYes.classList.remove("danger-act"); els.askYes.onclick = els.askNo.onclick = null; resolve(v); };
    els.askYes.onclick = () => end(true);
    els.askNo.onclick = () => end(false);
  });
}
