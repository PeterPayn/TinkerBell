// Pocket brief selection, daily prompt and deck state. Times are Unix seconds.
// Shared day/triage rules remain in snooze.js (also used by the desktop).
import { briefGroup, briefRank, endOfDay, dayKey, hourOf, SOON_DAYS } from './snooze.js';

export const taskKey = (task) => `${task.origin === 'phone' ? 'own' : 'laptop'}:${task.id}`;
export function taskDue(task) {
  if (task.follow_up_at) return task.follow_up_at;
  if (!task.due_date) return null;
  const [y, m, d] = task.due_date.split('-').map(Number);
  return Math.floor(new Date(y, m - 1, d, 23, 59, 0).getTime() / 1000);
}
export function taskBrief(task, seen, now, keep = false) {
  if (task.archived_at !== null || task.deleted_at !== null || task.status === 'done') return null;
  return briefGroup({ due: taskDue(task), snooze: task.snooze_until, never: task.snooze_never,
    timing: task.timing_at, status: task.status, modified: task.modified_at,
    // Captures are unsorted until planned, like an imported phone line in the PC Inbox.
    inbox: task.inbox || task.origin === 'phone', created: task.created_at },
    now, endOfDay(now), endOfDay(now, SOON_DAYS), (seen?.[taskKey(task)] ?? 0) > endOfDay(now) - 86400, keep);
}
export function briefEntries(tasks, seen, now) {
  return tasks.map((task) => ({ task, group: taskBrief(task, seen, now) }))
    .filter((row) => row.group !== null)
    .sort((a, b) => briefRank(a.group) - briefRank(b.group)
      || (taskDue(a.task) ?? Infinity) - (taskDue(b.task) ?? Infinity)
      || Number(b.task.important) - Number(a.task.important))
    .map(({ task }) => task);
}
export function promptDue(prompt, now, count) {
  return count > 0 && hourOf(now) >= 5 && prompt?.day !== dayKey(now) && !(prompt?.snoozeUntil > now);
}
export function promptAnswer(answer, now) {
  return answer === 'later' ? { day: '', snoozeUntil: now + 3600 } : { day: dayKey(now), snoozeUntil: 0 };
}

// Positions are stable within a round. Reviewed cards can be revisited; closed cards are skipped.
export class BriefDeck {
  constructor(keys) { this.order = [...keys]; this.index = 0; this.handled = new Set(); this.removed = new Set(); }
  get key() { return this.order[this.index] ?? null; }
  get skipped() { return this.order.filter((key) => !this.handled.has(key)); }
  get canBack() { return this.previousIndex() >= 0; }
  previousIndex() {
    let i = this.index - 1;
    while (i >= 0 && this.removed.has(this.order[i])) i--;
    return i;
  }
  move(direction) {
    if (direction < 0) { const i = this.previousIndex(); if (i < 0) return false; this.index = i; return true; }
    if (!this.key) return false;
    do { this.index++; } while (this.removed.has(this.key));
    return true;
  }
  answer(closed = false) {
    if (!this.key) return;
    this.handled.add(this.key);
    if (closed) this.removed.add(this.key);
    this.move(1);
  }
  retry() { this.order = this.skipped; this.index = 0; this.handled.clear(); this.removed.clear(); }
  snapshot() { return { order: [...this.order], index: this.index, handled: [...this.handled], removed: [...this.removed] }; }
  restore(s) { this.order = [...s.order]; this.index = s.index; this.handled = new Set(s.handled); this.removed = new Set(s.removed); }
}
