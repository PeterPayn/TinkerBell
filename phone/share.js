// AT2b: what another app shared to Pocket (Android share target). Pure helpers; the native side is
// ShareTargetPlugin.takeShared, which returns { items: [{ name, type, path, size }], text, subject }.
export const TITLE_MAX = 120;

const oneLine = (s) => String(s ?? "").replace(/\s+/g, " ").trim();

/** Normalises the native answer. Returns null when nothing usable was shared. */
export function sharedOf(raw) {
  const items = (Array.isArray(raw?.items) ? raw.items : [])
    .filter((i) => i && typeof i.path === "string" && i.path.startsWith("share/") && !i.path.includes(".."))
    .map((i) => ({ name: String(i.name || "file"), type: String(i.type || ""), path: i.path, size: Number(i.size) || 0 }));
  const text = String(raw?.text ?? "").trim(), subject = oneLine(raw?.subject);
  return items.length || text || subject ? { items, text, subject } : null;
}

const cut = (s) => (s.length <= TITLE_MAX ? s : s.slice(0, TITLE_MAX - 1).trimEnd() + "…");

/** Title and notes of a new task. The title is one short line; the rest of a long text goes to the notes. */
export function newTaskOf(shared) {
  const { text, subject, items } = shared;
  const first = oneLine(text.split(/\r?\n/).find((l) => l.trim()) ?? "");
  let title, notes = "";
  if (subject) { title = subject; notes = text; }
  else if (first) { title = first; notes = oneLine(text) === first && first.length <= TITLE_MAX ? "" : text; }
  else title = items.length === 1 ? items[0].name : `${items.length} shared files`;
  return { title: cut(title), notes };
}

/** Text to add to an open task's notes (no duplicate of a text already there). */
export function appendNotes(notes, shared) {
  const add = [shared.subject, shared.text].filter(Boolean).join("\n");
  if (!add || (notes ?? "").includes(add)) return notes ?? "";
  return notes ? `${notes}\n${add}` : add;
}

/** One line for the question: what arrived. */
export function summaryOf(shared) {
  const n = shared.items.length, parts = [];
  if (n) parts.push(n === 1 ? shared.items[0].name : `${n} files`);
  if (shared.text || shared.subject) parts.push(n ? "text" : (shared.subject || oneLine(shared.text)).slice(0, 60));
  return parts.join(" and ");
}
