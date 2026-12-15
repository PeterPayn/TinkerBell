// PF7: the phone's backup file. One JSON file with the whole saved document, made on demand and restored from a
// file the user picks. Pure functions (no page, no storage), tested by tools/backup.test.mjs.
//
// The PC's own backup is a copy of its database file and cannot be written by a phone; this file is the phone's
// counterpart: same daily-name habit (`tinkerbell-pocket-YYYY-MM-DD.json`), the same rule that a restore keeps a
// copy of what it replaces. The file holds private tasks in plain text: the user keeps it safe.
import { migrateDocument, TASK_SCHEMA } from "./tasks.js";
import { localToday } from "./compose.js";

export const BACKUP_FORMAT = "tinkerbell-pocket-backup";
export const BACKUP_VERSION = 1;
export const backupName = (now) => `tinkerbell-pocket-${localToday(new Date(now * 1000))}.json`;

/** The file text for the saved document. `now` is unix seconds. */
export function makeBackup(doc, now) {
  const { savedAt, ...data } = doc; // savedAt is the storage stamp, not data
  return JSON.stringify({ format: BACKUP_FORMAT, version: BACKUP_VERSION, schemaVersion: TASK_SCHEMA, saved_at: now, data }, null, 1);
}

/**
 * Reads a backup file. Returns { data, summary } or throws an Error with a message fit for the user.
 * The data is migrated like saved data, so a backup of an older schema restores too.
 */
export function readBackup(text) {
  let file;
  try { file = JSON.parse(text); } catch { throw new Error("This is not a TinkerBell Pocket backup: the file is not readable."); }
  if (!file || file.format !== BACKUP_FORMAT) throw new Error("This is not a TinkerBell Pocket backup.");
  if (!Number.isInteger(file.version) || file.version > BACKUP_VERSION) throw new Error("This backup comes from a newer app. Update the app first.");
  if (!file.data || typeof file.data !== "object") throw new Error("This backup has no tasks in it.");
  let data;
  try { data = migrateDocument(structuredClone(file.data)); } catch (e) { throw new Error("The backup could not be read: " + e.message); }
  const tasks = data.tasks ?? [];
  const deleted = tasks.filter((t) => t.deleted_at != null || t.archived_at != null).length;
  return { data, summary: { saved_at: file.saved_at ?? null, tasks: tasks.length - deleted, deleted } };
}
