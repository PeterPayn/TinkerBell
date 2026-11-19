import qrcode from "./qr.js";
import { encodeBatch } from "./frames.js";

const KEY = "pocketspark.v1";
const $ = (id) => document.getElementById(id);
const els = {
  list: $("list"), empty: $("empty"), form: $("form"), field: $("field"), save: $("save"),
  label: $("mode-label"), cancel: $("cancel-edit"), send: $("send"), clearSent: $("clear-sent"),
  toast: $("toast"), sheet: $("sheet"), qr: $("qr"), qrInfo: $("qr-info"),
  done: $("done"), closeSheet: $("close-sheet"),
  ask: $("ask"), askText: $("ask-text"), askYes: $("ask-yes"), askNo: $("ask-no"),
};

// state: lines = pending lines (raw Spark text), sent = ids shown in the last QR batch,
// dropped = lines the laptop confirmed: hidden, restorable with "Undo drop", gone for good after 3 days
const DROP_KEEP_MS = 3 * 24 * 60 * 60 * 1000;
let state = load();
let editingId = null;

function load() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY));
    const now = Date.now();
    const dropped = (Array.isArray(o?.dropped) ? o.dropped : []).filter((l) => now - l.droppedAt < DROP_KEEP_MS);
    return { lines: Array.isArray(o?.lines) ? o.lines : [], sent: Array.isArray(o?.sent) ? o.sent : [], dropped };
  } catch {
    return { lines: [], sent: [], dropped: [] };
  }
}

function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    navigator.storage?.persist?.();
  } catch {
    toast("Could not save on this phone. Storage may be full or blocked.");
  }
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
const clean = (t) => t.replace(/[\t\r\n]+/g, " ").trim();
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// ---- toast with optional action
let toastTimer;
function toast(message, action) {
  clearTimeout(toastTimer);
  els.toast.replaceChildren(document.createTextNode(message));
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "link";
    b.textContent = action.label;
    b.onclick = () => { action.run(); hideToast(); };
    els.toast.append(b);
  }
  els.toast.hidden = false;
  toastTimer = setTimeout(hideToast, 6000);
}
function hideToast() { els.toast.replaceChildren(); }

// ---- confirm popup (no browser dialogs)
function ask(text, yesLabel, noLabel = "Cancel") {
  return new Promise((resolve) => {
    els.askText.textContent = text;
    els.askYes.textContent = yesLabel;
    els.askNo.textContent = noLabel;
    els.ask.hidden = false;
    const end = (v) => { els.ask.hidden = true; els.askYes.onclick = els.askNo.onclick = null; resolve(v); };
    els.askYes.onclick = () => end(true);
    els.askNo.onclick = () => end(false);
  });
}

// ---- list
function render() {
  const sent = new Set(state.sent);
  els.list.replaceChildren(
    ...[...state.lines].reverse().map((l) => {
      const li = document.createElement("li");
      li.dataset.id = l.id;
      if (l.id === editingId) li.className = "editing";
      const text = document.createElement("span");
      text.className = "text";
      text.textContent = l.text;
      const time = document.createElement("span");
      time.className = "time";
      time.textContent = new Date(l.created).toLocaleString([], { weekday: "short", hour: "2-digit", minute: "2-digit" });
      text.append(time);
      const mark = document.createElement("span");
      mark.className = "mark";
      mark.textContent = sent.has(l.id) ? "✓" : "";
      mark.title = "Sent";
      li.append(text, mark);
      return li;
    }),
  );
  els.empty.hidden = state.lines.length > 0;
  els.send.disabled = state.lines.length === 0;
  els.send.textContent = state.lines.length ? `Send to laptop (${state.lines.length})` : "Send to laptop";
  const pendingSent = state.lines.filter((l) => sent.has(l.id)).length;
  // One header chip: "Sent: did it work?" while lines wait for confirmation, else "Undo drop" while dropped lines exist.
  const dropped = state.dropped.length;
  els.clearSent.disabled = pendingSent === 0 && dropped === 0;
  els.clearSent.textContent = pendingSent ? `Sent (${pendingSent}): did it work?` : dropped ? `Undo drop (${dropped})` : "Nothing sent";
  els.label.textContent = editingId ? "Editing a line" : "New line";
  els.cancel.disabled = !editingId;
  els.save.textContent = editingId ? "Save" : "Add";
}

function startEdit(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l) return;
  editingId = id;
  els.field.value = l.text;
  render();
  els.field.focus();
}

function stopEdit() {
  editingId = null;
  els.field.value = "";
  render();
}

els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = clean(els.field.value);
  if (!text) return;
  if (editingId) {
    const l = state.lines.find((x) => x.id === editingId);
    if (l) {
      l.text = text;
      // An edited line that was already sent is new for the laptop: new id.
      if (state.sent.includes(l.id)) {
        state.sent = state.sent.filter((s) => s !== l.id);
        l.id = newId();
      }
    }
    editingId = null;
  } else {
    state.lines.push({ id: newId(), text, created: Date.now() });
  }
  persist();
  els.field.value = "";
  render();
  els.field.focus(); // stay open for the next line
});

els.cancel.addEventListener("click", stopEdit);

// ---- tap to edit, swipe left to delete
let drag = null;
els.list.addEventListener("pointerdown", (e) => {
  const li = e.target.closest("li");
  if (!li) return;
  drag = { li, x: e.clientX, y: e.clientY, dx: 0, moved: false };
});
els.list.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
  if (Math.abs(dx) > 8) {
    drag.moved = true;
    drag.dx = Math.min(0, dx);
    drag.li.classList.add("dragging");
    drag.li.style.transform = `translateX(${drag.dx}px)`;
  }
});
function endDrag(cancelled) {
  if (!drag) return;
  const { li, dx, moved } = drag;
  drag = null;
  li.classList.remove("dragging");
  li.style.transform = "";
  if (cancelled) return;
  if (!moved) startEdit(li.dataset.id);
  else if (dx < -90) removeLine(li.dataset.id);
}
els.list.addEventListener("pointerup", () => endDrag(false));
els.list.addEventListener("pointercancel", () => endDrag(true));

function removeLine(id) {
  const i = state.lines.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [gone] = state.lines.splice(i, 1);
  if (editingId === id) { editingId = null; els.field.value = ""; }
  persist();
  render();
  toast("Line deleted.", {
    label: "Undo",
    run: () => { state.lines.splice(Math.min(i, state.lines.length), 0, gone); persist(); render(); },
  });
}

// ---- send to laptop
let cycle = null;
let wake = null;

async function openSheet() {
  if (!state.lines.length) return;
  const { frames } = await encodeBatch(state.lines);
  state.sent = state.lines.map((l) => l.id);
  persist();
  render();
  let i = 0;
  const show = () => {
    const q = qrcode(0, "M");
    q.addData(frames[i], "Byte");
    q.make();
    els.qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    els.qrInfo.textContent = `${plural(state.lines.length, "line")} · ` +
      (frames.length > 1 ? `code ${i + 1} of ${frames.length}, cycling` : "one code");
    i = (i + 1) % frames.length;
  };
  show();
  els.sheet.hidden = false;
  if (frames.length > 1) cycle = setInterval(show, 250);
  try { wake = await navigator.wakeLock?.request("screen"); } catch { /* optional */ }
}

function closeSheet() {
  clearInterval(cycle);
  cycle = null;
  els.sheet.hidden = true;
  els.qr.replaceChildren();
  wake?.release?.().catch(() => {});
  wake = null;
}

async function dropSent() {
  const sent = new Set(state.sent);
  const gone = state.lines.filter((l) => sent.has(l.id));
  if (!gone.length) return;
  if (!(await ask(`Did the laptop import ${plural(gone.length, "line")}?`, "Yes, drop them", "Not yet"))) return;
  const at = Date.now();
  state.dropped.push(...gone.map((l) => ({ ...l, droppedAt: at })));
  state.lines = state.lines.filter((l) => !sent.has(l.id));
  state.sent = [];
  if (editingId && !state.lines.some((l) => l.id === editingId)) { editingId = null; els.field.value = ""; }
  persist();
  render();
  toast(`${plural(gone.length, "line")} dropped.`, { label: "Undo", run: undoDrop });
}

// Brings back the most recently dropped batch. They stay marked unsent, so a new scan sends them again
// (the laptop skips ids it already has).
function undoDrop() {
  if (!state.dropped.length) return;
  const at = Math.max(...state.dropped.map((l) => l.droppedAt));
  const back = state.dropped.filter((l) => l.droppedAt === at).map(({ droppedAt, ...l }) => l);
  state.dropped = state.dropped.filter((l) => l.droppedAt !== at);
  state.lines.push(...back);
  state.lines.sort((a, b) => a.created - b.created);
  persist();
  render();
  toast(`${plural(back.length, "line")} back on the list.`);
}

function chipAction() {
  if (state.sent.some((id) => state.lines.some((l) => l.id === id))) dropSent();
  else undoDrop();
}

els.send.addEventListener("click", openSheet);
els.closeSheet.addEventListener("click", closeSheet);
els.done.addEventListener("click", async () => { closeSheet(); await dropSent(); });
els.clearSent.addEventListener("click", chipAction);

persist(); // saves the 3-day purge
render();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
