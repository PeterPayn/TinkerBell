// AT2: files on phone tasks. Pure helpers: the record, dedupe, labels, and which stored files may be removed.
// The file itself lives in the app's data folder (`attachments/<sha256>`, the same file once); the task keeps only
// this small record. Attachment files never travel over QR (R6 item 6): the PC shows name and size at most.
export const LARGE_BYTES = 25 * 1024 * 1024; // above this the app says so before it copies the file
export const GRACE_DAYS = 14; // a file nobody refers to is removed only after this long (backups of 14 days still find it)
export const PREVIEW_MAX = 8 * 1024 * 1024; // bigger pictures show an icon, not a preview
export const DIR = "attachments";

export const humanSize = (n) => n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(n < 10485760 ? 1 : 0)} MB`;
export const isLarge = (size) => size > LARGE_BYTES;

const safeName = (name) => String(name || "file").replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim().slice(0, 120) || "file";

export function attachmentRecord({ name, type, size, sha256, now }) {
  return { uid: crypto.randomUUID().replaceAll("-", ""), name: safeName(name), type: type || "", size, sha256, added: now, file: `${DIR}/${sha256}`, local: true };
}

/** Adds a record to the task. Returns false when this task already holds the same file. */
export function addAttachment(task, rec) {
  if (task.attachments.some((a) => a.sha256 && a.sha256 === rec.sha256)) return false;
  task.attachments = [...task.attachments, rec];
  return true;
}

export function removeAttachment(task, uid) {
  const i = task.attachments.findIndex((a) => a.uid === uid);
  if (i < 0) return null;
  const [gone] = task.attachments.splice(i, 1);
  if (task.uid) {
    task.attachmentTombstones ??= [];
    task.attachmentTombstones = task.attachmentTombstones.filter(a => a.uid !== uid);
    task.attachmentTombstones.push({ ...gone, deleted_at: Math.floor(Date.now() / 1000), wifi: true });
  }
  return { gone, index: i };
}

export function restoreAttachment(task, gone, index) {
  if (task.attachments.some((a) => a.uid === gone.uid)) return;
  task.attachmentTombstones = (task.attachmentTombstones ?? []).filter(a => a.uid !== gone.uid);
  task.attachments.splice(Math.min(index, task.attachments.length), 0, gone);
}

/** "image", "pdf" or "file" from the type, else the name's ending. */
export function kindOf(att) {
  const t = (att.type || "").toLowerCase(), n = (att.name || "").toLowerCase();
  if (t.startsWith("image/") || /\.(png|jpe?g|gif|webp|bmp|heic)$/.test(n)) return "image";
  if (t === "application/pdf" || n.endsWith(".pdf")) return "pdf";
  return "file";
}
export const canPreview = (att) => !!att.local && kindOf(att) === "image" && att.size <= PREVIEW_MAX;

/** What a row says under the name. A record with no stored file came from the PC. */
export function noteOf(att) {
  const size = att.size != null ? humanSize(att.size) : "";
  if (!att.local) return ["On the PC, not synced", size].filter(Boolean).join(" · ");
  return size;
}

/**
 * Which stored files to delete now. `stored`: the paths in the attachments folder. `tasks`: every saved task,
 * deleted and archived ones too. `grace`: path -> unix seconds when it was first seen unreferenced.
 * Returns { remove, grace }: grace holds only files that are still waiting.
 */
export function sweepPlan(stored, tasks, grace, now) {
  const used = new Set();
  for (const t of tasks) for (const a of t.attachments ?? []) if (a.file) used.add(a.file);
  const next = {}, remove = [];
  for (const path of stored) {
    if (used.has(path)) continue;
    const since = grace?.[path] ?? now;
    if (now - since >= GRACE_DAYS * 86400) remove.push(path); else next[path] = since;
  }
  return { remove, grace: next };
}
