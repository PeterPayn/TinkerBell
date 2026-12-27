// Hamburger menu, End of day, About.
import { localToday } from "../compose.js";
import { SORTS, dayName, endOfDayPlan, markCelebrated } from "../views.js";
import { closeCompose } from "./composer.js";
import { els } from "./dom.js";
import { ask } from "./feedback.js";
import { allItems, filter, tagsOf } from "./items.js";
import { cheer } from "./joy.js";
import { briefView } from "./layers.js";
import { render } from "./list.js";
import { openScan } from "./receive.js";
import { openSheet } from "./send.js";
import { session } from "./session.js";
import { openSettings } from "./settings.js";
import { persist, state } from "./store.js";
import { brief, plural } from "./util.js";

let showKofi = false;
/** app.js owns the store-build switch. */
export function setKofi(on) { showKofi = on; }

// ---- hamburger menu: task list views, tags, sync, help, about
export function openDrawer() {
  closeCompose();
  els.field.blur();
  renderDrawer();
  els.drawer.hidden = false;
}
export function closeDrawer() { els.drawer.hidden = true; }

export function showView(next) {
  if (next.status === "brief") { closeDrawer(); closeCompose(); els.field.blur(); briefView.open(); return; }
  session.captureTop = [];
  Object.assign(filter, { status: "open", source: "all", tag: "", person: "", due: false, imp: false, q: "" }, next);
  els.search.value = "";
  render();
  closeDrawer();
}

// End of day: every Done task not celebrated since it was closed, grouped by the day it was done (same rule as the PC).
async function endOfDay() {
  const plan = endOfDayPlan(state.tasks);
  const today = localToday();
  if (!plan.length) { await ask("Nothing finished since the last End of day.", "Close", "", "End of day"); return; }
  const n = plan.reduce((k, d) => k + d.items.length, 0);
  const text = plan.map((d) => dayName(d.day, today) + "\n" + d.items.map((i) => "• " + brief(i.label)).join("\n")).join("\n\n");
  if (!(await ask(text, "Celebrate", "Close", `End of day: ${plural(n, "task")} finished`))) return;
  markCelebrated(state.tasks, plan, Date.now() / 1000);
  persist();
  showView({ status: "done" });
  plan.flatMap((d) => d.items).slice(0, 12).forEach((i, k) => setTimeout(() => cheer(i.key.startsWith("phone:") ? "own:" + i.key.slice(6) : "laptop:" + i.key.slice(3)), 120 * k));
}

function renderDrawer() {
  const items = allItems();
  const open = (it) => !it.done && !it.dropped;
  const pure = filter.source === "all" && !filter.tag && !filter.due && !filter.imp && !filter.q;
  const item = (label, count, on, run, disabled = false) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "item" + (on ? " on" : "");
    b.disabled = disabled;
    const name = document.createElement("span");
    name.textContent = label;
    b.append(name);
    if (count !== null) {
      const n = document.createElement("span");
      n.className = "count";
      n.textContent = String(count);
      b.append(n);
    }
    b.addEventListener("click", run);
    return b;
  };
  const head = (text) => {
    const h = document.createElement("h3");
    h.textContent = text;
    return h;
  };
  const top = document.createElement("div");
  top.className = "drawer-head";
  const logo = document.createElement("img");
  logo.className = "logo";
  logo.src = "logo.png";
  logo.alt = "";
  const title = document.createElement("h1");
  title.textContent = "TinkerBell Pocket";
  top.append(logo, title);

  const views = [
    ["brief", "Brief", items.filter((it) => it.brief !== null).length],
    ["today", "Today", items.filter((it) => it.today && !it.done && !it.dropped).length],
    ["open", "Open", items.filter(open).length],
    ["waiting", "Waiting", items.filter((it) => open(it) && it.waiting).length],
    ["done", "Done", items.filter((it) => it.done && !it.dropped).length],
    ["dropped", "Deleted", items.filter((it) => it.dropped).length],
    ["all", "All", items.length],
  ];
  const tagCount = new Map();
  for (const l of state.lines) for (const t of tagsOf(l.text)) tagCount.set(t, (tagCount.get(t) || 0) + 1);
  const tags = [...tagCount].sort((a, b) => a[0].localeCompare(b[0]));
  const toSend = Number(/\((\d+)\)/.exec(els.send.textContent)?.[1] || 0);

  // The task list is a compact grid; the App section stays pinned at the bottom, so Settings, Help and About never scroll away.
  const grid = document.createElement("div");
  grid.className = "grid";
  grid.append(
    ...views.map(([v, label, n]) => item(label, n, pure && !filter.imp && filter.status === v, () => showView({ status: v }))),
    item("Important", items.filter((it) => open(it) && it.important).length, filter.imp && !filter.tag && filter.source === "all" && !filter.due && !filter.q, () => showView({ imp: true })),
  );
  const scroll = document.createElement("div");
  scroll.className = "drawer-scroll";
  scroll.append(
    head("Task list"),
    grid,
    head("Sort"),
    ...SORTS.map(([key, label]) => item(label, null, state.settings.sort === key, () => { state.settings.sort = key; persist(); render(); renderDrawer(); })),
    head("Done"),
    item("End of day", endOfDayPlan(state.tasks).reduce((n, d) => n + d.items.length, 0) || null, false, () => { closeDrawer(); endOfDay(); }),
    head("Tags"),
    ...(tags.length
      ? tags.map(([t, n]) => item("#" + t, n, filter.tag === t, () => showView({ status: "all", tag: t })))
      : [Object.assign(document.createElement("p"), { className: "none", textContent: "No tags yet. Type #tag in a line." })]),
    head("PC"),
    item("Send to PC", toSend || null, false, () => { closeDrawer(); openSheet(); }, els.send.disabled),
    item("Get from PC", null, false, () => { closeDrawer(); openScan(); }),
  );
  const foot = document.createElement("div");
  foot.className = "drawer-foot";
  foot.append(
    item("Settings", null, false, () => { closeDrawer(); openSettings(); }),
    item("Help", null, false, () => { closeDrawer(); els.help.hidden = false; }),
    item("About", null, false, () => { closeDrawer(); openAbout(); }),
  );
  els.drawerBody.replaceChildren(top, scroll, foot);
}

export function openAbout() {
  els.aboutCoffee.hidden = !showKofi;
  // The release build writes version.json; the web preview has none and shows the commit of the offline cache.
  fetch("version.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => {
    els.aboutVersion.textContent = j.version;
  }).catch(() => {
    globalThis.caches?.keys().then((keys) => {
      const k = keys.find((x) => x.startsWith("pocket-spark-"));
      if (k) els.aboutVersion.textContent = k.slice("pocket-spark-".length).slice(0, 7);
    }).catch(() => {});
  });
  els.about.hidden = false;
}
