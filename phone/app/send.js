// Send to PC.
import { encodeMessage, encodeSync } from "../frames.js";
import qrcode from "../qr.js";
import * as sync from "../sync.js";
import { els } from "./dom.js";
import { FADE_MS, ask, toast } from "./feedback.js";
import { lapState, lapTasks, lineAt, lineNote, lineState, sendable } from "./items.js";
import { render } from "./list.js";
import { appVersion } from "./pc-version.js";
import { persist, state } from "./store.js";
import { plural } from "./util.js";

// ---- send to laptop
let cycle = null;
let wake = null;

// ---- the sync message (PF3): one complete, one-way transfer each way; no receipt, no question afterwards
export function nowSecs() { return Math.floor(Date.now() / 1000); }
export function syncDocument() { return sync.appDoc(state); }
/** The PC that announced it speaks the sync message ({ id, name }), or null: then the older formats are used. */
export function pcPartner() { return state.syncEngine?.pc ?? null; }
export function me() { const e = sync.engine(syncDocument()); return { id: e.device, name: e.name }; }
export function notePc(peer) {
  if (!peer?.id || peer.id === me().id) return;
  state.syncEngine.pc = { id: peer.id, name: peer.name || "PC" };
  persist();
  render();
}
export let sheetMode = "";

function statusFor(pc) {
  const p = state.syncEngine?.partners?.[pc.id];
  return sync.statusLine(pc.name, p?.lastSent ? Math.floor(p.lastSent) : null, p?.lastReceived ? Math.floor(p.lastReceived) : null, nowSecs());
}

async function openSyncSheet(pc) {
  const msg = sync.makeMessage(syncDocument(), pc.id, nowSecs());
  persist();
  const { frames } = await encodeMessage(msg);
  const n = msg.entries.length;
  const what = n ? plural(n, "task") : "Nothing new";
  sheetMode = "sync";
  els.done.textContent = "Close";
  els.syncStatus.textContent = statusFor(pc);
  els.syncStatus.hidden = false;
  render();
  let i = 0;
  const show = () => {
    const q = qrcode(0, "M");
    q.addData(frames[i], "Byte");
    q.make();
    els.qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    els.qrCount.textContent = what;
    els.qrInfo.textContent = (frames.length > 1 ? `code ${i + 1} of ${frames.length}, cycling` : "one code") + (n ? "" : ". The codes still tell the PC what this phone holds");
    i = (i + 1) % frames.length;
  };
  show();
  els.sheet.hidden = false;
  if (frames.length > 1) cycle = setInterval(show, 250);
  try { wake = await navigator.wakeLock?.request("screen"); } catch { /* optional */ }
}

export function showHint(text) {
  els.hintText.textContent = text;
  els.hint.hidden = !text;
}

// Differences that changed on both sides wait here; the phone asks once whether to decide now.
export async function decideConflicts(pc) {
  const doc = syncDocument();
  const open = sync.openConflicts(doc, pc.id);
  if (!open.length) return;
  if (!(await ask(`${plural(open.length, "difference")} to decide: ${plural(new Set(open.map((c) => c.uid)).size, "task")} changed on both sides.`, "Decide now", "Later", "Decide"))) return;
  let decided = 0;
  for (const c of open) {
    const task = state.tasks.find((t) => t.uid === c.uid);
    if (!task) continue;
    const mine = c.field === "deleted" ? (task.deleted_at != null ? "deleted" : "changed") : sync.show(sync.taskFields(doc, task), c.field);
    const keep = await ask(`${sync.fieldLabel(c.field)}\nMine: ${sync.valueText(c.field, mine)}\n${pc.name}: ${sync.valueText(c.field, c.remote)}`, "Keep mine", `Take ${pc.name}'s`, task.text);
    if (sync.resolveConflict(doc, pc.id, c.uid, c.field, !keep, nowSecs())) decided += 1;
  }
  persist();
  render();
  if (decided) toast(`Decided ${plural(decided, "difference")}.`);
}

export async function applyMessage(msg) {
  try {
    const report = sync.receiveMessage(syncDocument(), msg, nowSecs());
    notePc({ id: msg.device, name: msg.name });
    persist();
    render();
    const pc = pcPartner();
    const n = msg.entries.length;
    toast(`Got ${plural(n, "task")} from ${pc.name}: ${report.created} new, ${report.updated} changed, ${report.deleted} deleted.`);
    showHint(sync.hintText(report, "the phone", "the PC"));
    await decideConflicts(pc);
  } catch (error) {
    toast(error.message);
  }
}

export async function openSheet() {
  const pc = pcPartner();
  if (pc) return openSyncSheet(pc);
  els.done.textContent = "Done, did it work?";
  els.syncStatus.hidden = true;
  const lines = sendable();
  const tasks = lapTasks();
  if (!lines.length && !tasks.length) return;
  const { frames } = await encodeSync(
    lines.map((l) => ({ id: l.id, text: l.text, created: l.created, state: lineState(l), at: lineAt(l), note: lineNote(l) })),
    tasks,
    undefined,
    { stamp: state.laptop.stamp, dbId: state.laptop.dbId || null, held: state.laptop.entries.map((e) => ({ id: e.id, mod: e.mod })), wins: Object.entries(state.wins).filter(([id]) => lines.some((l) => l.id === id)).map(([id, seen]) => ({ id, seen })) },
    { exe: state.knownExe, app: appVersion },
    me(),
  );
  const what = [lines.length ? plural(lines.length, "line") : "", tasks.length ? plural(tasks.length, "PC task") : ""].filter(Boolean).join(", ");
  state.sentWhat = what; // the PC answers Received with the same counts
  state.sent = lines.map((l) => l.id);
  state.sentAt = Object.fromEntries(lines.map((l) => [l.id, lineAt(l)]));
  state.sentTasks = tasks.map(({ id, text, state: st, important, snooze, note }) => ({ id, snap: { text, state: st, important, snooze, note } }));
  persist();
  render();
  let i = 0;
  const show = () => {
    const q = qrcode(0, "M");
    q.addData(frames[i], "Byte");
    q.make();
    els.qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    els.qrCount.textContent = what;
    els.qrInfo.textContent = frames.length > 1 ? `code ${i + 1} of ${frames.length}, cycling` : "one code";
    i = (i + 1) % frames.length;
  };
  show();
  els.sheet.hidden = false;
  if (frames.length > 1) cycle = setInterval(show, 250);
  try { wake = await navigator.wakeLock?.request("screen"); } catch { /* optional */ }
}

export function closeSheet() {
  sheetMode = "";
  clearInterval(cycle);
  cycle = null;
  els.sheet.hidden = true;
  setTimeout(() => { if (els.sheet.hidden) els.qr.replaceChildren(); }, FADE_MS + 50); // after the fade
  wake?.release?.().catch(() => {});
  wake = null;
}

export async function dropSent() {
  const sent = new Set(state.sent);
  const gone = state.lines.filter((l) => sent.has(l.id));
  const tasks = state.sentTasks.filter((t) => state.laptop.entries.some((e) => e.id === t.id));
  if (!gone.length && !tasks.length) return;
  const what = [gone.length ? plural(gone.length, "line") : "", tasks.length ? plural(tasks.length, "PC task") : ""].filter(Boolean).join(", ");
  if (!(await ask("Did the PC say Received with these counts?\nIf it said Incomplete or asked you to decide, answer Not yet.", "Yes, it did", "Not yet", `Sent: ${state.sentWhat || what}`))) return;
  // The laptop has them now. A line stays on the phone: a later change on either side syncs again.
  for (const l of gone) { l.synced = state.sentAt[l.id] ?? lineAt(l); delete state.wins[l.id]; }
  const stamp = Math.floor(Date.now() / 1000);
  for (const t of tasks) {
    const e = state.laptop.entries.find((x) => x.id === t.id);
    if (!e) continue;
    // Done and dropped tasks are closed on the laptop now: they leave the phone unless changed again since.
    if ((t.snap.state === "done" || t.snap.state === "dropped") && lapState(e) === t.snap.state) {
      state.laptop.entries = state.laptop.entries.filter((x) => x !== e);
      delete state.notes["laptop:" + e.id];
      continue;
    }
    e.base = { status: t.snap.state, important: t.snap.important, snooze: t.snap.snooze, text: t.snap.text, note: t.snap.note };
    e.mod = stamp; // the laptop's change time is now at or before this
  }
  state.sent = [];
  state.sentWhat = "";
  state.sentAt = {};
  state.sentTasks = [];
  persist();
  render();
  toast(`${what} synced.`);
}

// Brings back the most recently dropped batch. They stay marked unsent, so a new scan sends them again
// (the laptop skips ids it already has).
function undoDrop() {
  if (!state.dropped.length) return;
  const at = Math.max(...state.dropped.map((l) => l.droppedAt));
  const back = state.dropped.filter((l) => l.droppedAt === at);
  state.dropped = state.dropped.filter((l) => l.droppedAt !== at);
  for (const l of back) l.droppedAt = null;
  state.lines.push(...back);
  state.lines.sort((a, b) => a.created - b.created);
  persist();
  render();
  toast(`${plural(back.length, "line")} back on the list.`);
}

export function chipAction() {
  const pending = state.sentTasks.some((t) => state.laptop.entries.some((e) => e.id === t.id));
  if (pending || state.sent.some((id) => state.lines.some((l) => l.id === id))) dropSent();
  else undoDrop();
}
