// The task list.
import { moveTiles } from "../motion.js";
import { phoneIconSvg } from "../phone-icon.js";
import { briefRank, dueLabel } from "../snooze.js";
import * as sync from "../sync.js";
import { findTask } from "../task-edit.js";
import { sortItems } from "../views.js";
import { els } from "./dom.js";
import { FADE_MS } from "./feedback.js";
import { renderScope } from "./filters.js";
import { focusKey, renderFocus } from "./focus.js";
import { allItems, filter, filterActive, lapTasks, passes, sendable } from "./items.js";
import { richText } from "./richtext.js";
import { pcPartner, syncDocument } from "./send.js";
import { session } from "./session.js";
import { state } from "./store.js";

// ---- list: phone-made lines and entries from the laptop, one list
export const lingering = new Set();
export function linger(key) {
  lingering.add(key);
  setTimeout(() => { lingering.delete(key); render(); }, 1600);
}

// Updates the list in place: kept rows are patched (so their colours fade), new rows fade in,
// removed rows fade out and then close their space.
let firstRender = true;
function patchRow(old, fresh) {
  for (const c of ["done", "dropped", "editing"]) old.classList.toggle(c, fresh.classList.contains(c));
  for (const sel of [".dot", ".imp", ".when"]) {
    const o = old.querySelector(sel);
    const n = fresh.querySelector(sel);
    const changed = o.textContent !== n.textContent;
    o.className = n.className;
    o.textContent = n.textContent;
    if (changed && sel === ".when") { o.classList.remove("flash"); void o.offsetWidth; o.classList.add("flash"); }
  }
  old.querySelector(".box").textContent = fresh.querySelector(".box").textContent;
  const ot = old.querySelector(".text");
  const nt = fresh.querySelector(".text");
  if (ot.innerHTML !== nt.innerHTML) ot.replaceChildren(...nt.childNodes);
}

function leave(li) {
  li.style.height = li.offsetHeight + "px"; // a fixed height lets the space close smoothly
  void li.offsetHeight;
  li.classList.add("leaving");
  setTimeout(() => li.remove(), FADE_MS * 2 + 60);
}

function syncList(rows) {
  const before = new Map([...els.list.children].map((li) => [li, li.getBoundingClientRect()]));
  const prev = new Map();
  for (const li of els.list.children) if (!li.classList.contains("leaving")) prev.set(li.dataset.key, li);
  const keep = new Set();
  const ordered = rows.map((fresh) => {
    const key = fresh.dataset.key;
    keep.add(key);
    const old = prev.get(key);
    if (!old) {
      if (!firstRender) fresh.classList.add("entering");
      return fresh;
    }
    patchRow(old, fresh);
    return old;
  });
  for (const [key, li] of prev) if (!keep.has(key)) leave(li);
  let cur = els.list.firstElementChild;
  for (const li of ordered) {
    while (cur && cur.classList.contains("leaving")) cur = cur.nextElementSibling;
    if (cur === li) cur = cur.nextElementSibling;
    else els.list.insertBefore(li, cur);
  }
  moveTiles(before);
  firstRender = false;
}

export function render() {
  if (session.editingLap && !state.laptop.entries.some((e) => String(e.id) === session.editingLap)) { session.editingLap = null; els.field.value = ""; }
  const sent = new Set(state.sent);
  const now = Math.floor(Date.now() / 1000);
  const items = allItems();
  const shown = sortItems(items.filter((it) => session.captureTop.includes(it.kind + ":" + it.id) || passes(it)), filter.status === "brief" ? "default" : state.settings.sort);
  // Open entries first, ticked ones below (only matters for "All").
  const rank = (x) => Number((x.done || x.dropped) && !lingering.has(x.kind + ":" + x.id)); // a row that just finished keeps its place
  shown.sort((x, y) => {
    const a = session.captureTop.indexOf(x.kind + ":" + x.id), b = session.captureTop.indexOf(y.kind + ":" + y.id);
    return a >= 0 || b >= 0 ? (a < 0 ? Infinity : a) - (b < 0 ? Infinity : b) : rank(x) - rank(y);
  });
  // The brief lists what needs you today first, then what is coming up, then what has been sitting untouched.
  if (filter.status === "brief") shown.sort((x, y) => (x.brief === null ? 9 : briefRank(x.brief)) - (y.brief === null ? 9 : briefRank(y.brief)));
  const rows = shown.map((it) => {
      const li = document.createElement("li");
      li.dataset.kind = it.kind;
      li.dataset.id = it.id;
      li.dataset.key = it.kind + ":" + it.id;
      const editingThis = (it.kind === "own" && it.id === session.editingId) || (it.kind === "laptop" && it.id === session.editingLap);
      li.className = (it.done ? "done " : "") + (it.dropped ? "dropped " : "") + (editingThis ? "editing" : "");
      // Status dot: none while Open (the slot stays), blue Waiting, green Done, grey Dropped.
      const dot = document.createElement("span");
      dot.className = "dot" + (it.dropped ? " dropped" : it.done ? " done" : it.waiting ? " waiting" : "");
      const box = document.createElement("span");
      box.className = "box";
      box.textContent = it.done ? "✓" : "";
      const text = document.createElement("span");
      text.className = "text";
      // Important: a big "!" between the box and the text, in the gap the row already has (no width of its own).
      const imp = document.createElement("span");
      imp.className = "imp" + (it.important ? " on" : "");
      imp.textContent = it.important ? "!" : "";
      if (it.important) imp.setAttribute("aria-label", "Important");
      text.append(...richText(it.text, true, true));
      if (session.popId && it.kind === "own" && it.id === session.popId) {
        for (const t of text.querySelectorAll(".tok")) {
          t.classList.add("pop");
          t.addEventListener("animationend", () => t.classList.remove("pop"), { once: true });
        }
      }
      // A small line under the text only when there is something to say: where a PC task comes from, sent, a note.
      const briefLabel = filter.status === "brief" && it.brief !== null ? ["Needs you today", "Coming up", "Untouched", "Added today"][it.brief] : "";
      const info = [briefLabel, it.kind === "laptop" ? "PC" : sent.has(it.id) ? "sent" : "", state.notes[it.kind + ":" + it.id] ? "description" : ""].filter(Boolean).join(" · ");
      if (info) {
        const meta = document.createElement("span");
        meta.className = "time";
        meta.textContent = info;
        text.append(meta);
      }
      const due = dueLabel(it.when, now);
      const when = document.createElement("span");
      when.className = "when" + (due.late && !it.done ? " late" : "");
      when.textContent = it.done ? "" : due.text;
      const mark = pcPartner() ? markFor(it) : undefined;
      if (mark !== undefined) li.append(dot, box, imp, mark, text, when); else li.append(dot, box, imp, text, when);
      if (it.kind === "laptop") {
        const more = document.createElement("button");
        more.type = "button";
        more.className = "more";
        more.textContent = "⋯";
        more.setAttribute("aria-label", "Waiting, important, snooze");
        li.append(more);
      }
      return li;
  });
  syncList(rows);
  renderScope(items);
  els.fMore.classList.toggle("active", filterActive());
  els.empty.hidden = shown.length > 0;
  els.empty.textContent = items.length === 0
    ? "Nothing here. Type a line below, or tap Get from PC."
    : "Nothing matches this filter.";
  const toSend = sendable().length + lapTasks().length;
  // A PC that speaks the sync message is always worth a Send: every transfer is complete on its own and tells it what we hold.
  els.send.disabled = toSend === 0 && !pcPartner();
  els.send.textContent = toSend && !pcPartner() ? `Send to PC (${toSend})` : "Send to PC";
  const pendingSent = state.lines.filter((l) => sent.has(l.id)).length + state.sentTasks.filter((t) => state.laptop.entries.some((e) => e.id === t.id)).length;
  // One chip above the input line: "Sent: did it work?" while lines wait for confirmation, else "Undo send" while confirmed lines can come back.
  const dropped = state.dropped.length;
  els.clearSent.disabled = pendingSent === 0 && dropped === 0;
  els.clearSent.textContent = pendingSent ? `Sent (${pendingSent}): did it work?` : dropped ? `Undo send (${dropped})` : "Nothing sent";
  const editing = session.editingId || session.editingLap;
  els.label.textContent = session.editingLap ? "Editing a task" : "Editing a line";
  els.label.parentElement.hidden = !editing; // the "New line" caption is gone; the row shows only while editing
  els.cancel.disabled = !editing;
  els.save.textContent = editing ? "Save" : "Add";
  if (focusKey) renderFocus();
}

// The phone mark of a list row: a fixed slot between the box and the text once a PC is known (empty for tasks that are
// not on the PC), so every row's text starts at the same place. Laptop entries are the PC's own list: no mark.
function markFor(it) {
  const slot = document.createElement("span");
  slot.className = "phone-slot";
  const task = it.kind === "own" ? findTask(state.tasks, it.kind + ":" + it.id) : null;
  const st = task ? sync.phoneMark(syncDocument(), pcPartner().id, task) : null;
  if (st) {
    slot.classList.add(st);
    slot.innerHTML = phoneIconSvg(st);
  }
  return slot;
}
