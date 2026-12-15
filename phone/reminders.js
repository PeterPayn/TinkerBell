// PF8: which phone notifications should exist. Pure: no page, no plugin. The app asks for this plan after every
// change and at start, cancels what it raised before and schedules the plan again (tools/reminders.test.mjs).
//
// Rules (docs/plans/pocket-full.md, R4 item 2 and decision 4):
// - A time you set yourself rings: a snooze time, or a due date with a time of day. Always, workdays or not.
// - A due date without a time rings once at the "due today" time of that day. Workdays only skips it on a weekend.
// - The optional daily brief rings at the time you pick, on workdays when that setting is on.
export const REMINDER_DEFAULTS = { reminders: true, workdaysOnly: false, dueAt: "09:00", briefAt: "" };
export const HORIZON_DAYS = 30; // plan this far ahead; the plan is rebuilt at every start and change
export const MAX_REMINDERS = 60; // iOS keeps at most 64 pending notifications

const clock = (text) => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text ?? "");
  return m && +m[1] < 24 && +m[2] < 60 ? [+m[1], +m[2]] : null;
};
export const clockKnown = (text) => text === "" || clock(text) !== null;
const isWorkday = (d) => d.getDay() >= 1 && d.getDay() <= 5;
const at = (day, [h, m]) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m, 0).getTime() / 1000;

// A stable positive 31-bit id from a text, so a task keeps its notification id between plans.
export function reminderId(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 2147483647 || 1;
}

const nameOf = (t) => (t.private ? "Private item" : (t.origin === "phone" ? t.raw_text : t.text) || "Task");
const keyOf = (t) => (t.origin === "phone" ? "own:" : "laptop:") + t.id;

/**
 * tasks: the saved task list. now: unix seconds. todayCount: what the brief says for today (optional).
 * Returns [{ id, at, title, body, key }] sorted by time, at most MAX_REMINDERS, none in the past.
 */
export function planReminders(tasks, settings, now, todayCount = null) {
  const s = { ...REMINDER_DEFAULTS, ...settings };
  if (!s.reminders && !s.briefAt) return [];
  const out = [];
  const end = now + HORIZON_DAYS * 86400;
  const push = (kind, key, when, title, body) => {
    if (when > now && when <= end) out.push({ id: reminderId(kind + ":" + key + ":" + when), at: when, title, body, key });
  };
  const dueClock = clock(s.dueAt) ?? clock(REMINDER_DEFAULTS.dueAt);
  if (s.reminders) {
    for (const t of tasks) {
      if (t.archived_at != null || t.deleted_at != null || t.status === "done") continue;
      const key = keyOf(t);
      const name = nameOf(t);
      if (t.snooze_until && !t.snooze_never) push("snooze", key, t.snooze_until, name, "Back on your list");
      if (t.follow_up_at) push("due", key, t.follow_up_at, name, "Due now");
      else if (t.due_date) {
        const day = new Date(t.due_date + "T12:00:00");
        if (!Number.isNaN(day.getTime()) && (!s.workdaysOnly || isWorkday(day))) push("duedate", key, at(day, dueClock), name, "Due today");
      }
    }
  }
  const briefClock = clock(s.briefAt);
  if (briefClock) {
    const first = new Date(now * 1000);
    for (let i = 0; i <= HORIZON_DAYS; i++) {
      const day = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, 12);
      if (s.workdaysOnly && !isWorkday(day)) continue;
      const when = at(day, briefClock);
      const same = new Date(when * 1000).toDateString() === first.toDateString();
      const body = same && todayCount != null ? `Brief: ${todayCount} today` : "Brief: your tasks for today";
      push("brief", "brief", when, "TinkerBell Pocket", body);
    }
  }
  return out.sort((a, b) => a.at - b.at || a.id - b.id).slice(0, MAX_REMINDERS);
}

/** A tap on a notification: which task to open, or the brief. */
export function tapTarget(extra) {
  const key = extra?.key;
  if (key === "brief") return { brief: true };
  const m = /^(own|laptop):(.+)$/.exec(key ?? "");
  return m ? { kind: m[1], id: m[2] } : null;
}
