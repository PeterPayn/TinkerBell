// PF5: the phone's style setting and its tag, person and folder management. Pure functions on the saved
// document (no page, no clock, no storage), so tools/lists.test.mjs can check them.
//
// Two styles, one set of data. "Standalone" shows the management controls (rename, colour, hide, delete, folders).
// "PC companion" hides them: the PC owns the lists, the phone still shows them and a new tag or person can still be
// typed. The style never changes data; it only decides which controls are shown. Hide, colour and folders are kept
// per phone in `doc.listInfo` (keyed by lower-case name); they do not travel in a sync yet.
import { usable, isTopic } from "./compose.js";

export const STYLES = ["standalone", "companion"];
const low = (s) => String(s).toLowerCase();
const KINDS = ["tags", "persons"];
const nameOf = (n) => String(n?.name ?? n);

/** The style in force: the one the user picked, else companion when a PC has sent lists, else standalone. */
export function styleOf(doc) {
  const s = doc.settings?.style;
  if (STYLES.includes(s)) return s;
  const pc = (doc.laptop?.tags?.length ?? 0) + (doc.laptop?.persons?.length ?? 0) > 0 || Boolean(doc.laptop?.dbId);
  return pc ? "companion" : "standalone";
}

/** True once the user has chosen (the onboarding question is asked until then). */
export const styleChosen = (doc) => STYLES.includes(doc.settings?.style);

export const canManage = (doc) => styleOf(doc) === "standalone";

export function setStyle(doc, style) {
  if (!STYLES.includes(style)) throw new Error("Unknown style.");
  doc.settings.style = style;
}

/** The per-phone extras: colour, hidden and folder per name, and the folders themselves. */
export function infoStore(doc) {
  const s = (doc.listInfo ??= { tags: {}, persons: {}, folders: [] });
  s.tags ??= {}; s.persons ??= {}; s.folders ??= [];
  return s;
}

export function infoOf(doc, kind, name) {
  const i = infoStore(doc)[kind][low(name)] ?? {};
  return { color: i.color ?? "", hidden: i.hidden === true, folder: i.folder ?? "" };
}

function setInfo(doc, kind, name, patch) {
  const store = infoStore(doc)[kind];
  const next = { ...store[low(name)], ...patch };
  for (const k of Object.keys(next)) if (next[k] === "" || next[k] === false || next[k] == null) delete next[k];
  if (Object.keys(next).length) store[low(name)] = next; else delete store[low(name)];
}

/** Every name of one kind the phone knows, with how many tasks use it, sorted. PC names keep their own spelling. */
export function namesWithUse(doc, kind) {
  const found = new Map();
  const add = (n) => { if (typeof n === "string" && n && !found.has(low(n))) found.set(low(n), { name: n, uses: 0 }); };
  const ok = kind === "tags" ? isTopic : usable;
  for (const n of doc.laptop?.[kind] ?? []) if (ok(nameOf(n))) add(nameOf(n));
  for (const n of doc.mine?.[kind] ?? []) add(n);
  for (const t of doc.tasks ?? []) for (const n of t[kind] ?? []) add(n);
  for (const t of doc.tasks ?? []) for (const n of t[kind] ?? []) found.get(low(n)).uses += 1;
  return [...found.values()].sort((a, b) => low(a.name).localeCompare(low(b.name)));
}

function check(doc, kind, from, to) {
  const name = String(to).trim().replace(kind === "tags" ? /^#/ : /^\+/, "");
  if (!(kind === "tags" ? isTopic(name) : usable(name))) return { error: kind === "tags" ? "A tag is one word without spaces, # or :." : "A name is one word without spaces, # or +." };
  const clash = namesWithUse(doc, kind).find((x) => low(x.name) === low(name) && low(x.name) !== low(from));
  if (clash) return { error: `"${clash.name}" already exists.` };
  return { name };
}

const mapNames = (arr, from, to) => {
  const out = [];
  for (const n of arr) { const v = low(n) === low(from) ? to : n; if (!out.some((x) => low(x) === low(v))) out.push(v); }
  return out;
};
const dropName = (arr, name) => arr.filter((n) => low(n) !== low(name));

function eachList(doc, kind, fn) {
  // fn(array) returns the new array; entries of the PC list may be objects, so they are handled apart.
  for (const t of doc.tasks ?? []) if (Array.isArray(t[kind])) t[kind] = fn(t[kind]);
  if (doc.mine?.[kind]) doc.mine[kind] = fn(doc.mine[kind]);
  if (doc.compose?.[kind]) doc.compose[kind] = fn(doc.compose[kind]);
}

function touch(task, now) {
  task.modified_at = now;
  if (task.sync) task.sync.phone_changed = now * 1000;
}

/** Renames a tag or person everywhere on the phone. Returns { ok, changed } or { error }. */
export function renameName(doc, kind, from, to, now) {
  if (!KINDS.includes(kind)) throw new Error("Unknown kind.");
  const c = check(doc, kind, from, to);
  if (c.error) return { error: c.error };
  const name = c.name;
  let changed = 0;
  for (const t of doc.tasks ?? []) if ((t[kind] ?? []).some((n) => low(n) === low(from))) { t[kind] = mapNames(t[kind], from, name); touch(t, now); changed += 1; }
  if (doc.mine?.[kind]) doc.mine[kind] = mapNames(doc.mine[kind], from, name);
  if (doc.compose?.[kind]) doc.compose[kind] = mapNames(doc.compose[kind], from, name);
  const pc = doc.laptop?.[kind];
  if (Array.isArray(pc)) doc.laptop[kind] = pc.map((n) => (low(nameOf(n)) === low(from) ? (typeof n === "string" ? name : { ...n, name }) : n));
  const store = infoStore(doc)[kind];
  if (store[low(from)] && low(from) !== low(name)) { store[low(name)] = store[low(from)]; delete store[low(from)]; }
  const reg = doc.syncEngine?.lists?.[kind];
  if (reg?.[low(from)]) { const e = reg[low(from)]; delete reg[low(from)]; reg[low(name)] = { ...e, name }; }
  return { ok: true, changed };
}

/** Removes a tag or person from every task and list on the phone. Returns how many tasks changed. */
export function deleteName(doc, kind, name, now) {
  let changed = 0;
  for (const t of doc.tasks ?? []) if ((t[kind] ?? []).some((n) => low(n) === low(name))) { t[kind] = dropName(t[kind], name); touch(t, now); changed += 1; }
  if (doc.mine?.[kind]) doc.mine[kind] = dropName(doc.mine[kind], name);
  if (doc.compose?.[kind]) doc.compose[kind] = dropName(doc.compose[kind], name);
  if (Array.isArray(doc.laptop?.[kind])) doc.laptop[kind] = doc.laptop[kind].filter((n) => low(nameOf(n)) !== low(name));
  delete infoStore(doc)[kind][low(name)];
  if (doc.syncEngine?.lists?.[kind]) delete doc.syncEngine.lists[kind][low(name)];
  return changed;
}

export const setHidden = (doc, kind, name, hidden) => setInfo(doc, kind, name, { hidden: hidden === true });
export const setColor = (doc, name, color) => setInfo(doc, "tags", name, { color: /^#[0-9a-f]{6}$/i.test(color) ? color : "" });
export const setFolder = (doc, kind, name, folderId) => setInfo(doc, kind, name, { folder: infoStore(doc).folders.some((f) => f.id === folderId) ? folderId : "" });

export function addFolder(doc, name, id) {
  const n = String(name).trim();
  if (!n) return { error: "A folder needs a name." };
  const f = infoStore(doc).folders;
  if (f.some((x) => low(x.name) === low(n))) return { error: `"${n}" already exists.` };
  f.push({ id, name: n });
  return { ok: true, id };
}

export function renameFolder(doc, id, name) {
  const n = String(name).trim();
  const f = infoStore(doc).folders;
  if (!n) return { error: "A folder needs a name." };
  if (f.some((x) => x.id !== id && low(x.name) === low(n))) return { error: `"${n}" already exists.` };
  const hit = f.find((x) => x.id === id);
  if (!hit) return { error: "That folder is gone." };
  hit.name = n;
  return { ok: true };
}

/** Deletes a folder; its tags and people stay and become unfiled. */
export function deleteFolder(doc, id) {
  const s = infoStore(doc);
  s.folders = s.folders.filter((f) => f.id !== id);
  for (const kind of KINDS) for (const key of Object.keys(s[kind])) if (s[kind][key].folder === id) { delete s[kind][key].folder; if (!Object.keys(s[kind][key]).length) delete s[kind][key]; }
}

/** The rows the management page shows: names grouped by folder (unfiled last), each with its info. */
export function managedRows(doc, kind) {
  const folders = infoStore(doc).folders;
  const rows = namesWithUse(doc, kind).map((x) => ({ ...x, ...infoOf(doc, kind, x.name) }));
  return [...folders.map((f) => ({ folder: f, rows: rows.filter((r) => r.folder === f.id) })), { folder: null, rows: rows.filter((r) => !folders.some((f) => f.id === r.folder)) }];
}
