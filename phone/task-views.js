// Temporary views for the existing screens and v6/L3 QR protocol. They contain
// no task data of their own: every write changes a structured task immediately.
import { makeTask, parseCapture } from "./tasks.js";
import { localToday, withTokens } from "./compose.js";
const records = new WeakMap();
const ms = (n) => n == null ? null : n * 1000;
const secs = (n) => n == null ? null : n / 1000;

function view(task) {
  const phone = task.origin === "phone";
  const fields = {
    id: [() => task.id, (v) => { task.id = v; }],
    text: [() => phone ? withTokens(task.raw_text, { today: task.capture_day }) : task.raw_text, (v) => {
      if (phone) {
        task.capture_day = localToday();
        task.raw_text = withTokens(v, { today: task.capture_day });
        Object.assign(task, parseCapture(task.raw_text, task.capture_day));
      } else { task.raw_text = v; task.text = v; }
    }],
    created: [() => ms(task.created_at), (v) => { task.created_at = secs(v); }],
    at: [() => task.sync.phone_changed, (v) => { task.sync.phone_changed = v; task.modified_at = secs(v); }],
    done: [() => (task.closed_at !== null || (task.status === "done" && task.deleted_at === null)) ? (phone ? ms(task.closed_at) || 1 : true) : phone ? null : false,
      (v) => { task.status = v ? "done" : task.legacy.waiting ? "waiting" : "open"; task.closed_at = v ? (typeof v === "number" ? secs(v) : task.modified_at || task.created_at) : null; }],
    waiting: [() => task.legacy.waiting, (v) => { task.legacy.waiting = !!v; if (task.status !== "done") task.status = v ? "waiting" : "open"; }],
    drop: [() => ms(task.deleted_at), (v) => { task.deleted_at = secs(v); if (v) task.status = "done"; else if (!task.closed_at) task.status = task.legacy.waiting ? "waiting" : "open"; }],
    status: [() => task.deleted_at !== null ? "dropped" : task.status === "done" ? task.legacy.laptop_status : task.status,
      (v) => { task.legacy.laptop_status = v; task.legacy.waiting = v === "waiting"; task.deleted_at = v === "dropped" ? task.modified_at || task.created_at || 1 : null; task.status = v === "dropped" ? "done" : v; if (v !== "done") task.closed_at = null; }],
    important: [() => task.important, (v) => { task.important = !!v; }],
    due: [() => task.follow_up_at, (v) => { task.follow_up_at = v; }],
    snooze: [() => task.snooze_until, (v) => { task.snooze_until = v; }],
    timing: [() => task.timing_at, (v) => { task.timing_at = v; }],
    mod: [() => task.sync.pc_modified, (v) => { task.sync.pc_modified = v; }],
    base: [() => task.sync.base, (v) => { task.sync.base = v; }],
    synced: [() => task.sync.confirmed_at, (v) => { task.sync.confirmed_at = v; }],
    droppedAt: [() => ms(task.archived_at), (v) => { task.archived_at = secs(v); }],
  };
  const target = {};
  for (const [key, [get, set]] of Object.entries(fields)) {
    // Own lines historically omit these keys; spreading a line for Undo must
    // not turn a null drop timestamp into an archived line or a PC task.
    if (phone && ["status", "base", "mod", "timing", "due", "snooze", "important"].includes(key)) continue;
    if (key === "droppedAt" && task.archived_at === null) continue;
    Object.defineProperty(target, key, { enumerable: true, configurable: true, get, set });
  }
  records.set(target, task);
  return target;
}

export function taskViews(doc) {
  const saved = doc.tasks;
  const state = { ...doc };
  delete state.tasks;
  const lists = {};
  const convert = (value, origin, archived) => {
    if (records.has(value)) return value;
    const key = (origin === "phone" ? "own:" : "laptop:") + value.id;
    const task = makeTask(value, origin, { archived, dbId: state.laptop?.dbId,
      description: state.orphanNotes?.[key] ?? "" });
    if (state.orphanNotes) delete state.orphanNotes[key];
    return view(task);
  };
  const collection = (rows, origin, archived = false) => new Proxy(rows.map((r) => convert(r, origin, archived)), {
    set(target, prop, value) {
      target[prop] = /^\d+$/.test(String(prop)) ? convert(value, origin, archived) : value;
      return true;
    },
  });
  // Initial views wrap the migrated records without reparsing or changing IDs.
  const initial = (origin, archived) => saved.filter((t) => t.origin === origin && (t.archived_at !== null) === archived).map(view);
  lists.lines = collection(initial("phone", false), "phone");
  lists.dropped = collection(initial("phone", true), "phone", true);
  lists.entries = collection(initial("pc", false), "pc");
  for (const key of ["lines", "dropped"]) Object.defineProperty(state, key, {
    get: () => lists[key], set: (rows) => { lists[key] = collection(rows, "phone", key === "dropped"); },
  });
  state.laptop = { ...state.laptop };
  Object.defineProperty(state.laptop, "entries", {
    get: () => lists.entries, set: (rows) => { lists.entries = collection(rows, "pc"); },
  });
  const all = () => [...lists.lines, ...lists.dropped, ...lists.entries].map((v) => records.get(v));
  Object.defineProperty(state, "tasks", { enumerable: true, get: all });
  const taskFor = (key) => all().find((t) => (t.origin === "phone" ? "own:" : "laptop:") + t.id === key);
  Object.defineProperty(state, "notes", { value: new Proxy({}, {
    get: (_target, key) => taskFor(key)?.description ?? state.orphanNotes?.[key],
    set: (_target, key, value) => {
      const task = taskFor(key);
      if (task) task.description = value;
      else (state.orphanNotes ??= {})[key] = value;
      return true;
    },
    deleteProperty: (_target, key) => {
      const task = taskFor(key);
      if (task) task.description = "";
      else if (state.orphanNotes) delete state.orphanNotes[key];
      return true;
    },
  }) });
  return state;
}
