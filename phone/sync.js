// PF2: the phone's sync engine. The same rules as crates/tinkerbell-core/src/sync.rs, and the same message format
// (version 7), so a message from either side reads on the other. Pure functions on the saved document: nothing
// here touches the page, the clock or storage. `tools/sync-cases.json` is the shared fixture for both engines.
//
// Every transfer is one-way and complete on its own. A message carries every linked task the partner has not yet
// shown it holds, plus this device's state summary (a short hash per linked task). Receiving the same message twice
// changes nothing. Per field, three ways (agreed state, ours, theirs): only one side changed means that side wins;
// both changed it differently is a conflict (ours stays until the user decides). Tags and people merge per element.
import { makeTask } from "./tasks.js";

export const MESSAGE_VERSION = 7;
export const HINT_AT = 3;
export const FIELD_NAMES = ["text", "description", "status", "important", "private", "follow_up_at", "snooze_until",
  "snooze_never", "handed_to", "tags", "people"];

const FS = "\u001f";
const flag = (b) => (b ? "1" : "0");
const orEmpty = (v) => (v == null ? "" : String(v));
const sorted = (set) => [...set].sort();

/** One field as text, the way `canon` and conflicts write it. Sets are written sorted, joined by commas. */
export function show(fields, name) {
  switch (name) {
    case "important": case "private": case "snooze_never": return flag(fields[name]);
    case "follow_up_at": case "snooze_until": case "handed_to": return orEmpty(fields[name]);
    case "tags": case "people": return sorted(fields[name]).join(",");
    default: return String(fields[name]);
  }
}

export const canon = (fields) => FIELD_NAMES.map((n) => show(fields, n)).join(FS);

/** 64-bit FNV-1a of the UTF-8 bytes, 16 lower-case hex digits. */
export function fnv(text) {
  let h = 0xcbf29ce484222325n;
  for (const b of new TextEncoder().encode(text)) h = ((h ^ BigInt(b)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return h.toString(16).padStart(16, "0");
}

export const stateHash = (fields, deleted) => (deleted ? "deleted" : fnv(canon(fields)));

/** The same fields with arrays turned into sets (messages and the fixture carry arrays). */
export const fieldsFrom = (f) => ({ ...f, tags: new Set(f.tags), people: new Set(f.people) });
export const fieldsOut = (f) => ({ ...f, tags: sorted(f.tags), people: sorted(f.people) });

/** Three-way merge. `base` is null until the first answer: then any difference conflicts and sets are united. */
export function merge3(base, local, remote) {
  const out = { ...local, tags: new Set(local.tags), people: new Set(local.people) };
  const conflicts = [];
  let localNewer = 0;
  for (const field of FIELD_NAMES) {
    const l = show(local, field), r = show(remote, field);
    if (l === r) continue;
    if (field === "tags" || field === "people") {
      const bs = base ? base[field] : null;
      const all = new Set([...local[field], ...remote[field], ...(bs ?? [])]);
      const merged = new Set();
      for (const x of all) {
        const inl = local[field].has(x), inr = remote[field].has(x);
        const keep = inl === inr ? inl : bs ? (bs.has(x) === inr ? inl : inr) : true;
        if (keep) merged.add(x);
      }
      out[field] = merged;
      if (base && show(base, field) === r) localNewer += 1;
      continue;
    }
    const b = base ? show(base, field) : null;
    if (b === r) localNewer += 1;
    else if (b === l) out[field] = remote[field];
    else conflicts.push({ field, remote: r });
  }
  return { fields: out, conflicts, localNewer };
}

// ----- the saved document ------------------------------------------------------------------------------------------

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
export const newUid = () => hex(16);

/** The engine's own part of the saved document; made on first use. Tasks get a `uid` the first time they are linked. */
export function engine(doc, name = "Phone") {
  doc.syncEngine ??= { device: newUid(), name, partners: {}, lists: { tags: {}, persons: {} } };
  return doc.syncEngine;
}

function partnerOf(doc, id, name = "") {
  const e = engine(doc);
  const p = (e.partners[id] ??= { name: "", lastSent: null, lastReceived: null, links: {}, conflicts: {} });
  if (name) p.name = name;
  return p;
}

const deletedTask = (t) => t.deleted_at != null || t.archived_at != null;

function listUid(doc, kind, name) {
  const lists = engine(doc).lists[kind];
  const key = name.toLowerCase();
  return (lists[key] ??= { uid: newUid(), name }).uid;
}

/** The synced fields of a task as they are now. */
export function taskFields(doc, task) {
  return {
    text: task.text, description: task.description ?? "", status: task.status === "waiting" || task.status === "done" ? task.status : "open",
    important: !!task.important, private: !!task.private, follow_up_at: task.follow_up_at ?? null,
    snooze_until: task.snooze_until ?? null, snooze_never: !!task.snooze_never, handed_to: task.handed_to ?? null,
    tags: new Set((task.tags ?? []).map((n) => listUid(doc, "tags", n))),
    people: new Set((task.persons ?? []).map((n) => listUid(doc, "persons", n))),
  };
}

/** Links a task to a partner: from now on it is part of every transfer. Linking twice changes nothing. */
export function linkTask(doc, partnerId, task) {
  task.uid ??= newUid();
  const p = partnerOf(doc, partnerId);
  p.links[task.uid] ??= { base: null, peerHash: null };
}

export function unlinkTask(doc, partnerId, task) {
  const p = partnerOf(doc, partnerId);
  delete p.links[task.uid];
  delete p.conflicts[task.uid];
}

const byUid = (doc, uid) => doc.tasks.find((t) => t.uid === uid);

/** The message for one partner. Tasks made on the phone are linked on the way. */
export function makeMessage(doc, partnerId, now, { sendPrivate = true } = {}) {
  const e = engine(doc);
  const p = partnerOf(doc, partnerId);
  for (const t of doc.tasks) if (t.origin === "phone" && !deletedTask(t)) linkTask(doc, partnerId, t);
  const entries = [], summary = {};
  for (const [uid, link] of Object.entries(p.links)) {
    const t = byUid(doc, uid);
    if (!t) continue;
    const fields = taskFields(doc, t);
    const deleted = deletedTask(t);
    if (fields.private && !sendPrivate && !deleted) continue;
    const hash = stateHash(fields, deleted);
    if (link.peerHash !== hash) entries.push({ uid, deleted, at: Math.trunc(t.modified_at ?? now), fields: fieldsOut(fields) });
    summary[uid] = hash;
  }
  p.lastSent = now;
  const items = (kind) => Object.values(e.lists[kind]).map((x) => ({ uid: x.uid, name: x.name, color: null, folder: null }));
  return { v: MESSAGE_VERSION, device: e.device, name: e.name, sent_at: now, folders: [], tags: items("tags"),
    people: items("persons"), entries, summary };
}

function takeList(doc, kind, items) {
  const lists = engine(doc).lists[kind];
  const map = new Map();
  for (const it of items) {
    const known = Object.values(lists).find((x) => x.uid === it.uid) ?? lists[it.name.toLowerCase()];
    if (known) { map.set(it.uid, known.uid); continue; }
    lists[it.name.toLowerCase()] = { uid: it.uid, name: it.name };
    map.set(it.uid, it.uid);
  }
  return map;
}

function namesOf(doc, kind, uids) {
  const lists = Object.values(engine(doc).lists[kind]);
  return [...uids].map((u) => lists.find((x) => x.uid === u)?.name).filter(Boolean);
}

function writeTask(doc, task, fields, now) {
  task.text = fields.text; task.description = fields.description; task.status = fields.status;
  task.important = fields.important; task.private = fields.private; task.follow_up_at = fields.follow_up_at;
  task.snooze_until = fields.snooze_until; task.snooze_never = fields.snooze_never; task.handed_to = fields.handed_to;
  task.tags = namesOf(doc, "tags", fields.tags); task.persons = namesOf(doc, "persons", fields.people);
  task.closed_at = fields.status === "done" ? (task.closed_at ?? now) : null;
  task.modified_at = now;
}

/** Takes a message in. Changes `doc` (the caller saves it). Idempotent. Returns the report the PC also gives. */
export function receiveMessage(doc, msg, now) {
  const e = engine(doc);
  if (!msg.device || msg.device === e.device) throw new Error("The message is from this device.");
  if (msg.v < MESSAGE_VERSION) throw new Error("Message version " + msg.v + " is not understood.");
  const p = partnerOf(doc, msg.device, msg.name);
  p.lastReceived = now;
  const tags = takeList(doc, "tags", msg.tags), people = takeList(doc, "persons", msg.people);
  const report = { created: 0, updated: 0, deleted: 0, conflicts: 0, behind: 0, hint: false };
  const shown = {};
  for (const s of msg.entries) {
    shown[s.uid] = stateHash(fieldsFrom(s.fields), s.deleted);
    const remote = fieldsFrom(s.fields);
    remote.tags = new Set([...remote.tags].map((u) => tags.get(u) ?? u));
    remote.people = new Set([...remote.people].map((u) => people.get(u) ?? u));
    takeEntry(doc, p, msg.device, s, remote, now, report);
  }
  for (const [uid, hash] of Object.entries(msg.summary)) {
    const link = p.links[uid], t = byUid(doc, uid);
    if (!link || !t) continue;
    link.peerHash = shown[uid] ?? hash;
    const fields = taskFields(doc, t);
    if (!deletedTask(t) && stateHash(fields, false) === hash) {
      link.base = fieldsOut(fields);
      delete p.conflicts[uid];
    }
  }
  report.hint = report.conflicts + report.behind >= HINT_AT;
  return report;
}

function takeEntry(doc, p, partnerId, s, remote, now, report) {
  p.links[s.uid] ??= { base: null, peerHash: null };
  const link = p.links[s.uid];
  const base = link.base ? fieldsFrom(link.base) : null;
  const task = byUid(doc, s.uid);
  const conflict = (field, value) => { (p.conflicts[s.uid] ??= {})[field] = value; report.conflicts += 1; };
  if (!task) {
    if (s.deleted) return;
    const made = makeTask({ id: "u:" + s.uid, text: remote.text, created_at: now }, "pc", { dbId: partnerId });
    made.uid = s.uid;
    writeTask(doc, made, remote, now);
    doc.tasks.push(made);
    link.base = fieldsOut(remote);
    report.created += 1;
    return;
  }
  const localDeleted = deletedTask(task);
  const local = taskFields(doc, task);
  if (localDeleted || s.deleted) {
    if (localDeleted && s.deleted) return;
    const same = !!base && canon(base) === canon(s.deleted ? local : remote);
    if (s.deleted && same) {
      task.deleted_at = now; task.archived_at = now;
      report.deleted += 1;
    } else if (s.deleted || !same) {
      conflict("deleted", s.deleted ? "deleted" : canon(remote));
    }
    return;
  }
  const merged = merge3(base, local, remote);
  if (canon(merged.fields) !== canon(local)) {
    writeTask(doc, task, merged.fields, now);
    report.updated += 1;
  }
  delete p.conflicts[s.uid];
  for (const c of merged.conflicts) (p.conflicts[s.uid] ??= {})[c.field] = c.remote;
  if (merged.conflicts.length === 0) link.base = fieldsOut(merged.fields);
  else report.conflicts += 1;
  if (merged.localNewer > 0 && merged.conflicts.length === 0) report.behind += 1;
}

/** Open conflicts with a partner: [{ uid, field, remote }]. */
export function openConflicts(doc, partnerId) {
  const p = partnerOf(doc, partnerId);
  return Object.entries(p.conflicts).flatMap(([uid, fields]) => Object.entries(fields).map(([field, remote]) => ({ uid, field, remote })));
}
