// Tasks as the list sees them: views of the state and the list filter.
import { taskBrief } from "../brief.js";
import { systemWord } from "../compose.js";
import { inToday, shownWhen } from "../snooze.js";
import { dateSeconds, taskKey } from "../task-edit.js";
import { poolOf } from "./composer.js";
import { focusKey } from "./focus.js";
import { lingering } from "./list.js";
import { state } from "./store.js";

// The list filter lives only in memory: every start shows the open entries again.
export const filter = { status: "open", source: "all", tag: "", person: "", due: false, imp: false, q: "" };

export const lineAt = (l) => l.at || l.created;
export const lineState = (l) => (l.drop ? "dropped" : l.done ? "done" : l.waiting ? "waiting" : "open");
export const lineNote = (l) => state.notes["own:" + l.id] || "";
// Phone lines the laptop has not heard yet, or that changed since it last confirmed them (dropped lines included).
export const sendable = () => state.lines.filter((l) => l.synced === undefined || lineAt(l) > l.synced);

// Laptop tasks as the phone has them now, and which of them differ from what the laptop last agreed to.
export const lapState = (e) => (e.done ? "done" : e.status);
export const lapNote = (e) => state.notes["laptop:" + e.id] || "";
const lapSnap = (e) => ({ text: e.text, state: lapState(e), important: e.important, snooze: e.snooze || null, note: lapNote(e) });
function lapChanged(e) {
  const s = lapSnap(e);
  const b = e.base;
  return s.text !== b.text || s.state !== b.status || s.important !== b.important || s.snooze !== (b.snooze || null) || s.note !== (b.note || "");
}
export const lapTasks = () => state.laptop.entries.filter(lapChanged).map((e) => ({ id: e.id, base: e.mod || 0, at: e.at || Date.now(), ...lapSnap(e) }));

const isImportant = (text) => /(^|\s)#important(\s|$)/i.test(text);
export function tagsOf(text) {
  const out = [];
  for (const m of text.matchAll(/(^|\s)#([^\s#+]+)/g)) {
    const n = m[2].toLowerCase();
    if (!n.includes(":") && !systemWord(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

function endOfToday() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

// The due day of a phone line: the end of that day, so it only turns overdue after the day is over.
function dueWhen(line) {
  const iso = state.tasks.find((t) => t.origin === "phone" && t.id === line.id)?.due_date;
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(new Date(y, m - 1, d, 23, 59, 0).getTime() / 1000);
}

export function allItems() {
  const now = Math.floor(Date.now() / 1000);
  const todayEnd = Math.floor(endOfToday() / 1000);
  const tasks = new Map(state.tasks.map((t) => [taskKey(t), t]));
  const briefOf = (kind, id, closed) => {
    const key = kind + ":" + id;
    const task = tasks.get(key);
    return closed || !task ? null : taskBrief(task, state.briefSeen, now, focusKey === key);
  };
  return state.tasks.filter((t) => t.archived_at === null).map((t) => {
    const kind = t.origin === 'phone' ? 'own' : 'laptop';
    const parts = {due:t.follow_up_at ?? (t.due_date ? dateSeconds(t.due_date) : null), snooze:t.snooze_until, never:t.snooze_never, timing:t.timing_at};
    const done = t.status === 'done', dropped = t.deleted_at !== null;
    return {created:t.created_at,kind,id:String(t.id),text:kind === 'own' ? t.raw_text : t.text,tags:t.tags,persons:t.persons,done,dropped,waiting:t.status === 'waiting',important:t.important,
      when:shownWhen(parts,now),today:inToday(parts,now,todayEnd),
      brief:briefOf(kind,t.id,done || dropped),private:Boolean(t.private)};
  });
}

export function passes(it) {
  // Open shows the open and the waiting entries; Waiting only the waiting ones.
  // A row just finished (done or dropped) stays a moment, so the tick is seen and can be undone.
  const finished = it.done || it.dropped;
  const stay = lingering.has(it.kind + ":" + it.id);
  if (filter.status === "brief" && !(it.brief !== null || (finished && stay))) return false;
  if (filter.status === "today" && !((it.today && !finished) || (finished && stay))) return false;
  if (filter.status === "open" && finished && !stay) return false;
  if (filter.status === "waiting" && !(it.waiting && (!finished || stay))) return false;
  if (filter.status === "done" && !(it.done && !it.dropped)) return false;
  if (filter.status === "dropped" && !it.dropped) return false;
  if (filter.q && !it.text.toLowerCase().includes(filter.q)) return false;
  if (filter.imp && !it.important) return false;
  if (filter.source === "phone" && it.kind !== "own") return false;
  if (filter.source === "laptop" && it.kind !== "laptop") return false;
  if (filter.tag && !it.tags.some((n)=>n.toLowerCase()===filter.tag.toLowerCase())) return false;
  if (filter.person && !it.persons.some((n)=>n.toLowerCase()===filter.person.toLowerCase())) return false;
  if (filter.due && !it.today) return false;
  return true;
}

function personsOf(text) {
  const out = [];
  for (const m of text.matchAll(/(^|\s)\+([^\s#+]+)/g)) { const n = m[2].toLowerCase(); if (!out.includes(n)) out.push(n); }
  return out;
}
// Adding while a tag or person is in view puts the line into that view (it carries the tag or person).
export function scopeAdd(kind, names) {
  const k = kind === "tags" ? filter.tag : filter.person;
  if (!k) return names;
  const pool = poolOf(kind, true);
  const canon = pool.find((n) => n.toLowerCase() === k) ?? k;
  return names.some((n) => n.toLowerCase() === k) ? names : [...names, canon];
}
export function filterActive() { return filter.source !== "all" || filter.due || filter.imp; } // the tag and person are shown in the scope row
