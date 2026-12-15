// PF8: the reminder plan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { planReminders, reminderId, tapTarget, clockKnown, MAX_REMINDERS } from "../phone/reminders.js";

const at = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime() / 1000;
// Monday 2030-01-07, 08:00 local.
const NOW = at(2030, 1, 7, 8);
const task = (o) => ({ id: "1", origin: "phone", raw_text: "Call the plumber", status: "open", archived_at: null, deleted_at: null, ...o });

test("a snooze time and a due time ring, and say why", () => {
  const p = planReminders([task({ snooze_until: at(2030, 1, 7, 10) }), task({ id: "2", follow_up_at: at(2030, 1, 8, 15) })], {}, NOW);
  assert.deepEqual(p.map((r) => [r.at, r.body, r.key]), [[at(2030, 1, 7, 10), "Back on your list", "own:1"], [at(2030, 1, 8, 15), "Due now", "own:2"]]);
});

test("a date-only due date rings at the due-today time; workdays only skips a weekend", () => {
  const sat = task({ due_date: "2030-01-12" }), tue = task({ id: "2", due_date: "2030-01-08" });
  assert.deepEqual(planReminders([sat, tue], {}, NOW).map((r) => r.at), [at(2030, 1, 8, 9), at(2030, 1, 12, 9)]);
  assert.deepEqual(planReminders([sat, tue], { workdaysOnly: true, dueAt: "08:30" }, NOW).map((r) => r.at), [at(2030, 1, 8, 8, 30)]);
});

test("a time you set yourself rings even on a weekend with workdays only", () => {
  const p = planReminders([task({ follow_up_at: at(2030, 1, 12, 11) })], { workdaysOnly: true }, NOW);
  assert.equal(p.length, 1);
});

test("done, deleted, archived, never-snoozed and past times make nothing", () => {
  const t = (o) => task({ follow_up_at: at(2030, 1, 8, 9), ...o });
  assert.equal(planReminders([t({ status: "done" }), t({ deleted_at: 5 }), t({ archived_at: 5 }), t({ follow_up_at: at(2030, 1, 6, 9) })], {}, NOW).length, 0);
  assert.equal(planReminders([task({ snooze_until: at(2030, 1, 9, 9), snooze_never: true })], {}, NOW).length, 0);
});

test("private tasks never show their text", () => {
  const p = planReminders([task({ private: true, follow_up_at: at(2030, 1, 8, 9) })], {}, NOW);
  assert.equal(p[0].title, "Private item");
});

test("reminders off leaves only the brief; the brief is off by default", () => {
  const ts = [task({ follow_up_at: at(2030, 1, 8, 9) })];
  assert.equal(planReminders(ts, { reminders: false }, NOW).length, 0);
  const b = planReminders(ts, { reminders: false, briefAt: "07:30" }, NOW, 4);
  assert.ok(b.every((r) => r.key === "brief") && b.length > 20);
  assert.equal(b[0].at, at(2030, 1, 8, 7, 30), "7:30 today is already past");
});

test("the brief says the count for today only, and skips weekends with workdays only", () => {
  const b = planReminders([], { briefAt: "09:00", workdaysOnly: true }, NOW, 4);
  assert.equal(b[0].body, "Brief: 4 today");
  assert.equal(b[1].body, "Brief: your tasks for today");
  assert.ok(b.every((r) => { const d = new Date(r.at * 1000).getDay(); return d >= 1 && d <= 5; }));
});

test("the plan is capped and sorted; ids are stable", () => {
  const many = Array.from({ length: 100 }, (_, i) => task({ id: String(i), follow_up_at: at(2030, 1, 8, 9) + i * 60 }));
  const p = planReminders(many, {}, NOW);
  assert.equal(p.length, MAX_REMINDERS);
  assert.deepEqual(p.map((r) => r.at), [...p.map((r) => r.at)].sort((a, b) => a - b));
  assert.equal(reminderId("x"), reminderId("x"));
  assert.ok(reminderId("x") > 0 && reminderId("x") < 2 ** 31);
});

test("tap targets and clock texts", () => {
  assert.deepEqual(tapTarget({ key: "own:7" }), { kind: "own", id: "7" });
  assert.deepEqual(tapTarget({ key: "brief" }), { brief: true });
  assert.equal(tapTarget({}), null);
  assert.ok(clockKnown("") && clockKnown("07:05") && !clockKnown("25:00") && !clockKnown("7"));
});
