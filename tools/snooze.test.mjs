// Snooze choices land on working days (Mon-Fri). Run: node --test tools/snooze.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { snoozeUntil, workingDaysAhead, dueLabel, SNOOZE_CHOICES, closestChoice, inToday, shownWhen, briefGroup, briefRank, BRIEF_DUE, BRIEF_SOON, BRIEF_UNTOUCHED, BRIEF_ADDED } from "../phone/snooze.js";

const at = (y, m, d, h = 12) => Math.floor(new Date(y, m - 1, d, h).getTime() / 1000);
const parts = (secs) => {
  const d = new Date(secs * 1000);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours()];
};

test("shared PC and phone Today and due vectors", () => {
  const now = 1_800_000_000;
  const end = now + 36_000;
  const cases = JSON.parse(readFileSync(new URL("./rules-cases.json", import.meta.url), "utf8"));
  for (const c of cases) {
    const row = { due: c.due === null ? null : now + c.due, snooze: c.snooze === null ? null : now + c.snooze,
      timing: now + c.timing, never: c.never };
    assert.equal(inToday(row, now, end), c.today, c.name);
    const shown = shownWhen(row, now);
    assert.equal(shown, c.shown === null ? null : now + c.shown, c.name);
    assert.equal(dueLabel(shown, now).text, c.label, c.name);
    // The brief is Today minus what is asleep or reviewed (core `day_group`); a fresh entry is never untouched.
    const group = briefGroup({ ...row, status: "open", modified: now }, now, end, now + 3 * 86400);
    assert.equal(group !== null, c.brief, c.name);
  }
});

test("brief groups: due, soon, untouched, reviewed, asleep", () => {
  const now = 1_800_000_000;
  const end = now + 36_000;
  const soon = now + 3 * 86400;
  const base = { due: null, snooze: null, timing: 0, never: false, status: "open", modified: now };
  assert.equal(briefGroup({ ...base, due: now - 100 }, now, end, soon), BRIEF_DUE);
  assert.equal(briefGroup({ ...base, due: end + 86400 }, now, end, soon), BRIEF_SOON);
  assert.equal(briefGroup({ ...base, due: soon + 1 }, now, end, soon), null);
  assert.equal(briefGroup({ ...base, modified: now - 15 * 86400 }, now, end, soon), BRIEF_UNTOUCHED);
  assert.equal(briefGroup({ ...base, status: "waiting", modified: now - 15 * 86400 }, now, end, soon), null);
  assert.equal(briefGroup({ ...base, modified: now - 13 * 86400 }, now, end, soon), null);
  assert.equal(briefGroup({ ...base, due: now - 100 }, now, end, soon, true), null);
  assert.equal(briefGroup({ ...base, due: now - 100, snooze: now + 600, timing: now }, now, end, soon), null);
  assert.equal(briefGroup(base, now, end, soon, false, true), BRIEF_UNTOUCHED);
});

// 2026-11-19 is a Thursday.
test("3 working days from Thursday is Tuesday, 9:00", () => {
  assert.deepEqual(parts(snoozeUntil("in_3_days", at(2026, 11, 19))), [2026, 11, 24, 9]);
});
test("3 working days from Monday is Thursday", () => {
  assert.deepEqual(parts(snoozeUntil("in_3_days", at(2026, 11, 16))), [2026, 11, 19, 9]);
});
test("3 working days from Saturday is Wednesday", () => {
  assert.deepEqual(parts(snoozeUntil("in_3_days", at(2026, 11, 21))), [2026, 11, 25, 9]);
});
test("3 working days crosses a month end", () => {
  assert.deepEqual(parts(snoozeUntil("in_3_days", at(2026, 11, 27))), [2026, 12, 2, 9]);
});
test("tomorrow morning on Friday and Saturday is Monday", () => {
  assert.deepEqual(parts(snoozeUntil("tomorrow", at(2026, 11, 20))), [2026, 11, 23, 9]);
  assert.deepEqual(parts(snoozeUntil("tomorrow", at(2026, 11, 21))), [2026, 11, 23, 9]);
});
test("later today stays today on a working day", () => {
  assert.equal(snoozeUntil("later_today", at(2026, 11, 19, 10)), at(2026, 11, 19, 13));
});
test("later today on Saturday, or rolling into it, is Monday morning", () => {
  assert.deepEqual(parts(snoozeUntil("later_today", at(2026, 11, 21, 10))), [2026, 11, 23, 9]);
  assert.deepEqual(parts(snoozeUntil("later_today", at(2026, 11, 20, 22))), [2026, 11, 23, 9]);
});
test("next Monday and never are unchanged", () => {
  assert.deepEqual(parts(snoozeUntil("next_monday", at(2026, 11, 19))), [2026, 11, 23, 9]);
  assert.equal(snoozeUntil("never", at(2026, 11, 19)), null);
});
test("workingDaysAhead counts calendar days", () => {
  assert.equal(workingDaysAhead(new Date(2026, 10, 20), 1), 3);
});

test("every choice on the list gives a time", () => {
  for (const [id] of SNOOZE_CHOICES) assert.equal(typeof snoozeUntil(id, at(2026, 11, 19)), "number", id);
});
test("closestChoice lights the saved choice", () => {
  const now = at(2026, 11, 19);
  assert.equal(closestChoice(snoozeUntil("in_3_days", now), false, now), "in_3_days");
  assert.equal(closestChoice(null, true, now), "never");
  assert.equal(closestChoice(null, false, now), null);
});
test("due labels in plain words", () => {
  const now = at(2026, 11, 19);
  assert.deepEqual(dueLabel(null, now), { text: "", late: false });
  assert.deepEqual(dueLabel(now - 60, now), { text: "overdue", late: true });
  assert.equal(dueLabel(now + 86400, now).text, "tomorrow");
  assert.equal(dueLabel(now + 86400 * 5, now).text, "in 5 days");
});

// Owner decisions 2026-11-23: Today and the due column follow the same rules as the core.
test("today counts follow-ups and snoozes like the core", () => {
  const now = at(2026, 11, 23, 10);
  const end = at(2026, 11, 23, 23) + 3599;
  assert.equal(inToday({ due: now - 86400, snooze: null }, now, end), true, "overdue");
  assert.equal(inToday({ due: null, snooze: now + 600 }, now, end), true, "snoozed until later today");
  assert.equal(inToday({ due: null, snooze: now - 100, timing: now - 200 }, now, end), true, "snooze ran out, timing not changed since");
  assert.equal(inToday({ due: null, snooze: now - 100, timing: now - 50 }, now, end), false, "follow-up or snooze changed since: settled");
  assert.equal(inToday({ due: now - 86400, snooze: now + 86400 }, now, end), false, "snoozed to a later day");
  assert.equal(inToday({ due: now - 86400, snooze: null, never: true }, now, end), false, "don't remind me");
});

test("the due column hides a settled snooze", () => {
  const now = at(2026, 11, 23, 10);
  assert.equal(shownWhen({ due: now + 5, snooze: now + 9 }, now), now + 5, "follow-up first");
  assert.equal(shownWhen({ due: null, snooze: now + 9 }, now), now + 9, "else the snooze");
  assert.equal(shownWhen({ due: null, snooze: now - 100, timing: now - 200 }, now), now - 100, "ran out, timing unchanged: overdue");
  assert.equal(shownWhen({ due: null, snooze: now - 100, timing: now - 50 }, now), null, "settled: nothing");
});

test("brief group: added today, same rule as the core", () => {
  const now = 1_800_000_000;
  const end = now + 36_000;
  const soon = now + 3 * 86400;
  const fresh = { due: null, snooze: null, timing: 0, never: false, status: "open", modified: now, inbox: true, created: now - 600 };
  assert.equal(briefGroup(fresh, now, end, soon), BRIEF_ADDED);
  // Planned, sent on, closed to the brief or settled: out. Editing the text changes none of these fields.
  assert.equal(briefGroup({ ...fresh, due: end + 86400 }, now, end, soon), BRIEF_SOON);
  assert.equal(briefGroup({ ...fresh, snooze: now + 600, timing: now }, now, end, soon), null);
  assert.equal(briefGroup(fresh, now, end, soon, true), null);
  assert.equal(briefGroup({ ...fresh, inbox: false }, now, end, soon), null);
  assert.equal(briefGroup({ ...fresh, status: "waiting" }, now, end, soon), null);
  // Yesterday's capture is not "added today".
  assert.equal(briefGroup({ ...fresh, created: end - 86400 }, now, end, soon), null);
  // The group sits right after "due", before "soon" and "untouched".
  assert.deepEqual([BRIEF_DUE, BRIEF_ADDED, BRIEF_SOON, BRIEF_UNTOUCHED].map(briefRank), [0, 1, 2, 3]);
});
