// The focus view: one task, big.
import { localToday } from "../compose.js";
import { phoneIconSvg } from "../phone-icon.js";
import { briefRank, dueLabel } from "../snooze.js";
import * as sync from "../sync.js";
import { findTask, titlePatch } from "../task-edit.js";
import { renderAttachments } from "./attachments.js";
import { $, els } from "./dom.js";
import { toast } from "./feedback.js";
import { editChip, renderTaskFields, saveTaskPatch } from "./fields.js";
import { allItems, filter } from "./items.js";
import { render } from "./list.js";
import { change, openActions } from "./pc-actions.js";
import { richText } from "./richtext.js";
import { pcPartner, syncDocument } from "./send.js";
import { persist, state } from "./store.js";
import { removeLine } from "./swipe.js";
import { dropOwn } from "./task-actions.js";
import { brief, clean } from "./util.js";

// ---- focus view: one task, big, with its actions, tags and notes
export let focusKey = null; // "own:<id>" or "laptop:<id>"

function focusItem() {
  return focusKey ? allItems().find((it) => it.kind + ":" + it.id === focusKey) || null : null;
}

export function openFocus(kind, id) {
  focusKey = kind + ":" + id;
  els.fcNote.value = state.notes[focusKey] || "";
  els.fcTag.value = "";
  const t=findTask(state.tasks,focusKey);
  const next=new Date(); do {next.setDate(next.getDate()+1);} while([0,6].includes(next.getDay()));
  $('fc-calendar-date').value=t?.due_date ?? (t?.follow_up_at ? localToday(new Date(t.follow_up_at*1000)) : localToday(next));
  renderFocus();
  if (!focusKey) return;
  els.focus.querySelector(".card").scrollTop = 0;
  els.focus.hidden = false;
}

export function closeFocus() {
  focusKey = null;
  els.focus.hidden = true;
  els.fcNote.blur();
}

export function renderFocus() {
  const it = focusItem();
  if (!it) { closeFocus(); return; }
  const own = it.kind === "own";
  const closed = it.dropped; // deleted tasks must be restored before editing
  const now = Math.floor(Date.now() / 1000);
  els.fcSource.textContent = own ? "Made on this phone" : "From the PC";
  const bang = document.createElement("span");
  bang.className = "imp on";
  bang.textContent = "!";
  bang.setAttribute("aria-label", "Important");
  if (!els.fcText.querySelector("textarea")) els.fcText.replaceChildren(...(it.important ? [bang] : []), ...richText(it.text, true));
  const due = dueLabel(it.when, now);
  els.fcMeta.textContent = [it.dropped ? "Deleted" : it.done ? "Done" : it.waiting ? "Waiting" : "Open", !it.done && it.when ? due.text : ""].filter(Boolean).join(" · ");
  const cur = it.dropped ? "dropped" : it.done ? "done" : it.waiting ? "waiting" : "open";
  for (const b of els.fcStatus.querySelectorAll("button")) b.classList.toggle("on", b.dataset.st === cur);
  els.fcRestore.hidden = !(it.done || it.dropped);
  els.fcRow1.hidden = closed;
  els.fcRow2.hidden = own || closed;
  els.fcDelete.hidden = !own;
  els.fcNext.hidden = !(filter.status === "brief" && it.brief !== null);
  els.fcImp.textContent = "Important";
  els.fcImp.setAttribute("aria-pressed", String(it.important));
  els.fcImp.classList.toggle("on", it.important);
  const task = findTask(state.tasks, focusKey);
  if (!task) return;
  renderKeepMine(task);
  els.fcTags.replaceChildren(...task.tags.map((name) => editChip(name, () => saveTaskPatch({ tags: task.tags.filter((n) => n !== name) }, 'Tag removed'))));
  if (document.activeElement !== els.fcNote) els.fcNote.value = task.description;
  renderAttachments(task, it);
  renderTaskFields(task);
}

// "Keep my changes on this phone" (owner rule, 2026-12-21): the task stays one task, the PC's changes still arrive,
// the phone's own never go to the PC. Shown for tasks the PC knows or will know; off when there is no PC yet.
function renderKeepMine(task) {
  const pc = pcPartner();
  const link = pc ? state.syncEngine?.partners?.[pc.id]?.links?.[task.uid] : null;
  const shown = !!pc && (!!link || task.origin === "phone");
  els.fcKeep.hidden = !shown;
  if (!shown) return;
  const on = !!link?.mine;
  els.fcKeep.classList.toggle("on", on);
  els.fcKeep.setAttribute("aria-pressed", String(on));
  els.fcKeep.innerHTML = phoneIconSvg(on ? "to_phone" : link ? "both" : "pending", 1.4);
}

// One status row for every task: Open, Waiting, Done, Dropped. The lit one is the current status.
function setStatusOf(it, st) {
  const cur = it.dropped ? "dropped" : it.done ? "done" : it.waiting ? "waiting" : "open";
  if (st === cur) return;
  if (st === 'dropped') {
    if (it.kind === 'own') { closeFocus(); dropOwn(it.id); }
    else { const e=state.laptop.entries.find((v)=>String(v.id)===it.id); change(e,'status','dropped',`Deleted: ${brief(it.text)}`); }
    return;
  }
  const t=findTask(state.tasks,focusKey); if(!t) return;
  if(!saveTaskPatch({status:st}, 'Status changed')) return;
  if(st==='done') closeFocus();

}

// The title edits in place: tap it (or Edit text), type, Enter or tap away to keep, Escape to cancel.
function editTitle() {
  const it = focusItem();
  if (!it || it.dropped || els.fcText.querySelector("textarea")) return;
  const raw = findTask(state.tasks, focusKey)?.text;
  if (raw === undefined) return;
  const box = document.createElement("textarea");
  box.className = "fc-title-edit";
  box.value = raw;
  box.rows = 2;
  box.enterKeyHint = "done";
  box.setAttribute("aria-label", "Task title");
  let finished = false;
  const finish = (keep) => {
    if (finished) return;
    finished = true;
    const text = clean(box.value);
    if (keep && text && text !== raw) {
      if (!saveTaskPatch(titlePatch(text, localToday(), findTask(state.tasks, focusKey)), 'Title changed')) { finished=false; box.focus(); return; }
    }
    if (finished) { box.remove(); renderFocus(); }
  };
  box.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
    else if (ev.key === "Escape") finish(false);
  });
  box.addEventListener("blur", () => finish(true));
  els.fcText.replaceChildren(box);
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}

export function initFocus1() {
  els.fcKeep.addEventListener("click", () => {
    const pc = pcPartner();
    const task = findTask(state.tasks, focusKey);
    if (!pc || !task) return;
    const link = state.syncEngine?.partners?.[pc.id]?.links?.[task.uid];
    sync.setKeepMine(syncDocument(), pc.id, task, !link?.mine);
    persist();
    renderFocus();
  });
}

export function initFocus2() {
  els.fcRestore.addEventListener("click", () => { const it = focusItem(); if (it) setStatusOf(it, "open"); });
  els.fcStatus.addEventListener("click", (ev) => {
    const b = ev.target.closest("button[data-st]");
    const it = focusItem();
    if (b && it) setStatusOf(it, b.dataset.st);
  });
  els.fcText.addEventListener("click", editTitle);
  els.fcEdit.addEventListener("click", editTitle);

  els.fcImp.addEventListener('click', () => {const t=findTask(state.tasks,focusKey);if(t) saveTaskPatch({important:!t.important}, t.important ? 'Importance removed' : 'Marked important');});

  els.fcMore.addEventListener("click", () => {
    const it = focusItem();
    if (it?.kind === "laptop") openActions(it.id);
  });

  // Brief triage: "Reviewed, next" takes the entry out of today's brief and opens the next one (same as the PC's Next).
  els.fcNext.addEventListener("click", () => {
    const key = focusKey;
    if (!key) return;
    const order = allItems().filter((it) => it.brief !== null).sort((x, y) => briefRank(x.brief) - briefRank(y.brief)).map((it) => it.kind + ":" + it.id);
    const i = order.indexOf(key);
    const others = order.filter((k) => k !== key);
    const nextKey = others[i] ?? others[i - 1] ?? null;
    (state.briefSeen ??= {})[key] = Math.floor(Date.now() / 1000);
    persist();
    if (nextKey) {
      const [kind, ...id] = nextKey.split(":");
      openFocus(kind, id.join(":"));
    } else {
      closeFocus();
      toast("Brief done. Nothing left for today.");
    }
    render();
  });
  els.fcDelete.addEventListener("click", () => {
    const it = focusItem();
    if (it?.kind !== "own") return;
    closeFocus();
    removeLine(it.id);
  });

  els.fcBack.addEventListener("click", closeFocus);
}
