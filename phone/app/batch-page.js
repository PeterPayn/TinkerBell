// LLM batch page.
import { batchLines, batchPrompt, fixPrompt, readBatch as readPaste } from "../batch.js";
import { dueWord, localToday } from "../compose.js";
import { chip, has, lc, markOf, poolOf, shortDate } from "./composer.js";
import { els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { filter } from "./items.js";
import { render } from "./list.js";
import { nameColor } from "./richtext.js";
import { persist, state } from "./store.js";
import { newId, plural } from "./util.js";

// ---- LLM batch (LB3): paste an LLM's answer, many lines at once. Off the main screen: Settings -> LLM batch.
// The reader and the prompts are phone/batch.js, shared with the PC. Nothing from the app goes into the prompt.
// The chips are for this paste only. Lines are plain phone lines with fresh ids, so the QR sync treats them like typed
// ones; the duplicate keys (state.batchKeys) never leave the phone.
const bchips = { tags: [], persons: [], due: "", important: false, private: false };
let bRead = { items: [], problems: [], fresh: 0, seen: 0 };

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement("textarea"); // a plain page without clipboard access
    t.value = text;
    t.style.cssText = "position:fixed;opacity:0";
    document.body.append(t);
    t.select();
    try { document.execCommand("copy"); } catch {}
    t.remove();
  }
  toast(done);
}

function renderBatchChips() {
  const grid = (el, kind) => {
    const mark = markOf(kind);
    const names = poolOf(kind);
    el.replaceChildren(...names.map((n) => {
      const on = has(bchips[kind], n);
      const b = chip(n, { on, color: nameColor(mark, n) });
      b.setAttribute("aria-pressed", String(on));
      b.addEventListener("click", () => {
        const i = bchips[kind].findIndex((x) => lc(x) === lc(n));
        if (i >= 0) bchips[kind].splice(i, 1); else bchips[kind].push(n);
        renderBatchChips();
      });
      return b;
    }));
  };
  grid(els.bTags, "tags");
  grid(els.bPeople, "persons");
  const flag = (label, on, flip) => { const b = chip(label, { on, cls: "smart" }); b.addEventListener("click", () => { flip(); renderBatchChips(); }); return b; };
  els.bSmart.replaceChildren(
    flag("★ Important", bchips.important, () => { bchips.important = !bchips.important; }),
    flag("Private", bchips.private, () => { bchips.private = !bchips.private; }),
  );
  const pick = (label, val) => { const b = chip(label, { on: bchips.due === val, cls: "pick" }); b.addEventListener("click", () => { bchips.due = bchips.due === val ? "" : val; renderBatchChips(); }); return b; };
  const custom = /^\d{4}-/.test(bchips.due);
  const date = document.createElement("label");
  date.className = "cchip pick" + (custom ? " on" : "");
  const txt = document.createElement("span");
  txt.textContent = custom ? shortDate(bchips.due) : "Date";
  const inp = document.createElement("input");
  inp.type = "date";
  inp.value = custom ? bchips.due : "";
  inp.setAttribute("aria-label", "Pick a due date for every entry");
  inp.addEventListener("change", () => { bchips.due = inp.value ? dueWord(inp.value) : ""; renderBatchChips(); });
  date.append(txt, inp);
  els.bDue.replaceChildren(pick("Today", "today"), pick("Tomorrow", "tomorrow"), pick("Monday", "mon"), date);
}

// Read the box without writing anything: entries, lines that failed, and how many are on the phone already.
// bKept: the failed lines of the batch just added; they stay (with a message) until the next paste.
let bKept = [];
let bDone = "";
function readBatch() {
  const text = els.bPaste.value;
  const parsed = readPaste(text, localToday()); // same reader as the PC, with the due and repeat words checked
  const known = new Set(Object.keys(state.batchKeys));
  const made = batchLines(parsed.items, {}, known, poolOf("tags", true));
  const problems = text.trim() ? parsed.problems : bKept;
  bRead = { items: parsed.items, problems, fresh: made.lines.length, seen: made.skipped };
  const bits = [];
  if (!text.trim()) bits.push(bDone || "Paste the answer above.");
  else {
    bits.push(plural(bRead.fresh, "new entry", "new entries"));
    if (bRead.seen) bits.push(`${bRead.seen} already here`);
    if (bRead.problems.length) bits.push(bRead.problems.length + " not understood");
  }
  els.bInfo.textContent = bits.join(", ") + (bits.length > 1 || bRead.fresh ? "." : "");
  els.bAdd.disabled = bRead.fresh === 0;
  els.bAdd.textContent = bRead.fresh ? `Add ${plural(bRead.fresh, "entry", "entries")}` : "Add entries";
  const last = lastBatch();
  els.bUndo.hidden = !last;
  if (last) els.bUndo.textContent = `Undo last batch (${last.ids.length}, ${new Date(last.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })})`;
  els.bProblemsBtn.hidden = bRead.problems.length === 0;
  if (!bRead.problems.length) els.bProblems.hidden = true;
  els.bProblemsList.replaceChildren(...bRead.problems.map((p) => {
    const li = document.createElement("li");
    li.textContent = p.raw;
    const why = document.createElement("small");
    why.textContent = p.reason;
    li.append(why);
    return li;
  }));
}
function openBatch() {
  bchips.tags = []; bchips.persons = []; bchips.due = ""; bchips.important = false; bchips.private = false;
  els.bPaste.value = "";
  els.bWish.value = "";
  els.bProblems.hidden = true; // the failed lines (bKept) stay until the next paste or Clear list
  renderBatchChips();
  readBatch();
  els.batch.hidden = false;
}
async function addBatch() {
  const chips = { tags: bchips.tags, persons: bchips.persons, due: bchips.due, important: bchips.important, isPrivate: bchips.private, today: localToday() };
  const { lines, skipped } = batchLines(bRead.items, chips, new Set(Object.keys(state.batchKeys)), poolOf("tags", true));
  if (!lines.length) { readBatch(); return; }
  if (!(await ask(`Add ${plural(lines.length, "entry", "entries")} to this phone?`, `Add ${plural(lines.length, "entry", "entries")}`, "Cancel", "Add to this phone"))) return;
  const now = Date.now();
  const ids = [];
  lines.forEach((l, i) => {
    const id = newId();
    ids.push(id);
    state.lines.push({ id, text: l.text, created: now - i, done: null }); // the first entry of the paste is on top
    if (l.description) state.notes["own:" + id] = l.description; // the stored name for descriptions is "notes"
    state.batchKeys[l.key] = id;
  });
  if (filter.status === "done") filter.status = "open"; // the new lines have to be visible
  state.batchLog = [...state.batchLog, { at: now, ids }].slice(-5);
  persist();
  render();
  // The screen stays: the lines that made no entry can still be shown and fixed (Copy fix prompt).
  bKept = bRead.problems;
  const failed = bKept.length;
  bDone = `Added ${plural(lines.length, "entry", "entries")}${skipped ? `, ${skipped} already here` : ""}${failed ? `, ${plural(failed, "line")} not read` : ""}.`;
  els.bPaste.value = "";
  readBatch();
  toast(`Added ${plural(lines.length, "entry", "entries")}${skipped ? `, ${skipped} already here` : ""}.`, { label: "Undo", run: () => undoBatch(ids) });
}
// Undo takes the whole batch back: the lines (never sent yet), their descriptions and their duplicate keys.
function undoBatch(ids) {
  const gone = new Set(ids);
  state.lines = state.lines.filter((l) => !gone.has(l.id));
  for (const id of ids) delete state.notes["own:" + id];
  for (const [k, id] of Object.entries(state.batchKeys)) if (gone.has(id)) delete state.batchKeys[k];
  state.batchLog = state.batchLog.map((b) => ({ at: b.at, ids: b.ids.filter((id) => !gone.has(id)) })).filter((b) => b.ids.length);
  persist();
  render();
  if (!els.batch.hidden) { bDone = ""; readBatch(); }
}
// The newest batch that still has lines here, or null: shown as "Undo last batch" on this screen.
function lastBatch() {
  const here = new Set(state.lines.map((l) => l.id));
  for (let i = state.batchLog.length - 1; i >= 0; i--) {
    const ids = state.batchLog[i].ids.filter((id) => here.has(id));
    if (ids.length) return { at: state.batchLog[i].at, ids };
  }
  return null;
}
async function undoLastBatch() {
  const last = lastBatch();
  if (!last) return;
  if (!(await ask(`Remove the ${plural(last.ids.length, "entry", "entries")} of the batch from ${new Date(last.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}? Lines you already deleted stay as they are.`, `Remove ${plural(last.ids.length, "entry", "entries")}`, "Cancel", "Remove the last batch?", "danger"))) return;
  undoBatch(last.ids);
  toast(`Removed ${plural(last.ids.length, "entry", "entries")}.`);
}
// The pasted answer is the form's work: leaving with it unadded asks first. (The wishes only feed the prompt that Copy prompt already took.)
export async function leaveBatch() {
  if (els.batch.hidden) return;
  if (els.bPaste.value.trim() && !(await ask("What you pasted here has not been added.", "Leave without adding", "Keep editing", "Leave this page?", "danger"))) return;
  els.batch.hidden = true;
}

export function initBatchPage() {
  els.stBatch.addEventListener("click", openBatch);
  els.bBack.addEventListener("click", leaveBatch);
  els.bCopy.addEventListener("click", () => copyText(batchPrompt(els.bWish.value), "Prompt copied. Give it to the LLM with your material."));
  els.bPaste.addEventListener("input", () => { bKept = []; bDone = ""; readBatch(); });
  els.bAdd.addEventListener("click", addBatch);
  els.bUndo.addEventListener("click", undoLastBatch);
  els.bClear.addEventListener("click", () => { bKept = []; bDone = ""; els.bProblems.hidden = true; readBatch(); });
  els.bProblemsBtn.addEventListener("click", () => { els.bProblems.hidden = !els.bProblems.hidden; });
  els.bFix.addEventListener("click", () => copyText(fixPrompt(bRead.problems), "Fix prompt copied. Give it to the LLM."));
}
