// What the entry panel puts back on Undo. `snap` takes a picture of everything a panel change can alter;
// `undoSteps` turns two pictures into the calls that restore the first one. Pure, so it is tested (tools/undo.test.mjs).
import type { Detail, Rule } from "./api";

export interface Snap {
  priv: boolean;
  inbox: boolean;
  important: boolean;
  due: number | null;
  status: string;
  until: number | null;
  never: boolean;
  handed: string | null;
  tags: number[];
  persons: number[];
  repeat: { rule: Rule; paused: boolean } | null;
  deleted: boolean;
}

export type Step =
  | { op: "restore" }
  | { op: "delete" }
  | { op: "handOff"; to: string; due: number | null }
  | { op: "takeBack" }
  | { op: "status"; status: string }
  | { op: "flags"; flags: { private?: boolean; inbox?: boolean; important?: boolean } }
  | { op: "due"; due: number | null }
  | { op: "snooze"; until: number | null; never: boolean }
  | { op: "detachTag" | "attachTag" | "detachPerson" | "attachPerson"; id: number }
  | { op: "repeat"; rule: Rule | null }
  | { op: "pause"; paused: boolean };

export const snap = (x: Detail): Snap => ({
  priv: x.private,
  inbox: x.inbox,
  important: x.important,
  due: x.follow_up_at,
  status: x.status,
  until: x.snooze_until,
  never: x.snooze_never,
  handed: x.handed_to ?? null,
  tags: x.tags.map((t) => t.id),
  persons: x.persons.map((p) => p.id),
  repeat: x.schedule ? { rule: x.schedule.rule, paused: x.schedule.paused } : null,
  deleted: x.deleted_at != null,
});

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The calls that turn `after` back into `before`, in the order they must run. Empty when nothing changed. */
export function undoSteps(before: Snap, after: Snap): Step[] {
  const steps: Step[] = [];
  // An entry that was deleted comes back first, so the other puts-back are not refused.
  if (after.deleted && !before.deleted) steps.push({ op: "restore" });

  // Hand off and Take back set status and follow-up date themselves; the later steps correct what they overwrite.
  let status = after.status;
  let due = after.due;
  if (before.handed !== after.handed) {
    if (before.handed) {
      steps.push({ op: "handOff", to: before.handed, due: before.due });
      status = "waiting";
      due = before.due;
    } else {
      steps.push({ op: "takeBack" });
      status = "open";
      due = null;
    }
  }
  if (status !== before.status) steps.push({ op: "status", status: before.status });
  if (due !== before.due) steps.push({ op: "due", due: before.due });

  const flags: { private?: boolean; inbox?: boolean; important?: boolean } = {};
  if (before.priv !== after.priv) flags.private = before.priv;
  if (before.inbox !== after.inbox) flags.inbox = before.inbox;
  if (before.important !== after.important) flags.important = before.important;
  if (Object.keys(flags).length) steps.push({ op: "flags", flags });

  if (before.until !== after.until || before.never !== after.never) steps.push({ op: "snooze", until: before.until, never: before.never });
  for (const t of after.tags.filter((x) => !before.tags.includes(x))) steps.push({ op: "detachTag", id: t });
  for (const t of before.tags.filter((x) => !after.tags.includes(x))) steps.push({ op: "attachTag", id: t });
  for (const p of after.persons.filter((x) => !before.persons.includes(x))) steps.push({ op: "detachPerson", id: p });
  for (const p of before.persons.filter((x) => !after.persons.includes(x))) steps.push({ op: "attachPerson", id: p });

  // A new rule makes a fresh, running schedule; pausing is put back afterwards.
  let paused = after.repeat?.paused ?? false;
  if (!same(before.repeat?.rule, after.repeat?.rule)) {
    steps.push({ op: "repeat", rule: before.repeat?.rule ?? null });
    paused = false;
  }
  if (before.repeat && before.repeat.paused !== paused) steps.push({ op: "pause", paused: before.repeat.paused });

  if (before.deleted && !after.deleted) steps.push({ op: "delete" });
  return steps;
}
