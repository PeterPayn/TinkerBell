// PF1: the only persisted task shape. UI/old QR views live in task-views.js.
import { localToday, parseDue, systemWord } from "./compose.js";

export const TASK_SCHEMA = 2;
export const POCKET_KEY = "pocketspark.v1";
export const RECOVERY_KEY = POCKET_KEY + ".pre-pf1";
const array = (x) => Array.isArray(x) ? x : [];
const own = (o, k) => Object.hasOwn(o, k);
const seconds = (ms) => ms == null ? null : ms / 1000;
const unique = (names) => names.filter((n, i) => names.findIndex((v) => v.toLowerCase() === n.toLowerCase()) === i);
const PERSON = /(?<=^|\s)\+(?:"([^"]+)"|(\p{L}[\p{L}\p{N}_'’-]*))(?=\s|$|[,.;:!?)])/gu;

export function repeatRule(spec, today) {
  const date = new Date(today + "T12:00:00");
  if (!Number.isFinite(date.getTime())) return null;
  const word = String(spec).trim().toLowerCase();
  const rule = (kind, weekday = null, month_day = null) => ({ kind, weekday, month_day });
  if (["day", "daily"].includes(word)) return rule("daily");
  if (["weekdays", "workdays"].includes(word)) return rule("weekdays");
  if (["week", "weekly"].includes(word)) return rule("weekly", date.getDay());
  if (["month", "monthly"].includes(word)) return rule("monthly", null, date.getDate());
  const days = [["sun", "sunday"], ["mon", "monday"], ["tue", "tuesday"], ["wed", "wednesday"], ["thu", "thursday"], ["fri", "friday"], ["sat", "saturday"]];
  const day = days.findIndex((v) => v.includes(word));
  return day < 0 ? null : rule("weekly", day);
}

// Same capture grammar as Spark: +Name remains a name in the title; #words
// become metadata. Raw text is also retained, including unrecognised words.
export function parseCapture(raw, today = localToday()) {
  const words = [...String(raw).matchAll(/(?<=^|\s)#([^\s#]+)/g)].map((m) => m[1]);
  const persons = unique([...String(raw).matchAll(PERSON)].map((m) => (m[1] ?? m[2]).trim()));
  const flags = new Set(words.map((w) => w.toLowerCase()));
  let due = null, repeat = null;
  for (const word of words) {
    if (systemWord(word) === "due") due = parseDue(word.slice(4), today) ?? due;
    if (systemWord(word) === "every") repeat = repeatRule(word.slice(6), today) ?? repeat;
  }
  const text = String(raw).replace(PERSON, (_all, quoted, bare) => quoted ?? bare)
    .replace(/(?<=^|\s)#[^\s#]+\s?/g, "").replace(/\s{2,}/g, " ").trim();
  return { text, tags: unique(words.filter((w) => !systemWord(w))), persons,
    private: flags.has("private"), important: flags.has("important"), inbox: flags.has("review") || flags.has("inbox"),
    due_date: due, repeat };
}

export function makeTask(row, origin, { description = "", dbId = null, archived = false } = {}) {
  const created = row.created_at ?? seconds(row.created ?? row.at ?? 0);
  // Old relative dates mean the date on which the line was made, never today's date.
  const captureDay = row.capture_day ?? localToday(new Date(created * 1000));
  const parsed = origin === "phone" ? parseCapture(row.text ?? "", captureDay) : {};
  const status = row.drop || row.status === "dropped" ? "done"
    : row.done ? "done" : row.waiting ? "waiting" : row.status ?? "open";
  const task = {
    ...row,
    id: row.id, origin, db_id: dbId, archived_at: archived ? seconds(row.droppedAt ?? 0) : null,
    raw_text: row.text ?? "", capture_day: captureDay,
    text: parsed.text ?? row.text ?? "", description: row.description ?? description,
    status, handed_to: row.handed_to ?? null, follow_up_at: row.follow_up_at ?? row.due ?? null,
    private: row.private ?? parsed.private ?? false, inbox: row.inbox ?? parsed.inbox ?? false,
    important: row.important ?? parsed.important ?? false,
    snooze_until: row.snooze_until ?? row.snooze ?? null, snooze_never: row.snooze_never ?? false,
    source: row.source ?? (origin === "phone" ? "phone" : "pc"),
    created_at: created, modified_at: row.modified_at ?? seconds(row.at || row.created || (row.mod ?? 0) * 1000),
    closed_at: row.closed_at ?? (row.done ? (typeof row.done === "number" ? seconds(row.done) : row.mod || created) : null),
    deleted_at: row.deleted_at ?? (row.drop ? seconds(row.drop) : row.status === "dropped" ? row.mod || created : null),
    timing_at: row.timing_at ?? row.timing ?? row.mod ?? 0,
    due_date: row.due_date ?? parsed.due_date ?? null,
    tags: row.tags ?? parsed.tags ?? [], persons: row.persons ?? parsed.persons ?? [],
    repeat: row.repeat ?? parsed.repeat ?? row.schedule?.rule ?? null, schedule: row.schedule ?? null, attachments: row.attachments ?? [],
    sync: { ...row.sync, base: row.base ? { ...row.base,
      status: row.base.status ?? (row.base.waiting ? "waiting" : "open"),
      important: !!row.base.important, snooze: row.base.snooze ?? null,
      text: row.base.text ?? row.text, note: row.base.note ?? "" } : row.sync?.base ?? null,
      pc_modified: row.mod ?? row.sync?.pc_modified ?? 0,
      phone_changed: row.at ?? row.sync?.phone_changed ?? 0,
      ...(own(row, "synced") ? { confirmed_at: row.synced } : {}) },
    legacy: { ...row.legacy, waiting: !!row.waiting, laptop_status: row.status ?? (row.waiting ? "waiting" : "open") },
  };
  // The fields above are the sole source of truth; old names exist only in views.
  for (const key of ["created", "at", "done", "drop", "waiting", "droppedAt", "base", "mod", "timing", "due", "snooze", "synced"]) delete task[key];
  if (origin === "pc" && !task.sync.base) task.sync.base = {
    status: row.status ?? (row.waiting ? "waiting" : "open"), important: task.important,
    snooze: task.snooze_until, text: task.raw_text, note: "",
  };
  return task;
}

export function migrateDocument(input) {
  if (input === null) return { schemaVersion: TASK_SCHEMA, tasks: [] };
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Pocket storage is not a document.");
  if (input.schemaVersion !== undefined && input.schemaVersion !== TASK_SCHEMA) throw new Error("This Pocket data needs a newer app.");
  if (input.schemaVersion === TASK_SCHEMA) {
    const required = ["id", "origin", "db_id", "archived_at", "raw_text", "capture_day", "text", "description", "status",
      "handed_to", "follow_up_at", "private", "inbox", "important", "snooze_until", "snooze_never", "source",
      "created_at", "modified_at", "closed_at", "deleted_at", "timing_at", "due_date", "tags", "persons", "repeat", "schedule", "attachments", "sync", "legacy"];
    if (!Array.isArray(input.tasks) || input.tasks.some((t) => !t || required.some((key) => !own(t, key))
      || !["phone", "pc"].includes(t.origin) || t.id == null || !["open", "waiting", "done"].includes(t.status)
      || typeof t.text !== "string" || typeof t.raw_text !== "string" || typeof t.description !== "string"
      || !Array.isArray(t.tags) || !Array.isArray(t.persons) || !Array.isArray(t.attachments)
      || !t.sync || typeof t.sync !== "object" || !t.legacy || typeof t.legacy !== "object")) {
      throw new Error("Pocket tasks could not be read. The saved copy has been kept.");
    }
    return structuredClone(input);
  }
  for (const value of [input.lines, input.dropped, input.laptop?.entries]) {
    if (value !== undefined && (!Array.isArray(value) || value.some((t) => !t || typeof t !== "object" || t.id == null || typeof t.text !== "string"))) {
      throw new Error("Some saved tasks could not be read. The saved copy has been kept.");
    }
  }
  const doc = structuredClone(input);
  const notes = doc.notes ?? {};
  const tasks = [
    ...array(doc.lines).map((row) => makeTask(row, "phone", { description: notes["own:" + row.id] ?? "" })),
    ...array(doc.dropped).map((row) => makeTask(row, "phone", { description: notes["own:" + row.id] ?? "", archived: true })),
    ...array(doc.laptop?.entries).map((row) => makeTask(row, "pc", { description: notes["laptop:" + row.id] ?? row.note ?? "", dbId: doc.laptop?.dbId })),
  ];
  const used = new Set(tasks.map((t) => (t.origin === "phone" ? "own:" : "laptop:") + t.id));
  // Even orphaned old descriptions survive migration; they are never silently discarded.
  doc.orphanNotes = Object.fromEntries(Object.entries(notes).filter(([key]) => !used.has(key)));
  delete doc.lines; delete doc.dropped; delete doc.notes;
  if (doc.laptop) delete doc.laptop.entries;
  return { ...doc, schemaVersion: TASK_SCHEMA, tasks };
}

// Backup must succeed before the caller may replace either saved document.
export function readDocument(storage) {
  const raw = storage.getItem(POCKET_KEY);
  const parsed = raw === null ? null : JSON.parse(raw);
  const doc = migrateDocument(parsed);
  if (parsed && parsed.schemaVersion !== TASK_SCHEMA) storage.setItem(RECOVERY_KEY, raw);
  return doc;
}

// Serialise native writes too: a late old save cannot replace a newer save.
export function nativeWriter(prefs, storage, report = () => {}) {
  let pending = Promise.resolve();
  let recoverySaved;
  return (value) => {
    pending = pending.catch(() => {}).then(async () => {
      if (!prefs) return;
      const recovery = storage.getItem(RECOVERY_KEY);
      if (recovery !== null && recovery !== recoverySaved) {
        await prefs.set({ key: RECOVERY_KEY, value: recovery });
        recoverySaved = recovery;
      }
      await prefs.set({ key: POCKET_KEY, value });
    });
    pending.catch(report);
    return pending;
  };
}

// Keep only work made during the hydration wait. Native storage otherwise wins.
export function mergeLateTasks(initial, pending, restored) {
  const key = (t) => [t.origin, t.db_id, t.id, t.archived_at !== null].join(":");
  const before = new Map(initial.tasks.map((t) => [key(t), t]));
  const current = new Map(pending.tasks.map((t) => [key(t), t]));
  const result = structuredClone(restored);
  for (const [field, value] of Object.entries(pending)) {
    if (field !== "tasks" && JSON.stringify(value) !== JSON.stringify(initial[field])) result[field] = structuredClone(value);
  }
  for (const [id] of before) if (!current.has(id)) result.tasks = result.tasks.filter((t) => key(t) !== id);
  for (const [id, task] of current) {
    if (JSON.stringify(task) === JSON.stringify(before.get(id))) continue;
    const index = result.tasks.findIndex((t) => key(t) === id);
    if (index < 0) result.tasks.push(structuredClone(task));
    else result.tasks[index] = structuredClone(task);
  }
  return result;
}

// No task write is allowed until native storage has actually been read.
export async function restoreNativeCopy(prefs, storage) {
  if (!prefs) return false;
  const { value } = await prefs.get({ key: POCKET_KEY });
  const web = storage.getItem(POCKET_KEY);
  const at = (raw) => { try { return JSON.parse(raw)?.savedAt || 0; } catch { return -1; } };
  if (value && (!web || at(value) > at(web))) {
    // Refuse unknown/corrupt native data before replacing even the web copy.
    migrateDocument(JSON.parse(value));
    storage.setItem(POCKET_KEY, value);
    return true;
  }
  if (web && !value) {
    migrateDocument(JSON.parse(web));
    const recovery = storage.getItem(RECOVERY_KEY);
    if (recovery !== null) await prefs.set({ key: RECOVERY_KEY, value: recovery });
    await prefs.set({ key: POCKET_KEY, value: web });
  }
  return false;
}
