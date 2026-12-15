// PF6: list sorting and the End of day plan. Pure functions (no page, no clock, no storage), tested by tools/views.test.mjs.
import { localToday } from "./compose.js";

/** The sort choices of the task list: [key, label]. "default" keeps the list as it is. */
export const SORTS = [["default", "Default"], ["due", "Due date"], ["important", "Important first"], ["name", "Name"], ["newest", "Newest first"]];
export const sortKnown = (key) => SORTS.some(([k]) => k === key);

/** A stable sort of list items by one of SORTS. `when` is the shown due or snooze time (seconds) or null. */
export function sortItems(items, mode) {
  if (!sortKnown(mode) || mode === "default") return items;
  const key = (it) => {
    if (mode === "due") return it.when ?? Infinity;
    if (mode === "important") return it.important ? 0 : 1;
    if (mode === "newest") return -(it.created ?? 0);
    return String(it.text).toLowerCase();
  };
  return items.map((it, i) => [it, i]).sort(([a, i], [b, j]) => {
    const x = key(a), y = key(b);
    const c = typeof x === "string" ? x.localeCompare(y) : x === y ? 0 : x < y ? -1 : 1;
    return c || i - j;
  }).map(([it]) => it);
}

const finished = (t) => t.status === "done" && t.deleted_at == null && t.archived_at == null && t.closed_at != null;

/**
 * What End of day celebrates: every Done task that was not celebrated since it was last closed, newest day first.
 * Private tasks show as "Private item". Deleted tasks are skipped. Returns [{ day, items: [{ key, label }] }].
 */
export function endOfDayPlan(tasks) {
  const days = new Map();
  const todo = tasks.filter((t) => finished(t) && !(t.celebrated_at != null && t.celebrated_at >= t.closed_at))
    .sort((a, b) => b.closed_at - a.closed_at);
  for (const t of todo) {
    const day = localToday(new Date(t.closed_at * 1000));
    if (!days.has(day)) days.set(day, []);
    days.get(day).push({ key: t.origin + ":" + t.id, label: t.private ? "Private item" : t.text });
  }
  return [...days].map(([day, items]) => ({ day, items }));
}

/** Marks what End of day showed as celebrated. Returns how many tasks were marked. */
export function markCelebrated(tasks, plan, now) {
  const keys = new Set(plan.flatMap((d) => d.items.map((i) => i.key)));
  let n = 0;
  for (const t of tasks) if (keys.has(t.origin + ":" + t.id)) { t.celebrated_at = now; n += 1; }
  return n;
}

/** "Today", "Yesterday" or the date, for the End of day groups. */
export function dayName(day, today) {
  if (day === today) return "Today";
  const y = new Date(today + "T12:00:00");
  y.setDate(y.getDate() - 1);
  return day === localToday(y) ? "Yesterday" : day;
}

/** The app-icon shortcuts (Android long-press): the link a shortcut opens, and what it means. */
export const SHORTCUT_SCHEME = "tinkerbell-pocket://";
export function shortcutOf(url) {
  const m = /^tinkerbell-pocket:\/\/(new|brief|today)\/?$/i.exec(String(url ?? "").trim());
  return m ? m[1].toLowerCase() : null;
}
