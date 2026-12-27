// Done, delete and bring back, from the list.
import { renderSuggest } from "./composer.js";
import { els } from "./dom.js";
import { FADE_MS, toast } from "./feedback.js";
import { buzz, cheer, doneMessage } from "./joy.js";
import { linger, render } from "./list.js";
import { change } from "./pc-actions.js";
import { session } from "./session.js";
import { persist, state } from "./store.js";
import { brief } from "./util.js";

// Tick or untick. A change after sending means the laptop has to hear it again.
export function toggleOwn(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l || l.drop) return;
  l.done = l.done ? null : Date.now();
  l.at = Date.now();
  if (l.done && session.editingId === id) { session.editingId = null; els.field.value = ""; }
  state.sent = state.sent.filter((s) => s !== id);
  persist();
  if (l.done) finish("own:" + id, () => toggleOwn(id), doneMessage(l.text));
  render();
  renderSuggest();
  if (l.done) cheer("own:" + id);
}

// A finished row stays visible for a moment (struck through), with an Undo; then it fades out.
function finish(key, undo, message = "Marked done.") {
  linger(key);
  toast(message, { label: "Undo", run: undo });
}

export function toggleLaptop(id) {
  const e = state.laptop.entries.find((x) => String(x.id) === id);
  if (!e || e.status === "dropped") return;
  e.done = !e.done;
  e.at = Date.now();
  persist();
  if (e.done) finish("laptop:" + id, () => toggleLaptop(id), doneMessage(e.text));
  render();
  if (e.done) cheer("laptop:" + id);
}

// ---- drop: "I will not do this". The row goes grey and can be brought back. A phone line never goes to the laptop; a PC task is closed there.
export function slideOut(li) {
  li.classList.add("slide-out");
  li.style.transform = "translateX(-110%)";
  // A row that stays in this view (All, Dropped) comes back grey; a row that leaves is removed by render().
  setTimeout(() => { li.classList.remove("slide-out"); li.style.transform = ""; }, FADE_MS * 3);
}

export function dropOwn(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l || l.done || l.drop) return;
  l.drop = Date.now();
  l.at = l.drop;
  if (session.editingId === id) { session.editingId = null; els.field.value = ""; }
  persist();
  buzz(10);
  render();
  renderSuggest();
  toast(`Deleted: ${brief(l.text)}`, { label: "Undo", run: () => reopenOwn(id) });
}

function reopenOwn(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l) return;
  l.drop = null;
  l.at = Date.now();
  persist();
  render();
}

export function dropLaptop(id) {
  const e = state.laptop.entries.find((x) => String(x.id) === id);
  if (!e || e.done || e.status === "dropped") return;
  const was = e.status;
  buzz(10);
  change(e, "status", "dropped");
  toast(`Deleted: ${brief(e.text)}`, { label: "Undo", run: () => change(e, "status", was) });
}
