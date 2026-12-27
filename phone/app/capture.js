// The input line: add and edit.
import { systemWord, withTokens } from "../compose.js";
import { captureCard, finishMs } from "../motion.js";
import { canCompose, casing, cels, closeCompose, has, poolOf, popSheet, renderCompose, renderMirror, renderSuggest } from "./composer.js";
import { els } from "./dom.js";
import { filter, scopeAdd } from "./items.js";
import { render } from "./list.js";
import { session } from "./session.js";
import { persist, state } from "./store.js";
import { clean, newId } from "./util.js";

function startEdit(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l) return;
  session.editingId = id;
  closeCompose();
  els.field.value = session.editFrom = l.text;
  render();
  els.field.focus();
  renderSuggest();
}

export function stopEdit() {
  session.editingId = null;
  session.editingLap = null;
  els.field.value = "";
  render();
  renderSuggest();
}

// Enter finishes a word being typed the way a space does (owner rule, 2026-11-25): an existing tag, person or system
// word lights its chip and the entry saves a beat later; a brand-new word only finishes (the second Enter saves).
let finishing = false;

// ---- own line text: an edited line keeps its id; the laptop sees the newer change by its time stamp
function setOwnText(l, text) {
  l.text = text;
  l.at = Date.now();
}

export function initCapture() {
  els.form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (finishing) return;
    const open = !session.editingLap && canCompose() ? /(?:^|\s)([#+])([^\s#+]+)$/.exec(els.field.value) : null;
    if (open) {
      const kind = open[1] === "#" ? "tags" : "persons";
      const known = (open[1] === "#" && systemWord(open[2])) || has(poolOf(kind, true), open[2]);
      els.field.value += " ";
      renderMirror(); renderCompose(); renderSuggest();
      if (!known) return;
      finishing = true;
      setTimeout(() => { finishing = false; els.form.requestSubmit(); }, finishMs());
      return;
    }
    const origin = els.field.getBoundingClientRect();
    let addedId = null;
    const typed = clean(els.field.value);
    if (!typed) return;
    const text = session.editingLap ? typed : casing(typed);
    if (session.editingLap) {
      const e = state.laptop.entries.find((x) => String(x.id) === session.editingLap);
      const prev = e ? { text: e.text, at: e.at } : null;
      if (e && e.text !== text) {
        e.text = text;
        e.at = Date.now();
      }
      if (!persist()) { if (e && prev) Object.assign(e, prev); return; } // the text stays in the box, the edit stays open
      session.editingLap = null;
      els.field.value = "";
      render();
      renderSuggest();
      return;
    }
    let undoSave = null; // takes the change back when the write fails, so the text can stay in the box
    if (session.editingId) {
      const l = state.lines.find((x) => x.id === session.editingId);
      if (l) {
        const prev = { text: l.text, at: l.at };
        undoSave = () => Object.assign(l, prev);
        setOwnText(l, text);
      }
    } else {
      // The sheet's tags, people and due day join the typed text; a typed tag counts once.
      const id = newId();
      state.lines.push({ id, text: withTokens(text, { tags: scopeAdd("tags", state.compose.tags), persons: scopeAdd("persons", state.compose.persons), due: session.composeDue, important: session.composeImportant, isPrivate: state.compose.private }), created: Date.now(), done: null });
      session.popId = id;
      addedId = id;
      session.captureTop.unshift("own:" + id);
      if (filter.status === "done") filter.status = "open"; // the new line has to be visible
      undoSave = () => { state.lines = state.lines.filter((x) => x.id !== id); session.captureTop.shift(); session.popId = null; };
    }
    if (!persist()) { undoSave?.(); render(); return; } // a failed write keeps what was typed and says so
    session.editingId = null;
    els.field.value = "";
    if (addedId) els.list.parentElement.scrollTop = 0;
    render();
    if (addedId) {
      const row = [...els.list.children].find((li) => li.dataset.key === "own:" + addedId);
      if (row) void captureCard(row, origin, [...cels.compose.querySelectorAll(".cchip.on")]);
    }
    if (session.popId) {
      session.popId = null;
      popSheet();
      session.composeDue = ""; // a due day and Important are for one line only
      session.composeImportant = false;
      setTimeout(() => { session.order = { tags: [], persons: [] }; session.lastSig = ""; renderCompose(); }, 450); // what was just used moves to the front
    }
    renderSuggest();
    els.field.focus(); // stay open for the next line
  });

  els.cancel.addEventListener("click", stopEdit);
}
