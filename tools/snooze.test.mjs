// Snooze choices land on working days (Mon-Fri). Run: node --test tools/snooze.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { snoozeUntil, workingDaysAhead, dueLabel, SNOOZE_CHOICES, closestChoice } from "../phone/snooze.js";

const at = (y, m, d, h = 12) => Math.floor(new Date(y, m - 1, d, h).getTime() / 1000);
const parts = (secs) => {
  const d = new Date(secs * 1000);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours()];
};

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
