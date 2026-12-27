// Get from PC.
import { bareText, planBack, retext } from "../compose.js";
import { FrameCollector } from "../frames.js";
import { renderSuggest } from "./composer.js";
import { els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { filter, lapNote, lineNote, lineState } from "./items.js";
import { render } from "./list.js";
import { updateHint } from "./pc-version.js";
import { applyMessage, chipAction, closeSheet, dropSent, notePc, openSheet, sheetMode, showHint } from "./send.js";
import { persist, state } from "./store.js";
import { brief, plural } from "./util.js";
import { pairWifi } from "./wifi-sync.js";

// ---- get from laptop: the camera reads the codes the laptop shows
let scanStream = null;
let scanTimer = null;
let scanBusy = false;
const collector = new FrameCollector(["L1", "L2", "L3", "v7"]);

export async function openScan() {
  collector.reset();
  els.scanBar.style.width = "0";
  els.scanInfo.textContent = "Starting the camera…";
  els.scan.hidden = false;
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch {
    els.scanInfo.textContent = "No camera access. Allow the camera for this page, then try again.";
    return;
  }
  if (els.scan.hidden) { stopScan(); return; }
  els.scanVideo.srcObject = scanStream;
  await els.scanVideo.play().catch(() => {});
  els.scanInfo.textContent = "In TinkerBell: Phone, Send to phone. Hold steady.";
  scanTimer = setInterval(scanTick, 120);
}

export function stopScan() {
  clearInterval(scanTimer);
  scanTimer = null;
  scanStream?.getTracks().forEach((t) => t.stop());
  scanStream = null;
  els.scanVideo.srcObject = null;
}

export function closeScan() { stopScan(); els.scan.hidden = true; }

async function scanTick() {
  const v = els.scanVideo;
  if (scanBusy || !v.videoWidth) return;
  scanBusy = true;
  try {
    const c = els.scanCanvas;
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(v, 0, 0);
    const code = globalThis.jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "dontInvert" });
    if (!code) return;
    if (code.data.startsWith('{') && code.data.includes('"tinkerbell_pair"')) {
      closeScan(); await pairWifi(code.data); return;
    }
    const r = await collector.add(code.data);
    if (r.status === "progress") {
      els.scanBar.style.width = `${(r.got / r.count) * 100}%`;
      els.scanInfo.textContent = `${r.got} of ${r.count} codes.`;
    } else if (r.status === "error") {
      els.scanBar.style.width = "0";
      els.scanInfo.textContent =
        r.reason === "version"
          ? "This code uses a format this app does not know. Check that the app and TinkerBell for PC are both up to date."
          : "That code was damaged or not from the PC. Keep pointing, it tries again.";
    } else if (r.status === "done") {
      closeScan();
      if (r.sync) await applyMessage(r.sync);
      else {
        // An older-format transfer from a PC that speaks the sync message: from now on Send to PC uses it.
        if (r.outbox.peer) notePc(r.outbox.peer);
        applyOutbox(r.outbox);
      }
    }
  } finally {
    scanBusy = false;
  }
}

// The laptop's lists replace the phone's. Entries stay on the phone until ticked and confirmed,
// so one the laptop no longer lists (confirmed there) is kept; ticks are kept too.
function applyOutbox(o) {
  const old = new Map(state.laptop.entries.map((e) => [e.id, e]));
  // The laptop's values replace the phone's, except what the phone changed and has not sent yet.
  const incoming = o.entries.map((e) => {
    const was = old.get(e.id);
    // A copy that is not newer than the phone's own is refused: the laptop sends its entries every time.
    if (was && e.modified && e.modified <= (was.mod || 0)) return was;
    const base = { status: e.waiting ? "waiting" : "open", important: !!e.important, snooze: e.snooze || null, text: e.text, note: e.note || "" };
    const cur = { ...base };
    delete cur.note;
    if (was) for (const k of Object.keys(cur)) if (was[k] !== was.base[k]) cur[k] = was[k];
    // The note lives in state.notes: the laptop's wins unless the phone changed it and has not sent it yet.
    if (!was || lapNote(was) === (was.base.note || "")) {
      if (base.note) state.notes["laptop:" + e.id] = base.note;
      else delete state.notes["laptop:" + e.id];
    }
    const timing = Math.max(e.timing ?? e.modified ?? 0, was?.timing || 0);
    if (was) {
      const done = was.done;
      Object.assign(was, { due: e.due, ...cur, base, mod: e.modified || 0, timing });
      if (done) was.done = true;
      return was;
    }
    return { id: e.id, due: e.due, done: false, ...cur, base, mod: e.modified || 0, at: 0, timing };
  });
  const fresh = incoming.filter((e) => !old.has(e.id)).length;
  const ids = new Set(incoming.map((e) => e.id));
  state.laptop.stamp = o.stamp || null;
  state.laptop.dbId = o.dbId || null;
  state.laptop.tags = o.tags;
  state.laptop.persons = o.persons;
  state.laptop.entries = [...incoming, ...state.laptop.entries.filter((e) => !ids.has(e.id))];
  persist();
  if (incoming.length && filter.status === "done") filter.status = "open";
  render();
  renderSuggest();
  // A big green Received with the entry count the PC showed before, then a short summary.
  const newOnes = incoming.filter((e) => !old.has(e.id)).map((e) => `• ${e.text.length > 40 ? e.text.slice(0, 39) + "…" : e.text}`);
  const more = fresh > 5 ? [`… and ${fresh - 5} more`] : [];
  const hint = updateHint(o.pc);
  persist();
  ask(
    [`${plural(o.tags.length, "tag")}, ${plural(o.persons.length, "person", "people")}, ${plural(fresh, "new entry", "new entries")}.`, ...newOnes.slice(0, 5), ...more, ...(hint ? ["", hint] : [])].join("\n"),
    "Got it",
    "",
    `Received: ${plural(o.entries.length, "entry", "entries")}`,
    "ok",
  ).then(() => offerBack(o.lines || []));
}

// Phone lines the PC changed since the last agreement (tagged FromPhone there): one sheet, the newer change wins.
// Both sides changed: the newer stamp is pre-selected; a phone win is sent back marked, so the PC does not ask again.
async function offerBack(pcLines) {
  const plan = planBack(pcLines, state.lines, lineNote, lineState);
  if (!plan.length) return;
  const lineOf = (x) => state.lines.find((l) => l.id === x.id);
  const rows = plan.slice(0, 5).map((x) => `• ${brief(lineOf(x).text)}${x.conflict ? (x.newest === "pc" ? " (PC is newer)" : " (phone is newer)") : ""}`);
  const more = plan.length > 5 ? [`… and ${plan.length - 5} more`] : [];
  const text = ["Update these lines from the PC? Where both changed, the newer change wins.", ...rows, ...more].join("\n");
  if (!(await ask(text, "Update", "Not now", `${plural(plan.length, "line")} changed on the PC`))) return;
  let n = 0;
  for (const x of plan) {
    const l = lineOf(x);
    if (x.newest === "phone") { state.wins[l.id] = x.pc.modified; continue; }
    const p = x.pc;
    const at = p.modified * 1000;
    if (bareText(l.text) !== p.text) l.text = retext(l.text, p.text);
    l.drop = p.state === "dropped" ? at : null;
    l.done = p.state === "done" ? at : null;
    l.waiting = p.state === "waiting";
    if (p.note) state.notes["own:" + l.id] = p.note;
    else delete state.notes["own:" + l.id];
    l.at = Date.now(); // sent back with the next Send to PC, so the PC knows the phone agrees
    state.sent = state.sent.filter((id) => id !== l.id);
    delete state.wins[l.id];
    n += 1;
  }
  persist();
  render();
  renderSuggest();
  toast(n ? `${plural(n, "line")} updated from the PC.` : "Kept your phone version.");
}

export function initReceive() {
  els.get.addEventListener("click", openScan);
  els.scanClose.addEventListener("click", closeScan);

  els.send.addEventListener("click", openSheet);
  els.closeSheet.addEventListener("click", async () => { const sync7 = sheetMode === "sync"; closeSheet(); if (!sync7) await dropSent(); });
  els.done.addEventListener("click", async () => { const sync7 = sheetMode === "sync"; closeSheet(); if (!sync7) await dropSent(); });
  els.hintClose.addEventListener("click", () => showHint(""));
  els.clearSent.addEventListener("click", chipAction);
}
