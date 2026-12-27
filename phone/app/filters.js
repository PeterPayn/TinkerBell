// Search, tag and person scope row, filter sheet.
import { moveTiles } from "../motion.js";
import { els } from "./dom.js";
import { filter, tagsOf } from "./items.js";
import { render } from "./list.js";
import { nameColor } from "./richtext.js";
import { session } from "./session.js";
import { state } from "./store.js";

// ---- scope row: tap a tag or person to see only its open tasks; tap it again for all. The status views are in the menu.
const STATUS_NAME = { brief: "Brief", today: "Today", waiting: "Waiting", done: "Done", dropped: "Deleted", all: "All tasks" };
const scopeNodes = new Map();
let scopeSig = "";
export function renderScope(items) {
  const openOwn = items.filter((it) => !it.done && !it.dropped);
  const count = (names) => {
    const m = new Map(); // lower case -> { name as first typed, n }
    for (const it of openOwn) for (const n of names(it)) {
      const k = n.toLowerCase();
      const e = m.get(k) ?? { name: n, n: 0 };
      e.n++; m.set(k, e);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]));
  };
  const tags = count((t) => t.tags);
  const people = count((t) => t.persons);
  // The tag or person in view keeps its chip when its last open task is ticked off, so the view never has nothing lit.
  if (filter.tag && !tags.some(([k]) => k === filter.tag)) tags.push([filter.tag, { name: filter.tag, n: 0 }]);
  if (filter.person && !people.some(([k]) => k === filter.person)) people.push([filter.person, { name: filter.person, n: 0 }]);
  const scoped = Boolean(filter.tag || filter.person);
  const list = [];
  if (filter.status !== "open") list.push({ key: "status", label: STATUS_NAME[filter.status] ?? filter.status, cls: "status on", on: true, aria: "Back to open tasks", run: () => { filter.status = "open"; } });
  list.push({ key: "all", label: "All", n: openOwn.length, cls: "all" + (scoped ? "" : " on"), on: !scoped, run: () => { filter.tag = ""; filter.person = ""; } });
  for (const [k, e] of tags) list.push({ key: "t:" + k, label: e.name, n: e.n, color: nameColor("#", e.name), on: filter.tag === k, run: () => { filter.tag = filter.tag === k ? "" : k; filter.person = ""; } });
  for (const [k, e] of people) list.push({ key: "p:" + k, label: e.name, n: e.n, color: nameColor("+", e.name), cls: "person", on: filter.person === k, run: () => { filter.person = filter.person === k ? "" : k; filter.tag = ""; } });
  const sig = list.map((i) => [i.key, i.label, i.n ?? "", i.on ? 1 : 0, i.color ?? ""].join("|")).join("~");
  if (sig === scopeSig) return;
  scopeSig = sig;
  const before = new Map([...scopeNodes.values()].map((el) => [el, el.getBoundingClientRect()]));
  const seen = new Set();
  const nodesNow = list.map((it) => {
    let el = scopeNodes.get(it.key);
    if (!el) {
      el = document.createElement("button");
      el.type = "button";
      el.addEventListener("click", () => { session.captureTop = []; el._run(); render(); });
      scopeNodes.set(it.key, el);
    }
    seen.add(it.key);
    el._run = it.run;
    el.className = "cchip" + (it.on && !/\bon\b/.test(it.cls ?? "") ? " on" : "") + (it.color ? "" : " nocolor") + (it.cls ? " " + it.cls : "");
    if (it.color) el.style.setProperty("--c", it.color); else el.style.removeProperty("--c");
    el.setAttribute("aria-pressed", String(!!it.on));
    el.setAttribute("aria-label", it.aria ?? (it.n !== undefined ? `${it.label}, ${it.n} open` : it.label));
    const same = el.firstChild?.textContent === it.label && (el.querySelector(".n")?.textContent ?? "") === String(it.n ?? "");
    if (!same) {
      el.replaceChildren(document.createTextNode(it.label));
      if (it.n !== undefined) { const b = document.createElement("span"); b.className = "n"; b.textContent = it.n; el.append(b); }
    }
    return el;
  });
  for (const [k, el] of scopeNodes) if (!seen.has(k)) { el.remove(); scopeNodes.delete(k); }
  nodesNow.forEach((el, i) => { if (els.scope.children[i] !== el) els.scope.insertBefore(el, els.scope.children[i] ?? null); });
  while (els.scope.children.length > nodesNow.length) els.scope.lastElementChild.remove();
  moveTiles(before);
  updateScopeInds();
}
function updateScopeInds() {
  const r = els.scope;
  els.scopeWrap.classList.toggle("more-l", r.scrollLeft > 2);
  els.scopeWrap.classList.toggle("more-r", r.scrollLeft + r.clientWidth < r.scrollWidth - 2);
}

function openFilter() {
  const tags = [...new Set(state.lines.flatMap((l) => tagsOf(l.text)))].sort();
  if (filter.tag && !tags.includes(filter.tag)) filter.tag = "";
  els.fTag.replaceChildren(new Option("Any", ""), ...tags.map((t) => new Option("#" + t, t)));
  els.fTag.value = filter.tag;
  els.fSource.value = filter.source;
  els.fDue.value = filter.due ? "due" : "any";
  els.fImp.value = filter.imp ? "important" : "any";
  els.fSheet.hidden = false;
}
function readFilter() {
  session.captureTop = [];
  filter.source = els.fSource.value;
  filter.tag = els.fTag.value;
  filter.due = els.fDue.value === "due";
  filter.imp = els.fImp.value === "important";
  render();
}

export function initFilters() {
  // ---- search: matches the text of every row
  els.search.addEventListener("input", () => { session.captureTop = []; filter.q = els.search.value.trim().toLowerCase(); render(); });
  els.scope.addEventListener("scroll", updateScopeInds, { passive: true });
  addEventListener("resize", updateScopeInds);
  els.fMore.addEventListener("click", openFilter);
  for (const el of [els.fSource, els.fTag, els.fDue, els.fImp]) el.addEventListener("change", readFilter);
  els.fClear.addEventListener("click", () => {
    session.captureTop = [];
    Object.assign(filter, { source: "all", tag: "", person: "", due: false, imp: false });
    openFilter();
    render();
  });
  els.fClose.addEventListener("click", () => { els.fSheet.hidden = true; });
}
