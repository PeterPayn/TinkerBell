import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeTask, migrateDocument, parseCapture, repeatRule, readDocument, nativeWriter, mergeLateTasks, restoreNativeCopy, POCKET_KEY, RECOVERY_KEY } from "../phone/tasks.js";
import { taskViews } from "../phone/task-views.js";
import { encodeSync, FrameCollector } from "../phone/frames.js";
import { inToday, shownWhen, briefGroup, endOfDay, SOON_DAYS } from "../phone/snooze.js";
const date = new Date(2026, 11, 14, 12).getTime();
const legacy = () => ({
  savedAt: date, settings: { theme: "light", toured: true },
  lines: [{ id: "capture1", text: 'Call +"Robin Vale" #Garden #important #private #due:tomorrow #every:mon', created: date, at: date + 5, synced: date - 1 },
    { id: "closed01", text: "Water plants", created: date - 9999, done: date - 5000, drop: date - 1000 }],
  dropped: [{ id: "archive1", text: "Plant bulbs", created: date - 999999999, droppedAt: date - 999999 }],
  laptop: { dbId: "invented-db", stamp: 432, tags: [{ id: 2, name: "Garden", color: "#80C896" }], persons: ["Robin"],
    entries: [{ id: 5, text: "Order pots", due: date / 1000, snooze: date / 1000 + 500, done: true, status: "waiting", mod: 88, at: date,
      private: true, tags: [2], persons: [3], repeat: { kind: "daily" }, attachments: [{ name: "pots.txt" }],
      base: { text: "Order pots", note: "old description", status: "open", important: false, snooze: null, extra: 7 } }] },
  notes: { "own:capture1": "Keep the receipt", "own:archive1": "A saved description", "laptop:5": "Edited on phone", "own:orphan": "Keep even this" },
  briefSeen: { "own:capture1": 100, "laptop:5": 200 },
  sent: ["capture1"], sentAt: { capture1: date }, sentTasks: [{ id: 5, snap: { text: "Order pots" } }], wins: { capture1: 9 },
  batchKeys: { old: "capture1" }, batchLog: [{ at: 1, ids: ["capture1"] }], extra: { future: true },
});
const open = (doc = legacy()) => taskViews(migrateDocument(doc));
const reload = (state) => open(JSON.parse(JSON.stringify(state)));
const storage = (raw) => {
  const data = new Map(raw == null ? [] : [[POCKET_KEY, raw]]);
  return { getItem: (key) => data.get(key) ?? null, setItem: (key, value) => data.set(key, value), data };
};

test("migrates every collection, fields, baselines, descriptions and metadata without mutating input", () => {
  const before = legacy(); const copy = structuredClone(before);
  const doc = migrateDocument(before);
  assert.deepEqual(before, copy);
  assert.equal(doc.tasks.length, 4);
  const task = doc.tasks[0];
  assert.equal(task.text, "Call Robin Vale");
  assert.deepEqual(task.persons, ["Robin Vale"]);
  assert.deepEqual(task.tags, ["Garden"]);
  assert.equal(task.private, true); assert.equal(task.important, true);
  assert.equal(task.description, "Keep the receipt");
  assert.equal(task.due_date, "2026-12-15");
  assert.deepEqual(task.repeat, { kind: "weekly", weekday: 1, month_day: null });
  assert.equal(task.sync.confirmed_at, date - 1);
  const pc = doc.tasks.find((t) => t.origin === "pc");
  for (const key of ["text", "description", "status", "handed_to", "follow_up_at", "private", "inbox", "important", "snooze_until", "snooze_never", "source", "created_at", "modified_at", "closed_at", "deleted_at", "timing_at", "tags", "persons", "repeat", "schedule", "attachments"]) assert.ok(Object.hasOwn(pc, key), key);
  assert.deepEqual(pc.sync.base, before.laptop.entries[0].base);
  assert.deepEqual(pc.attachments, [{ name: "pots.txt" }]);
  for (const key of ["savedAt", "briefSeen", "sent", "sentAt", "sentTasks", "wins", "batchKeys", "batchLog", "extra"]) assert.deepEqual(doc[key], before[key]);
  assert.equal(doc.orphanNotes["own:orphan"], "Keep even this");
  assert.equal(doc.lines, undefined); assert.equal(doc.notes, undefined);
  assert.deepEqual(migrateDocument(doc), doc);
});

test("reload is stable and all legacy view edits update the sole persisted task records", () => {
  const state = open();
  const own = state.lines[0];
  own.text = "Call +Robin #Home #due:fri"; own.at = date + 33;
  state.notes["own:capture1"] = "New description";
  const pc = state.laptop.entries[0]; pc.done = false; pc.status = "waiting"; pc.snooze = 999; pc.important = true;
  const encoded = JSON.parse(JSON.stringify(state));
  assert.equal(encoded.lines, undefined); assert.equal(encoded.dropped, undefined); assert.equal(encoded.laptop.entries, undefined); assert.equal(encoded.notes, undefined);
  assert.equal(encoded.tasks[0].text, "Call Robin");
  assert.deepEqual(encoded.tasks[0].tags, ["Home"]);
  assert.equal(encoded.tasks[0].description, "New description");
  assert.equal(encoded.tasks[0].modified_at, (date + 33) / 1000);
  assert.equal(encoded.tasks[0].sync.phone_changed, date + 33);
  assert.deepEqual(JSON.parse(JSON.stringify(reload(state))), encoded);
  assert.equal(reload(state).laptop.entries[0].snooze, 999);
});

test("array operations, Undo and notes on fresh QR entries preserve structured data", () => {
  const state = open();
  state.lines.push({ id: "newtask1", text: "Read #Books +Robin #every:month", created: date, done: null });
  assert.equal(state.tasks.at(2).text, "Read Robin");
  const [gone] = state.lines.splice(0, 1);
  state.lines.splice(0, 0, gone);
  assert.equal(state.notes["own:capture1"], "Keep the receipt");
  const back = state.dropped.filter(() => true);
  state.dropped = [];
  for (const row of back) row.droppedAt = null;
  state.lines.push(...back);
  state.lines.sort((a, b) => a.created - b.created);
  assert.equal(reload(state).notes["own:archive1"], "A saved description");
  state.notes["laptop:6"] = "New PC description";
  state.laptop.entries = [...state.laptop.entries, { id: 6, text: "Buy seeds", due: null, mod: 10 }];
  assert.equal(reload(state).notes["laptop:6"], "New PC description");
  state.lines = state.lines.filter((l) => l.id !== "newtask1");
  assert.ok(!state.tasks.some((t) => t.id === "newtask1"));
});

test("done, waiting, deletion and restore keep their old QR meanings", () => {
  const state = open(); const row = state.lines[0]; const pc = state.laptop.entries[0];
  row.done = date; assert.equal(reload(state).lines[0].done, date);
  row.done = null; row.waiting = true; assert.equal(state.tasks[0].status, "waiting");
  row.drop = date; assert.equal(state.tasks[0].deleted_at, date / 1000);
  row.drop = null; assert.equal(state.tasks[0].status, "waiting");
  assert.equal(pc.done, true); pc.done = false;
  pc.status = "dropped"; assert.equal(reload(state).laptop.entries[0].status, "dropped");
  pc.status = "open"; assert.equal(reload(state).laptop.entries[0].status, "open");
});

test("makes a byte-exact recovery copy before any document replacement and never rewrites it on reload", () => {
  const raw = JSON.stringify(legacy()); const store = storage(raw);
  const doc = readDocument(store);
  assert.equal(store.getItem(RECOVERY_KEY), raw);
  assert.equal(store.getItem(POCKET_KEY), raw);
  store.setItem(POCKET_KEY, JSON.stringify(doc)); readDocument(store);
  assert.equal(store.getItem(RECOVERY_KEY), raw);
  assert.equal(readDocument(storage()).tasks.length, 0);
});

test("full, corrupt or future storage fails closed without replacing data", () => {
  const raw = JSON.stringify(legacy()); const full = storage(raw);
  full.setItem = () => { throw new Error("quota"); };
  assert.throws(() => readDocument(full), /quota/); assert.equal(full.getItem(POCKET_KEY), raw);
  for (const raw of ["broken JSON", JSON.stringify({ schemaVersion: 999, tasks: [] }), "[]", '{"schemaVersion":2,"tasks":[{}]}']) {
    const store = storage(raw); assert.throws(() => readDocument(store)); assert.equal(store.getItem(POCKET_KEY), raw);
    assert.equal(store.getItem(RECOVERY_KEY), null);
  }
});

test("native writes are ordered, recovery comes first, and a failed recovery blocks overwrite", async () => {
  const store = storage(); store.setItem(RECOVERY_KEY, "original"); const calls = [];
  const writer = nativeWriter({ set: async (o) => { calls.push(o); } }, store);
  await Promise.all([writer("one"), writer("two")]);
  assert.deepEqual(calls.map((o) => o.key), [RECOVERY_KEY, POCKET_KEY, POCKET_KEY]);
  assert.deepEqual(calls.filter((o) => o.key === POCKET_KEY).map((o) => o.value), ["one", "two"]);
  let fail = true; const writes = [];
  const retry = nativeWriter({ set: async (o) => { if (fail && o.key === RECOVERY_KEY) throw new Error("full"); writes.push(o); } }, store);
  await assert.rejects(retry("lost"), /full/); assert.equal(writes.length, 0);
  fail = false; await retry("saved"); assert.equal(writes.at(-1).value, "saved");
});

test("task capture matches the shared due vectors and supports repeat aliases", () => {
  const cases = JSON.parse(readFileSync(new URL("./due-cases.json", import.meta.url)));
  for (const c of cases) assert.equal(parseCapture("Task #due:" + c.spec.replace(/\s/g, ""), c.today).due_date, c.want, c.spec);
  assert.deepEqual(repeatRule("weekly", "2026-12-14"), { kind: "weekly", weekday: 1, month_day: null });
  assert.deepEqual(repeatRule("month", "2026-12-14"), { kind: "monthly", weekday: null, month_day: 14 });
  assert.equal(repeatRule("fortnight", "2026-12-14"), null);
  assert.deepEqual(parseCapture("Check +5% -3 days #Private #Review #Garden #garden", "2026-12-14"), {
    text: "Check +5% -3 days", tags: ["Garden"], persons: [], private: true, important: false, inbox: true, due_date: null, repeat: null,
  });
});

test("canonical timing supports the core's shared reminder vectors", () => {
  const now = 1800000000; const todayEnd = now + 3600;
  for (const c of JSON.parse(readFileSync(new URL("./rules-cases.json", import.meta.url)))) {
    const task = makeTask({ id: "clock001", text: "Check plants", follow_up_at: c.due === null ? null : now + c.due,
      snooze_until: c.snooze === null ? null : now + c.snooze, timing_at: now + c.timing, snooze_never: c.never }, "pc");
    const parts = { due: task.follow_up_at, snooze: task.snooze_until, timing: task.timing_at, never: task.snooze_never };
    assert.equal(inToday(parts, now, todayEnd), c.today, c.name);
    assert.equal(shownWhen(parts, now), c.shown === null ? null : now + c.shown, c.name);
    assert.equal(briefGroup({ ...parts, status: "open" }, now, todayEnd, endOfDay(now, SOON_DAYS)) !== null, c.brief, c.name);
  }
});

test("migrated records still produce valid legacy v6 QR transfers", async () => {
  const state = open(); const line = state.lines[0]; const pc = state.laptop.entries[0];
  const { frames } = await encodeSync([{ id: line.id, text: line.text, created: line.created, at: line.at, state: "open", note: state.notes["own:" + line.id] }],
    [{ id: pc.id, text: pc.text, state: "done", base: pc.mod, at: pc.at, important: pc.important, snooze: pc.snooze, note: state.notes["laptop:" + pc.id] }],
    undefined, { stamp: state.laptop.stamp, dbId: state.laptop.dbId, held: [{ id: pc.id, mod: pc.mod }] });
  const collector = new FrameCollector(); let result;
  for (const frame of frames) result = await collector.add(frame);
  assert.equal(result.status, "done");
  assert.equal(result.lines[0].text, line.text); assert.equal(result.lines[0].note, "Keep the receipt");
  assert.equal(result.tasks[0].note, "Edited on phone"); assert.equal(result.tasks[0].state, "done");
});


test("slow native hydration keeps new captures, edits, deletes and metadata from the wait", () => {
  const initial = migrateDocument(legacy());
  const pending = open(initial);
  pending.lines[0].text = "Edited while waiting #Home";
  pending.notes["own:capture1"] = "Description typed during restore";
  pending.lines = pending.lines.filter((l) => l.id !== "closed01");
  pending.lines.push({ id: "waiting1", text: "New while waiting", created: date });
  pending.batchKeys.new = "waiting1";
  const native = migrateDocument(legacy());
  native.tasks.find((t) => t.id === 5).text = "Native version wins if untouched";
  native.tasks.push(makeTask({ id: "native01", text: "Only on native copy", created: date }, "phone"));
  const merged = mergeLateTasks(initial, JSON.parse(JSON.stringify(pending)), native);
  assert.equal(merged.tasks.find((t) => t.id === "capture1").description, "Description typed during restore");
  assert.equal(merged.tasks.find((t) => t.id === "capture1").text, "Edited while waiting");
  assert.equal(merged.tasks.find((t) => t.id === 5).text, "Native version wins if untouched");
  assert.ok(merged.tasks.some((t) => t.id === "waiting1"));
  assert.ok(merged.tasks.some((t) => t.id === "native01"));
  assert.ok(!merged.tasks.some((t) => t.id === "closed01"));
  assert.equal(merged.batchKeys.new, "waiting1");
  assert.deepEqual(initial.tasks[0].text, "Call Robin Vale");
});

test("relative due words are anchored across migration and QR rendering", () => {
  const state = open();
  assert.match(state.lines[0].text, /#due:2026-12-15/);
  assert.match(reload(state).lines[0].text, /#due:2026-12-15/);
  assert.match(state.tasks[0].raw_text, /#due:tomorrow/, "original input is still retained");
});


test("older partial baselines receive compatibility defaults without losing original fields", () => {
  const doc = legacy(); doc.laptop.entries[0].base = { waiting: true, extra: "kept" };
  const row = open(doc).laptop.entries[0];
  assert.deepEqual(row.base, { waiting: true, extra: "kept", status: "waiting", important: false, snooze: null, text: "Order pots", note: "" });
});

test("legacy done-plus-deleted state retains both the closure and deletion times", () => {
  const row = reload(open()).lines[1];
  assert.equal(row.done, date - 5000); assert.equal(row.drop, date - 1000);
});

test("native hydration chooses the newer copy and validates it before replacing web storage", async () => {
  const web = legacy(); const native = legacy(); native.savedAt += 1;
  native.lines.push({ id: "native01", text: "Only on native copy", created: date });
  const store = storage(JSON.stringify(web));
  assert.equal(await restoreNativeCopy({ get: async () => ({ value: JSON.stringify(native) }) }, store), true);
  assert.equal(JSON.parse(store.getItem(POCKET_KEY)).lines.length, 3);
  const current = store.getItem(POCKET_KEY);
  await assert.rejects(restoreNativeCopy({ get: async () => { throw new Error("unavailable"); } }, store), /unavailable/);
  assert.equal(store.getItem(POCKET_KEY), current);
  await assert.rejects(restoreNativeCopy({ get: async () => ({ value: '{"schemaVersion":999,"savedAt":9999999999999}' }) }, store), /newer app/);
  assert.equal(store.getItem(POCKET_KEY), current);
  const calls = [];
  assert.equal(await restoreNativeCopy({ get: async () => ({ value: null }), set: async (o) => calls.push(o) }, store), false);
  assert.equal(calls.at(-1).value, current);
});
