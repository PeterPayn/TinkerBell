// PF2: the phone's sync engine. The same rules as crates/tinkerbell-core/src/sync.rs, and the same message format
// (version 7), so a message from either side reads on the other. Pure functions on the saved document: nothing
// here touches the page, the clock or storage. `tools/sync-cases.json` is the shared fixture for both engines.
//
// Every transfer is one-way and complete on its own. A message carries every linked task the partner has not yet
// shown it holds, plus this device's state summary (a short hash per linked task). Receiving the same message twice
// changes nothing. Per field, three ways (agreed state, ours, theirs): only one side changed means that side wins;
// both changed it differently is a conflict (ours stays until the user decides). Tags and people merge per element.
import { makeTask } from "./tasks.js";
import { nextDate, refreshRaw } from "./task-edit.js";
import { localToday } from "./compose.js";

export const MESSAGE_VERSION = 7;
export const HINT_AT = 3;
export const FIELD_NAMES = ["text", "description", "status", "important", "private", "follow_up_at", "snooze_until",
  "snooze_never", "handed_to", "tags", "people", "repeat"];

const FS = "\u001f";

/** A repeat rule as the text both engines compare: daily, weekdays, weekly:<0-6>, monthly:<1-31>, or "" for none. */
export function ruleText(rule) {
  if (!rule) return "";
  if (rule.kind === "weekly") return "weekly:" + (((rule.weekday ?? 1) % 7 + 7) % 7);
  if (rule.kind === "monthly") return "monthly:" + Math.min(31, Math.max(1, rule.month_day ?? 1));
  return rule.kind === "weekdays" ? "weekdays" : rule.kind === "daily" ? "daily" : "";
}

/** The rule for that text; "" or unknown text means no repeat. */
export function ruleFrom(text) {
  const [word, n] = String(text ?? "").split(":");
  const num = n === undefined ? NaN : Number(n);
  if (word === "daily" || word === "weekdays") return { kind: word };
  if (word === "weekly" && Number.isInteger(num) && num >= 0 && num <= 6) return { kind: "weekly", weekday: num };
  if (word === "monthly" && Number.isInteger(num) && num >= 1 && num <= 31) return { kind: "monthly", month_day: num };
  return null;
}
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
export function merge3(base, local, remote, decided = []) {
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
    if (decided.includes(field)) { out[field] = remote[field]; continue; } // the sender settled it with "keep mine"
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
    repeat: ruleText(task.repeat),
  };
}

/** Links a task to a partner: from now on it is part of every transfer. Linking twice changes nothing. */
export function linkTask(doc, partnerId, task) {
  task.uid ??= newUid();
  const p = partnerOf(doc, partnerId);
  p.links[task.uid] ??= { base: null, peerHash: null };
}

/** "Keep my changes on this phone" for a linked task: on or off. Off sends the phone's version at the next transfer. */
export function setKeepMine(doc, partnerId, task, on) {
  linkTask(doc, partnerId, task);
  const link = partnerOf(doc, partnerId).links[task.uid];
  if (on) link.mine = true; else { delete link.mine; link.peerHash = null; }
}

/** How a task stands with the PC, for the mark in the list: null (not on the PC), "both", "pending" (a change, or a new
 * task, waits for the next Send to PC) or "to_phone" (this phone keeps its own changes). */
export function phoneMark(doc, partnerId, task) {
  const link = engine(doc).partners?.[partnerId]?.links?.[task.uid];
  if (!link) return task.origin === "phone" && !task.noSync && !deletedTask(task) ? "pending" : null;
  if (link.mine) return "to_phone";
  return link.peerHash === stateHash(taskFields(doc, task), deletedTask(task)) ? "both" : "pending";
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
  for (const t of doc.tasks) if (t.origin === "phone" && !t.noSync && !deletedTask(t)) linkTask(doc, partnerId, t);
  const entries = [], summary = {}, oneWay = [];
  for (const [uid, link] of Object.entries(p.links)) {
    const t = byUid(doc, uid);
    if (!t) continue;
    if (link.mine) {
      // "Keep my changes on this phone": nothing of this task goes to the PC; the ack names what the PC last showed.
      oneWay.push(uid);
      if (link.base) summary[uid] = stateHash(fieldsFrom(link.base), false);
      continue;
    }
    const fields = taskFields(doc, t);
    const deleted = deletedTask(t);
    if (fields.private && !sendPrivate && !deleted) continue;
    const hash = stateHash(fields, deleted);
    if (link.peerHash !== hash) {
      const entry = { uid, deleted, at: Math.trunc(t.modified_at ?? now), fields: fieldsOut(fields) };
      if (link.decided?.length) entry.decided = [...link.decided];
      if (t.origin === "phone" && t.id) entry.phone_id = String(t.id);
      entries.push(entry);
    }
    summary[uid] = hash;
  }
  p.lastSent = now;
  const items = (kind) => Object.values(e.lists[kind]).map((x) => ({ uid: x.uid, name: x.name, color: null, folder: null }));
  return { v: MESSAGE_VERSION, device: e.device, name: e.name, sent_at: now, folders: [], tags: items("tags"),
    people: items("persons"), entries, summary, ...(oneWay.length ? { one_way: oneWay } : {}) };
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

/** Deleted the way the phone's own Delete does it (grey row, Undo): deleted_at set, status done. */
function dropTask(task, now) {
  task.deleted_at = now; task.status = "done"; task.modified_at = now;
  if (task.sync) task.sync.phone_changed = now * 1000;
}
function undropTask(task, now) {
  task.deleted_at = null; task.archived_at = null;
  task.status = task.closed_at ? "done" : task.legacy?.waiting ? "waiting" : "open";
  task.modified_at = now;
}

function writeTask(doc, task, fields, now) {
  task.text = fields.text; task.description = fields.description; task.status = fields.status;
  task.important = fields.important; task.private = fields.private; task.follow_up_at = fields.follow_up_at;
  task.snooze_until = fields.snooze_until; task.snooze_never = fields.snooze_never; task.handed_to = fields.handed_to;
  task.tags = namesOf(doc, "tags", fields.tags); task.persons = namesOf(doc, "persons", fields.people);
  if (ruleText(task.repeat) !== (fields.repeat ?? "")) {
    const rule = ruleFrom(fields.repeat);
    task.repeat = rule;
    task.schedule = rule ? { ...task.schedule, id: task.schedule?.id ?? `phone:${task.id}`, rule, next_date: nextDate(rule, localToday(new Date(now * 1000))), paused: false, asked: false } : null;
  }
  task.closed_at = fields.status === "done" ? (task.closed_at ?? now) : null;
  task.modified_at = now;
  // What the screens and the older QR formats read: the same task, written the way a local edit writes it.
  task.due_date = fields.follow_up_at ? localToday(new Date(fields.follow_up_at * 1000)) : null;
  if (task.legacy) { task.legacy.waiting = fields.status === "waiting"; task.legacy.laptop_status = fields.status; }
  if (task.sync) task.sync.phone_changed = now * 1000;
  refreshRaw(task);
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
  for (const uid of msg.left ?? []) {
    const t = byUid(doc, uid);
    if (t) { unlinkTask(doc, msg.device, t); t.noSync = true; }
  }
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
    if (link.mine) continue;
    const fields = taskFields(doc, t);
    if (!deletedTask(t) && stateHash(fields, false) === hash) {
      link.base = fieldsOut(fields);
      delete link.decided;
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
  if (task?.noSync) delete task.noSync; // the PC sends it again: it was put back on the phone
  const conflict = (field, value) => { (p.conflicts[s.uid] ??= {})[field] = value; report.conflicts += 1; };
  if (!task) {
    if (s.deleted) return;
    const made = makeTask({ id: "u:" + s.uid, text: remote.text, created_at: now }, "pc", { dbId: partnerId });
    made.uid = s.uid;
    writeTask(doc, made, remote, now);
    // The saved document adds it where the screens look (the app gives `addTask`); a plain document just collects it.
    if (doc.addTask) doc.addTask(made); else doc.tasks.push(made);
    link.base = fieldsOut(remote);
    report.created += 1;
    return;
  }
  const localDeleted = deletedTask(task);
  const local = taskFields(doc, task);
  if (link.mine) {
    // The PC leads, the phone keeps what only it changed: a delete arrives, and per field a value the phone did not
    // change is taken; where both changed the same field the PC's value wins (no question, no copy).
    if (s.deleted) { if (!localDeleted) { dropTask(task, now); report.deleted += 1; } return; }
    if (localDeleted) { link.base = fieldsOut(remote); return; }
    const merged = merge3(base, local, remote, []);
    const out = { ...merged.fields, tags: new Set(merged.fields.tags), people: new Set(merged.fields.people) };
    for (const c of merged.conflicts) {
      out[c.field] = c.field === "tags" || c.field === "people" ? new Set(remote[c.field]) : remote[c.field];
    }
    if (canon(out) !== canon(local)) { writeTask(doc, task, out, now); report.updated += 1; }
    link.base = fieldsOut(remote);
    delete p.conflicts[s.uid];
    return;
  }
  if ((s.decided ?? []).includes("deleted") && localDeleted !== !!s.deleted) {
    if (s.deleted) { dropTask(task, now); report.deleted += 1; }
    else { undropTask(task, now); writeTask(doc, task, remote, now); report.updated += 1; }
    return;
  }
  if (localDeleted || s.deleted) {
    if (localDeleted && s.deleted) return;
    const same = !!base && canon(base) === canon(s.deleted ? local : remote);
    if (s.deleted && same) {
      dropTask(task, now);
      report.deleted += 1;
    } else if (s.deleted || !same) {
      conflict("deleted", s.deleted ? "deleted" : canon(remote));
    }
    return;
  }
  const merged = merge3(base, local, remote, s.decided ?? []);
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

// ----- PF3: Decide, hint and status line ---------------------------------------------------------------------------

/** One field set from the text `show` writes (a conflict keeps the partner's value that way). */
export function setFromText(fields, name, text) {
  switch (name) {
    case "important": case "private": case "snooze_never": fields[name] = text === "1"; break;
    case "follow_up_at": case "snooze_until": fields[name] = text === "" || Number.isNaN(Number(text)) ? null : Number(text); break;
    case "handed_to": fields[name] = text === "" ? null : text; break;
    case "tags": case "people": fields[name] = new Set(text.split(",").filter(Boolean)); break;
    default: fields[name] = text;
  }
}

/** The reverse of `canon`: the whole state a deleted-against-changed conflict carries. */
export function fieldsFromCanon(text) {
  const parts = text.split(FS);
  if (parts.length !== FIELD_NAMES.length) return null;
  const f = { text: "", description: "", status: "open", important: false, private: false, follow_up_at: null,
    snooze_until: null, snooze_never: false, handed_to: null, tags: new Set(), people: new Set(), repeat: "" };
  FIELD_NAMES.forEach((n, i) => setFromText(f, n, parts[i]));
  return f;
}

/**
 * The Decide popup's answer for one open conflict. `takeTheirs`: this task takes the partner's value. Otherwise ours
 * stays and the next message tells the partner to take it ("decided"). Changes `doc`; the caller saves it.
 */
export function resolveConflict(doc, partnerId, uid, field, takeTheirs, now) {
  const p = partnerOf(doc, partnerId);
  const remote = p.conflicts[uid]?.[field];
  if (remote === undefined) return false;
  const task = byUid(doc, uid);
  const link = p.links[uid];
  if (task && link) {
    if (takeTheirs) {
      if (field === "deleted") {
        if (remote === "deleted") dropTask(task, now);
        else {
          const theirs = fieldsFromCanon(remote);
          undropTask(task, now);
          if (theirs) writeTask(doc, task, theirs, now);
        }
      } else {
        const fields = taskFields(doc, task);
        setFromText(fields, field, remote);
        writeTask(doc, task, fields, now);
      }
    } else {
      link.decided = [...new Set([...(link.decided ?? []), field])];
      link.peerHash = null; // the next message carries this task again
    }
  }
  delete p.conflicts[uid][field];
  if (Object.keys(p.conflicts[uid]).length === 0) delete p.conflicts[uid];
  return true;
}

const plural = (n, one, many = one + "s") => n + " " + (n === 1 ? one : many);

/**
 * The optional hint after a receive: why "A transfer back would help", in one plain line. `report` is what
 * `receiveMessage` (or the PC's `sync_receive`) returned; `here` and `there` name the two sides in lower case
 * ("the phone", "the PC"). Empty text means no hint.
 */
export function hintText(report, here, there) {
  if (!report?.hint) return "";
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  const parts = [];
  if (report.behind > 0) parts.push(`${cap(here)} has newer changes to ${plural(report.behind, "task")} in this transfer.`);
  if (report.conflicts > 0) parts.push(`${cap(plural(report.conflicts, "task"))} changed on both sides.`);
  return `${parts.join(" ")} Send from ${here} to bring ${there} up to date.`;
}

/** "<device>: last sent 09:12, last received yesterday". Times are unix seconds; `now` too. */
export function statusLine(name, lastSent, lastReceived, now) {
  const when = (t) => {
    if (!t) return "never";
    const d = new Date(t * 1000), n = new Date(now * 1000);
    const day = (x) => Math.floor((x.getTime() - x.getTimezoneOffset() * 60000) / 86400000);
    const diff = day(n) - day(d);
    if (diff <= 0) return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (diff === 1) return "yesterday";
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  };
  return `${name || "Other device"}: last sent ${when(lastSent)}, last received ${when(lastReceived)}`;
}

/**
 * The saved document of the app as the engine's document: `tasks` and `syncEngine` are the app's own, and a task that
 * arrives from the partner is added where the screens look for PC tasks (legacy row shape: it carries `waiting`).
 */
export function appDoc(state) {
  return new Proxy(state, {
    get(target, key) {
      if (key === "addTask") return (made) => { target.laptop.entries.push({ ...made, waiting: made.status === "waiting" }); };
      return Reflect.get(target, key);
    },
  });
}

// ----- wording shared by the Decide popups (PC and phone) ------------------------------------------------------------

const LABELS = { text: "Text", description: "Description", status: "Status", important: "Important", private: "Private",
  follow_up_at: "Due", snooze_until: "Snoozed until", snooze_never: "Never remind", handed_to: "Handed to", repeat: "Repeat", deleted: "Deleted" };
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export const fieldLabel = (field) => LABELS[field] ?? field;

/** One conflicting value as the person reads it. `value` is the text `show` writes. */
export function valueText(field, value) {
  if (field === "deleted") return value === "deleted" ? "Deleted" : "Changed";
  if (field === "important" || field === "private" || field === "snooze_never") return value === "1" ? "Yes" : "No";
  if (field === "follow_up_at" || field === "snooze_until") {
    return value ? new Date(Number(value) * 1000).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) : "None";
  }
  if (field === "status") return value.charAt(0).toUpperCase() + value.slice(1);
  if (field === "repeat") {
    const [kind, n] = value.split(":");
    if (kind === "daily") return "Every day";
    if (kind === "weekdays") return "Every weekday";
    if (kind === "weekly") return "Every " + (DAYS[Number(n)] ?? "week");
    if (kind === "monthly") return "Monthly, day " + n;
    return "None";
  }
  return value === "" ? "(empty)" : value;
}
