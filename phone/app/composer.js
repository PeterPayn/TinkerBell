// Type-ahead, entry sheet and typed-word pills above the input line.
import { completedNames, dueWord, isTopic, namesIn, selectedNames, usable } from "../compose.js";
import { infoStore } from "../lists.js";
import { moveTiles } from "../motion.js";
import { $, els } from "./dom.js";
import { render } from "./list.js";
import { nameColor } from "./richtext.js";
import { session } from "./session.js";
import { persist, state } from "./store.js";
import { plural } from "./util.js";

// ---- type-ahead: the laptop's tag and person names
function lastToken() {
  const v = els.field.value;
  const m = /(^|\s)([#+])([^\s#+]*)$/.exec(v);
  return m ? { mark: m[2], part: m[3], start: v.length - m[2].length - m[3].length } : null;
}

export function renderSuggest() {
  renderMirror();
  if (composeOpen && canCompose()) renderCompose();
  const t = session.editingLap ? null : lastToken(); // a PC task line has no tag syntax

  const pool = t ? (t.mark === "#" ? state.laptop.tags : state.laptop.persons) : [];
  const hits = t
    ? pool.filter((n) => !n.hidden && !/\s/.test(n.name) && n.name.toLowerCase().startsWith(t.part.toLowerCase()) && n.name.toLowerCase() !== t.part.toLowerCase()).slice(0, 8)
    : [];
  els.suggest.hidden = hits.length === 0;
  if (!hits.length) return; // the old chips stay while the bar fades and closes
  els.suggest.replaceChildren(
    ...hits.map((n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = t.mark + n.name;
      if (n.color) b.style.borderLeftColor = n.color;
      b.addEventListener("pointerdown", (e) => e.preventDefault()); // keep the keyboard open
      b.addEventListener("click", () => {
        els.field.value = els.field.value.slice(0, t.start) + t.mark + n.name + " ";
        els.field.focus();
        renderSuggest();
      });
      return b;
    }),
  );
}

// ---- entry sheet above the line (P23): tags and people stay on for new lines, due chips, All lists
// The sheet grows up out of the line when it is tapped and folds down when the list is tapped.
// Two lines: what is on for new lines, and one line to scroll through the rest (Important, due days, tags, people).
export const cels = {
  compose: $("compose"), active: $("c-active"), scroll: $("c-scroll"), srow: $("c-srow"), duePop: $("c-due-pop"), badge: $("c-badge"), count: $("c-count"), pop: $("c-pop"), popQ: $("c-pop-q"), popList: $("c-pop-list"), popHidden: $("c-pop-hidden"),
};
export let composeOpen = false;
let popKind = null; // "tags" | "persons" | null: which All list is open
let popHidden = false; // the open All list also shows names hidden on the PC; off again each time a list opens

export const lc = (s) => s.toLowerCase();
export const has = (arr, n) => arr.some((x) => lc(x) === lc(n));
export const markOf = (kind) => (kind === "tags" ? "#" : "+");
export const canCompose = () => !session.editingId && !session.editingLap;

// Used lately on the phone, newest line first.
function recentOf(kind) {
  const out = [];
  for (const l of [...state.lines].sort((a, b) => (b.created || 0) - (a.created || 0))) {
    for (const n of namesIn(l.text, markOf(kind))) if (!has(out, n)) out.push(n);
  }
  return out;
}
// Every name the phone knows: the PC lists in the PC's order, then names made here, then names in lines.
// Names hidden on the PC are left out unless `withHidden`: typing one still works, it just is not offered.
export function poolOf(kind, withHidden = false) {
  const fromPc = (kind === "tags" ? state.laptop.tags : state.laptop.persons).map((n) => String(n.name ?? n)).filter(kind === "tags" ? isTopic : usable);
  const out = [];
  const hid = withHidden ? [] : hiddenOf(kind);
  for (const n of [...fromPc, ...state.mine[kind], ...recentOf(kind)]) if (!has(out, n) && !has(hid, n)) out.push(n);
  return out;
}
function hiddenOf(kind) {
  const here = Object.entries(infoStore(state)[kind]).filter(([, v]) => v.hidden).map(([k]) => k);
  return [...(kind === "tags" ? state.laptop.tags : state.laptop.persons).filter((n) => n.hidden === true).map((n) => String(n.name)), ...here];
}
const canonName = (kind, name) => poolOf(kind, true).find((n) => lc(n) === lc(name)) ?? name;
const typedOf = (kind) => canCompose() ? completedNames(els.field.value, markOf(kind)) : [];
const selectedOf = (kind) => selectedNames(state.compose[kind], typedOf(kind));
export function chip(label, { on = false, color = "", cls = "" } = {}) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cchip" + (on ? " on" : "") + (color ? "" : " nocolor") + (cls ? " " + cls : "");
  if (color) b.style.setProperty("--c", color);
  b.textContent = label;
  b.addEventListener("pointerdown", (e) => e.preventDefault()); // the keyboard stays open
  return b;
}

export const shortDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const DUE_CHOICES = [["today", "Today"], ["tomorrow", "Tmrw"], ["mon", "Mon"]];
const chipDue = (v) => DUE_CHOICES.find(([k]) => k === v)?.[1] ?? (/^\d{4}-/.test(v) ? shortDate(v) : v);
const nodes = new Map(); // chip key -> element. Chips live on between renders, so a keystroke changes nothing.

function refreshOrder() {
  for (const kind of ["tags", "persons"]) {
    const pool = poolOf(kind);
    const keep = session.order[kind].filter((n) => has(pool, n));
    for (const n of [...recentOf(kind).filter((r) => has(pool, r)), ...pool]) if (!has(keep, n)) keep.push(n);
    session.order[kind] = keep;
  }
}

// Everything the sheet shows, in order. "active" is the line of what is on; "scroll" is the rest.
function sheetItems() {
  const items = [];
  const add = (row, key, label, o = {}) => items.push({ row, key, label, ...o });
  const selT = selectedOf("tags"), selP = selectedOf("persons");
  const named = (kind, n, row) => add(row, (kind === "tags" ? "t:" : "p:") + lc(n), n, {
    on: row === "active", color: nameColor(markOf(kind), n), click: () => toggleCompose(kind, n),
  });
  if (session.composeImportant) add("active", "imp", "★", { on: true, cls: "smart", aria: "Important", click: () => { session.composeImportant = false; } });
  if (session.composeDue) add("active", "due", "Due " + chipDue(session.composeDue), { on: true, cls: "pick", click: () => { session.composeDue = ""; } });
  if (state.compose.private) add("active", "priv", "Private", { on: true, cls: "smart", click: () => { state.compose.private = false; persist(); } });
  for (const n of selT) named("tags", n, "active");
  for (const n of selP) named("persons", n, "active");

  if (!session.composeImportant) add("scroll", "imp", "★", { cls: "smart", aria: "Important", click: () => { session.composeImportant = true; } });
  add("scroll", "due:menu", "Due ▾", { cls: "pick c-duebtn", aria: "Due day", click: () => toggleDuePop() });
  add("scroll", "all:tags", "#", { cls: "all c-all", aria: "All tags", click: () => togglePop("tags") });
  for (const n of session.order.tags) if (!has(selT, n)) named("tags", n, "scroll");
  add("scroll", "all:persons", "+", { cls: "all c-all", aria: "All people", click: () => togglePop("persons") });
  for (const n of session.order.persons) if (!has(selP, n)) named("persons", n, "scroll");
  if (!state.compose.private) add("scroll", "priv", "Private", { cls: "smart", click: () => { state.compose.private = true; persist(); } });
  return items;
}

function makeNode(it) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = it.label;
  el.addEventListener("pointerdown", (e) => e.preventDefault()); // the keyboard stays open
  el.addEventListener("click", () => { el._click?.(); renderCompose(); });
  return el;
}

// Arrows at the left and right end of the scroll row show where there is more.
function updateInds() {
  const row = cels.scroll;
  cels.srow.classList.toggle("more-l", row.scrollLeft > 2);
  cels.srow.classList.toggle("more-r", row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
}

// The Due button opens a list of days upward from itself.
function toggleDuePop() {
  if (cels.duePop.classList.contains("open")) { closeDuePop(); return; }
  closePop();
  const pick = (val) => { session.composeDue = session.composeDue === val ? "" : val; closeDuePop(); renderCompose(); };
  const items = DUE_CHOICES.map(([val, label]) => {
    const b = chip(val === "tomorrow" ? "Tomorrow" : val === "mon" ? "Monday" : label, { on: session.composeDue === val, cls: "pick" });
    b.addEventListener("click", () => pick(val));
    return b;
  });
  const custom = /^\d{4}-/.test(session.composeDue);
  const date = document.createElement("label");
  date.className = "cchip pick" + (custom ? " on" : "");
  const txt = document.createElement("span");
  txt.textContent = custom ? shortDate(session.composeDue) : "Date";
  const inp = document.createElement("input");
  inp.type = "date";
  inp.value = custom ? session.composeDue : "";
  inp.setAttribute("aria-label", "Pick a due date");
  inp.addEventListener("change", () => { if (!inp.value) return; session.composeDue = dueWord(inp.value); closeDuePop(); renderCompose(); els.field.focus(); });
  date.append(txt, inp);
  cels.duePop.replaceChildren(...items, date);
  const btn = cels.scroll.querySelector(".c-duebtn");
  if (btn) {
    // The list sits right on top of the Due chip and grows out of it.
    const host = cels.duePop.offsetParent?.getBoundingClientRect() ?? { left: 0, bottom: innerHeight };
    const b = btn.getBoundingClientRect();
    const left = Math.max(8, b.left - host.left);
    cels.duePop.style.left = left + "px";
    cels.duePop.style.bottom = host.bottom - b.top + 8 + "px";
    cels.duePop.style.setProperty("--ox", b.left + b.width / 2 - host.left - left + "px");
    btn.setAttribute("aria-expanded", "true");
  }
  cels.duePop.classList.add("open");
}
function closeDuePop() {
  const inside = cels.duePop.contains(document.activeElement);
  cels.duePop.classList.remove("open");
  const btn = cels.scroll.querySelector(".c-duebtn");
  btn?.removeAttribute("aria-expanded");
  if (inside) btn?.focus({ preventScroll: true }); // keyboard focus goes back to the Due chip
}

function renderSheet() {
  refreshOrder();
  const items = sheetItems();
  const sig = items.map((i) => [i.row, i.key, i.label, i.on ? 1 : 0, i.color ?? ""].join("|")).join("~");
  if (sig === session.lastSig) return; // nothing changed: touch nothing, so nothing can flicker
  session.lastSig = sig;
  const before = new Map([...nodes.values()].map((el) => [el, el.getBoundingClientRect()]));
  const rows = { active: [], scroll: [] };
  const seen = new Set();
  for (const it of items) {
    let el = nodes.get(it.key);
    const fresh = !el;
    if (fresh) { el = makeNode(it); nodes.set(it.key, el); }
    seen.add(it.key);
    el._click = it.click;
    el.className = "cchip" + (it.on ? " on" : "") + (it.color ? "" : " nocolor") + (it.cls ? " " + it.cls : "") + (el.classList.contains("pop") ? " pop" : "");
    if (it.color) el.style.setProperty("--c", it.color);
    else el.style.removeProperty("--c");
    if (el.textContent !== it.label) el.textContent = it.label;
    if (it.aria) el.setAttribute("aria-label", it.aria);
    else el.removeAttribute("aria-label");
    el.setAttribute("aria-pressed", String(!!it.on));
    if (fresh && it.on) {
      el.classList.add("pop");
      el.addEventListener("animationend", () => el.classList.remove("pop"), { once: true });
    }
    rows[it.row].push(el);
  }
  for (const [key, el] of nodes) if (!seen.has(key)) { el.remove(); nodes.delete(key); }
  for (const [row, box] of [["active", cels.active], ["scroll", cels.scroll]]) {
    rows[row].forEach((el, i) => { if (box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null); });
    while (box.children.length > rows[row].length) box.lastElementChild.remove();
  }
  moveTiles(before);
  updateInds();
}

// The small # button next to the line shows how many are on, so a remembered tag is never silent.
function renderBadge() {
  const n = selectedOf("tags").length + selectedOf("persons").length + (state.compose.private ? 1 : 0) + (session.composeImportant ? 1 : 0) + (session.composeDue ? 1 : 0);
  cels.count.textContent = n ? "#" + n : "#";
  cels.badge.classList.toggle("has", n > 0);
  cels.badge.setAttribute("aria-label", n ? `${plural(n, "tag or person", "tags and people")} on for new lines` : "Tags for new lines");
}

export function renderCompose() {
  renderSheet();
  renderBadge();
  renderPop();
}

function toggleCompose(kind, name) {
  // Turning off a typed chip removes its token too; sticky choices stay independent.
  if (has(typedOf(kind), name)) {
    const mark = markOf(kind);
    els.field.value = els.field.value.replace(/(^|\s)([#+])([^\s#+]+)/g, (word, pre, sign, n) => sign === mark && lc(n) === lc(name) ? pre : word);
    state.compose[kind] = state.compose[kind].filter((n) => lc(n) !== lc(name));
    persist(); renderMirror(); renderCompose(); return;
  }
  const sel = state.compose[kind];
  const i = sel.findIndex((x) => lc(x) === lc(name));
  if (i >= 0) sel.splice(i, 1);
  else {
    sel.push(canonName(kind, name));
  }
  persist();
  renderCompose();
}

function togglePop(kind) {
  if (popKind === kind) { closePop(); return; }
  closeDuePop();
  popKind = kind;
  cels.pop.setAttribute("aria-label", kind === "tags" ? "All tags" : "All people");
  cels.popQ.placeholder = kind === "tags" ? "Filter or add a tag" : "Filter or add a person";
  cels.popQ.value = "";
  popHidden = false;
  renderPop();
  cels.pop.classList.add("open");
}
export function closePop() {
  popKind = null;
  popHidden = false;
  cels.pop.classList.remove("open");
  closeDuePop();
}

function renderPop() {
  if (!popKind) return;
  const kind = popKind;
  const q = cels.popQ.value.trim().replace(/^[#+]/, "");
  const pool = poolOf(kind, popHidden);
  const hiddenNames = hiddenOf(kind);
  cels.popHidden.hidden = hiddenNames.length === 0;
  cels.popHidden.textContent = popHidden ? "Hide hidden" : "Show hidden";
  cels.popHidden.setAttribute("aria-pressed", String(popHidden));
  // Tags A-Z (as on the PC); people with the most recently used first.
  const order = kind === "tags"
    ? [...pool].sort((a, b) => lc(a).localeCompare(lc(b)))
    : [...recentOf(kind).filter((r) => has(pool, r)), ...pool.filter((n) => !has(recentOf(kind), n))];
  const rows = order.filter((n) => lc(n).includes(lc(q))).map((name) => {
    const b = chip(name, { on: has(selectedOf(kind), name), color: nameColor(markOf(kind), name) });
    b.dataset.name = lc(name);
    if (has(hiddenNames, name)) b.classList.add("muted");
    b.setAttribute("aria-pressed", String(has(selectedOf(kind), name)));
    b.addEventListener("click", () => toggleCompose(kind, name));
    return b;
  });
  const fits = kind === "tags" ? isTopic(q) : usable(q);
  if (q && fits && !has(poolOf(kind, true), q)) {
    const a = chip(`Add “${q}”`, { cls: "add" });
    a.addEventListener("click", () => {
      if (!has(state.mine[kind], q)) state.mine[kind].push(q);
      cels.popQ.value = "";
      toggleCompose(kind, q);
    });
    rows.unshift(a);
  }
  cels.popList.replaceChildren(...rows);
}

function openCompose() {
  if (composeOpen || !canCompose()) return;
  composeOpen = true;
  session.order = { tags: [], persons: [] }; // a fresh order each time the sheet opens
  session.lastSig = "";
  renderCompose();
  cels.compose.classList.add("open");
  requestAnimationFrame(updateInds);
  setTimeout(updateInds, 300);
}
export function closeCompose() {
  if (!composeOpen) return;
  composeOpen = false;
  closePop();
  cels.compose.classList.remove("open");
  if (session.captureTop.length) { session.captureTop = []; render(); }
}
// What was applied pops once, so a wrong tag is easy to see.
export function popSheet() {
  for (const b of cels.compose.querySelectorAll(".cchip.on")) {
    b.classList.add("pop");
    b.addEventListener("animationend", () => b.classList.remove("pop"), { once: true });
  }
}

// ---- typed words: pills behind finished #tags and +people, and the stored casing (P23)
const mirror = $("mirror");
export function renderMirror() {
  const text = session.editingLap ? "" : els.field.value; // a PC task line has no tag syntax
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(/(^|\s)([#+])([^\s#+]+)(?=\s)/g)) {
    const start = m.index + m[1].length;
    const word = m[2] + m[3];
    if (start > last) parts.push(document.createTextNode(text.slice(last, start)));
    const span = document.createElement("span");
    const special = m[2] === "#" && /^(due:|important$|private$)/i.test(m[3]);
    span.className = "mk" + (m[2] === "+" ? " person" : "") + (special ? " meta" : "");
    span.textContent = word;
    const color = special ? null : nameColor(m[2], m[3]);
    if (color) span.style.setProperty("--c", color);
    parts.push(span);
    last = start + word.length;
  }
  if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
  mirror.replaceChildren(...parts);
  mirror.scrollLeft = els.field.scrollLeft;
}

// A finished word takes the casing of the tag or person it names; new names stay as typed.
function storedCase(mark, name, pools) {
  if (mark === "#" && !isTopic(name)) return name;
  const pool = pools[mark === "#" ? "tags" : "persons"] ?? (pools[mark === "#" ? "tags" : "persons"] = poolOf(mark === "#" ? "tags" : "persons", true));
  return pool.find((n) => n.toLowerCase() === name.toLowerCase()) ?? name;
}
function autocase(e) {
  if (e.isComposing || session.editingLap || e.inputType !== "insertText" || e.data !== " ") return;
  const f = els.field;
  const end = f.selectionStart;
  if (end === null || end !== f.selectionEnd) return;
  const m = /(^|\s)([#+])([^\s#+]+)\s$/.exec(f.value.slice(0, end));
  if (!m) return;
  const stored = storedCase(m[2], m[3], {});
  if (stored !== m[3]) {
    const start = end - 1 - m[3].length;
    f.setRangeText(stored, start, start + m[3].length, "preserve"); // same length: the caret stays
  }
}
// Safety net for keyboards that do not report the space: the same fix for the whole line on Add.
export const casing = (text) => {
  const pools = {};
  return text.replace(/(^|\s)([#+])([^\s#+]+)/g, (all, pre, mark, name) => pre + mark + storedCase(mark, name, pools));
};

export function initComposer() {
  els.field.addEventListener("input", (e) => { autocase(e); renderSuggest(); });
  cels.scroll.addEventListener("scroll", updateInds, { passive: true });
  addEventListener("resize", updateInds);
  cels.popQ.addEventListener("input", renderPop);
  cels.popHidden.addEventListener("click", () => { popHidden = !popHidden; renderPop(); });
  cels.popQ.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    cels.popList.querySelector("button")?.click();
  });

  els.field.addEventListener("focus", openCompose);
  els.field.addEventListener("pointerdown", openCompose);
  cels.badge.addEventListener("click", () => { openCompose(); els.field.focus(); });
  // A tap anywhere outside the line, the sheet and the lists folds the sheet back to the list.
  document.addEventListener("pointerdown", (e) => {
    if (!composeOpen) return;
    if (e.target.closest("footer")) {
      if (popKind && !e.target.closest("#c-pop") && !e.target.closest(".c-all")) closePop();
      if (cels.duePop.classList.contains("open") && !e.target.closest("#c-due-pop") && !e.target.closest(".c-duebtn")) closeDuePop();
      return;
    }
    closeCompose();
    els.field.blur();
  }, true);
  renderBadge();
  els.field.addEventListener("scroll", () => { mirror.scrollLeft = els.field.scrollLeft; });
  document.addEventListener("selectionchange", () => { if (document.activeElement === els.field) mirror.scrollLeft = els.field.scrollLeft; });
}
