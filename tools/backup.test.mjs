// PF7: backup file round trip and refusals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeBackup, readBackup, backupName, BACKUP_FORMAT } from "../phone/backup.js";
import { makeTask, migrateDocument, TASK_SCHEMA } from "../phone/tasks.js";

const doc = () => {
  const open = makeTask({ id: "a", text: "Call the plumber #home", created_at: 1_800_000_000 }, "phone");
  const gone = makeTask({ id: "b", text: "Old", created_at: 1_800_000_000 }, "phone");
  gone.deleted_at = 1_800_000_100; gone.archived_at = 1_800_000_100;
  return { schemaVersion: TASK_SCHEMA, tasks: [open, gone], settings: { theme: "dark" }, laptop: { tags: [{ name: "home" }], persons: [], dbId: "db1" },
    listInfo: { tags: { home: { color: "#aabbcc" } }, persons: {}, folders: [] }, savedAt: 123 };
};

test("a backup restores to the same tasks, settings and lists", () => {
  const d = doc();
  const text = makeBackup(d, 1_800_000_500);
  const r = readBackup(text);
  assert.deepEqual(r.data.tasks, d.tasks);
  assert.deepEqual(r.data.settings, d.settings);
  assert.deepEqual(r.data.listInfo, d.listInfo);
  assert.deepEqual(r.summary, { saved_at: 1_800_000_500, tasks: 1, deleted: 1 });
  assert.equal(r.data.savedAt, undefined, "the storage stamp is not data");
});

test("the file is named by the local day", () => {
  assert.match(backupName(1_800_000_500), /^tinkerbell-pocket-\d{4}-\d{2}-\d{2}\.json$/);
});

test("refuses what is not a backup, in plain words", () => {
  assert.throws(() => readBackup("not json"), /not readable/);
  assert.throws(() => readBackup("[]"), /not a TinkerBell Pocket backup/);
  assert.throws(() => readBackup(JSON.stringify({ format: "other", version: 1, data: {} })), /not a TinkerBell Pocket backup/);
  assert.throws(() => readBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99, data: {} })), /newer app/);
  assert.throws(() => readBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1 })), /no tasks/);
});

test("a damaged task list is refused and nothing is returned", () => {
  const text = JSON.stringify({ format: BACKUP_FORMAT, version: 1, data: { schemaVersion: TASK_SCHEMA, tasks: [{ id: 1 }] } });
  assert.throws(() => readBackup(text), /could not be read/);
});

test("an older schema backup is migrated like saved data", () => {
  const old = { format: BACKUP_FORMAT, version: 1, saved_at: 5, data: { lines: [{ id: "x", text: "old line", created: 1_700_000_000_000 }], laptop: { entries: [] } } };
  const r = readBackup(JSON.stringify(old));
  assert.equal(r.data.schemaVersion, TASK_SCHEMA);
  assert.equal(r.data.tasks[0].raw_text, "old line");
  assert.equal(migrateDocument(r.data).tasks.length, 1);
});
