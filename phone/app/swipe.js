// Tap and swipe on list rows.
import { els } from "./dom.js";
import { toast } from "./feedback.js";
import { openFocus } from "./focus.js";
import { render } from "./list.js";
import { openActions } from "./pc-actions.js";
import { session } from "./session.js";
import { persist, state } from "./store.js";
import { dropLaptop, dropOwn, slideOut, toggleLaptop, toggleOwn } from "./task-actions.js";
import { brief } from "./util.js";

// ---- tap opens the task, swipe right = done, swipe left = drop
let drag = null;
function endDrag(cancelled) {
  if (!drag) return;
  const { li, dx, moved, box, more } = drag;
  drag = null;
  li.classList.remove("dragging", "swipe-ready", "drop-ready", "swipe-right", "swipe-left");
  li.style.transform = "";
  if (cancelled) return;
  const own = li.dataset.kind === "own";
  const closedRow = li.classList.contains("done") || li.classList.contains("dropped");
  if (!moved) {
    // The box ticks; any other tap opens the task (focus view).
    if (more) openActions(li.dataset.id);
    else if (box && !li.classList.contains("dropped")) (own ? toggleOwn : toggleLaptop)(li.dataset.id);
    else openFocus(li.dataset.kind, li.dataset.id);
  } else if (dx < -90 && !closedRow) {
    // Swipe left drops: the row slides away, Undo is offered.
    li.style.transform = `translateX(${dx}px)`;
    void li.offsetWidth;
    slideOut(li);
    if (own) dropOwn(li.dataset.id);
    else dropLaptop(li.dataset.id);
  } else if (dx > 90 && !closedRow) {
    if (own) toggleOwn(li.dataset.id);
    else toggleLaptop(li.dataset.id);
  }
}

export function removeLine(id) {
  const i = state.lines.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [gone] = state.lines.splice(i, 1);
  if (session.editingId === id) { session.editingId = null; els.field.value = ""; }
  persist();
  render();
  toast(`Deleted: ${brief(gone.text)}`, {
    label: "Undo",
    run: () => { state.lines.splice(Math.min(i, state.lines.length), 0, gone); persist(); render(); },
  });
}

export function initSwipe() {
  els.list.addEventListener("pointerdown", (e) => {
    const li = e.target.closest("li");
    if (!li) return;
    drag = { li, x: e.clientX, y: e.clientY, dx: 0, moved: false, box: !!e.target.closest(".box"), more: !!e.target.closest(".more") };
  });
  els.list.addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (!drag.moved && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
    if (Math.abs(dx) > 8) {
      drag.moved = true;
      drag.dx = dx;
      const li = drag.li;
      const closedRow = li.classList.contains("done") || li.classList.contains("dropped");
      li.classList.add("dragging");
      li.classList.toggle("swipe-right", dx > 12 && !closedRow);
      li.classList.toggle("swipe-left", dx < -12 && !closedRow);
      li.classList.toggle("swipe-ready", dx > 90 && !closedRow);
      li.classList.toggle("drop-ready", dx < -90 && !closedRow);
      li.style.transform = `translateX(${drag.dx}px)`;
    }
  });
  els.list.addEventListener("pointerup", () => endDrag(false));
  els.list.addEventListener("pointercancel", () => endDrag(true));
}
