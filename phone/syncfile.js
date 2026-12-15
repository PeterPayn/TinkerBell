// SY2 sync file: the PF2 message carried by one file (docs/phone-capture.md, "Sync file"). Pure module: it takes the
// file's text and returns the new text; the app decides where the file lives. Same bytes as
// crates/tinkerbell-core/src/sync_file.rs (shared fixture tools/sync-cases.json). Run: node tools/syncfile.test.mjs
import { engine, makeMessage, receiveMessage, MESSAGE_VERSION } from "./sync.js";

export const FILE_VERSION = 1;
const ITERATIONS = 100000;
const SALT = "tinkerbell-sync-file-v1";
const enc = new TextEncoder(), dec = new TextDecoder();
const toHex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const fromHex = (s) => (/^([0-9a-f]{2})*$/i.test(s) ? Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16)) : null);
const aad = (device, counter) => enc.encode(`${device}|${counter}`);

/** The AES key for a sync code (PBKDF2-HMAC-SHA256, fixed salt). */
export async function deriveKey(code, extractable = false) {
  const base = await crypto.subtle.importKey("raw", enc.encode(code), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: enc.encode(SALT), iterations: ITERATIONS }, base,
    { name: "AES-GCM", length: 256 }, extractable, ["encrypt", "decrypt"]);
}

export async function sealSection(key, device, counter, body, nonce = crypto.getRandomValues(new Uint8Array(12))) {
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: aad(device, counter) }, key, enc.encode(JSON.stringify(body)));
  return { counter, nonce: toHex(nonce), data: toHex(data) };
}

/** The section's body, or null when it does not open (another sync code, or damaged). */
export async function openSection(key, device, section) {
  try {
    const iv = fromHex(section.nonce), data = fromHex(section.data);
    if (!iv || iv.length !== 12 || !data) return null;
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad(device, section.counter) }, key, data);
    return JSON.parse(dec.decode(plain));
  } catch { return null; }
}

/** The file's sections. Empty text is a new file; anything else must be a TinkerBell sync file. */
export function parseFile(text) {
  if (!text || !text.trim()) return { tinkerbell_sync: FILE_VERSION, sections: {} };
  let f;
  try { f = JSON.parse(text); } catch { f = null; }
  if (!f || typeof f.tinkerbell_sync !== "number" || typeof f.sections !== "object") throw new Error("This is not a TinkerBell sync file.");
  if (f.tinkerbell_sync > FILE_VERSION) throw new Error("This sync file is from a newer TinkerBell. Update this app.");
  return f;
}

/** Newer section per device wins; used for the copies a cloud app leaves after a clash. */
export function mergeFiles(into, other) {
  for (const [dev, s] of Object.entries(other.sections)) if (!(into.sections[dev]?.counter >= s.counter)) into.sections[dev] = s;
}

/**
 * One round: read the other devices' sections, apply what they hold for us, then write our own section (and only that).
 * `extra` are texts of conflict copies to merge first. Returns `{ text, report }`; the caller saves `text` to the file.
 * The bookkeeping (what we wrote, what we read) lives in `doc.syncEngine.file`.
 */
export async function runFile(doc, text, code, now, extra = []) {
  if (!code || !code.trim()) throw new Error("Set a sync code first.");
  const e = engine(doc), me = e.device;
  const st = (e.file ??= { written: 0, seen: {} });
  const key = await deriveKey(code);
  const file = parseFile(text);
  file.tinkerbell_sync = FILE_VERSION;
  let copies = 0;
  for (const t of extra) { try { mergeFiles(file, parseFile(t)); copies += 1; } catch { /* not ours: leave it */ } }
  const report = { read: 0, created: 0, updated: 0, deleted: 0, conflicts: 0, unreadable: 0, rewritten: false, copies, hint: false };
  const mine = file.sections[me]?.counter ?? 0;
  report.rewritten = st.written > 0 && mine < st.written;
  const partners = [];
  for (const [dev, s] of Object.entries(file.sections)) {
    if (dev === me) continue;
    const body = await openSection(key, dev, s);
    if (!body) { report.unreadable += 1; continue; }
    e.partners[dev] ??= { name: "", lastSent: null, lastReceived: null, links: {}, conflicts: {} };
    if (body.name) e.partners[dev].name = body.name;
    partners.push(dev);
    if (s.counter <= (st.seen[dev] ?? 0)) continue;
    report.read += 1;
    const msg = body.to?.[me];
    if (msg) {
      const r = receiveMessage(doc, msg, now);
      for (const k of ["created", "updated", "deleted", "conflicts"]) report[k] += r[k];
      report.hint ||= r.hint;
    }
    st.seen[dev] = s.counter;
  }
  const to = {};
  for (const dev of partners) to[dev] = makeMessage(doc, dev, now);
  const counter = Math.max(mine, st.written) + 1;
  file.sections[me] = await sealSection(key, me, counter, { name: e.name, to });
  st.written = counter;
  st.last = now;
  return { text: JSON.stringify(file, null, 2), report };
}

/** One plain sentence for what a round did (both apps use it). */
export function fileSummary(r) {
  if (r.unreadable && !r.read) return "Another device in the file uses a different sync code, so nothing was read.";
  const parts = [];
  const n = (k, w) => { if (r[k]) parts.push(`${r[k]} ${w}`); };
  n("created", r.created === 1 ? "new task" : "new tasks");
  n("updated", r.updated === 1 ? "task updated" : "tasks updated");
  n("deleted", r.deleted === 1 ? "task deleted" : "tasks deleted");
  n("conflicts", r.conflicts === 1 ? "task changed on both sides" : "tasks changed on both sides");
  let s = parts.length ? `Synced: ${parts.join(", ")}.` : r.read ? "Synced. Nothing new." : "Synced. No news from the other device.";
  if (r.rewritten) s += " The cloud app had undone the last write, so it was written again.";
  if (r.unreadable) s += " One device uses a different sync code and was skipped.";
  return s;
}

export { MESSAGE_VERSION };
