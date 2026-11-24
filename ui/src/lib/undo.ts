// Complete entry-panel Undo snapshot; text and description use the editor's own Undo.
import type { Detail, Schedule, Status } from "./api";

export interface EntrySnapshot {
  status: Status;
  private: boolean;
  inbox: boolean;
  important: boolean;
  follow_up_at: number | null;
  snooze_until: number | null;
  snooze_never: boolean;
  handed_to: string | null;
  timing_at: number;
  closed_at: number | null;
  deleted_at: number | null;
  tags: number[];
  persons: number[];
  schedule: Schedule | null;
}

export const snap = (x: Detail): EntrySnapshot => ({
  status: x.status, private: x.private, inbox: x.inbox, important: x.important,
  follow_up_at: x.follow_up_at, snooze_until: x.snooze_until, snooze_never: x.snooze_never,
  handed_to: x.handed_to, timing_at: x.timing_at, closed_at: x.closed_at, deleted_at: x.deleted_at,
  tags: x.tags.map(t => t.id).sort((a, b) => a - b),
  persons: x.persons.map(p => p.id).sort((a, b) => a - b),
  schedule: x.schedule ? { ...x.schedule, rule: { ...x.schedule.rule } } : null,
});

export const snapshotChanged = (before: EntrySnapshot, after: EntrySnapshot): boolean =>
  JSON.stringify(before) !== JSON.stringify(after);

// Pass the captured id through every asynchronous step, not the live selection.
export async function forEntry<T>(eid: number, change: (id: number) => Promise<T>): Promise<T> {
  return change(eid);
}
