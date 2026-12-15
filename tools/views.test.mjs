// PF6: sort choices and the End of day plan.
import { test } from "node:test";
import assert from "node:assert/strict";
import { SORTS, sortItems, endOfDayPlan, markCelebrated, dayName } from "../phone/views.js";

const it = (text, o = {}) => ({ text, important: false, when: null, created: 0, ...o });
const names = (a) => a.map((x) => x.text);

test("default keeps the order; an unknown mode too", () => {
  const a = [it("b"), it("a")];
  assert.deepEqual(names(sortItems(a, "default")), ["b", "a"]);
  assert.deepEqual(names(sortItems(a, "nonsense")), ["b", "a"]);
  assert.equal(SORTS[0][0], "default");
});

test("due date: earliest first, no date last, ties keep their order", () => {
  const a = [it("none"), it("late", { when: 300 }), it("soon", { when: 100 }), it("also soon", { when: 100 })];
  assert.deepEqual(names(sortItems(a, "due")), ["soon", "also soon", "late", "none"]);
});

test("important first keeps the order inside each group", () => {
  const a = [it("x"), it("y", { important: true }), it("z"), it("w", { important: true })];
  assert.deepEqual(names(sortItems(a, "important")), ["y", "w", "x", "z"]);
});

test("name is case-insensitive; newest puts the last made first", () => {
  assert.deepEqual(names(sortItems([it("beta"), it("Alpha"), it("gamma")], "name")), ["Alpha", "beta", "gamma"]);
  assert.deepEqual(names(sortItems([it("old", { created: 1 }), it("new", { created: 9 })], "newest")), ["new", "old"]);
});

const task = (id, closed, o = {}) => ({ id, origin: "phone", text: "T" + id, status: "done", closed_at: closed, deleted_at: null, archived_at: null, private: false, ...o });
const day = (y, m, d, h = 12) => Math.floor(new Date(y, m - 1, d, h).getTime() / 1000);

test("End of day: done and not celebrated, grouped by day, newest first", () => {
  const tasks = [task(1, day(2026, 12, 14)), task(2, day(2026, 12, 15, 9)), task(3, day(2026, 12, 15, 17)), task(4, day(2026, 12, 15), { status: "open" })];
  const plan = endOfDayPlan(tasks);
  assert.deepEqual(plan.map((d) => [d.day, d.items.map((i) => i.label)]), [["2026-12-15", ["T3", "T2"]], ["2026-12-14", ["T1"]]]);
});

test("End of day: private text is hidden, deleted and archived are skipped", () => {
  const tasks = [task(1, day(2026, 12, 15), { private: true }), task(2, day(2026, 12, 15), { deleted_at: 5 }), task(3, day(2026, 12, 15), { archived_at: 5 })];
  assert.deepEqual(endOfDayPlan(tasks)[0].items.map((i) => i.label), ["Private item"]);
});

test("End of day celebrates once; closing again after reopening celebrates again; nothing finished gives an empty plan", () => {
  const tasks = [task(1, day(2026, 12, 15))];
  const plan = endOfDayPlan(tasks);
  assert.equal(markCelebrated(tasks, plan, day(2026, 12, 15, 20)), 1);
  assert.deepEqual(endOfDayPlan(tasks), []);
  tasks[0].closed_at = day(2026, 12, 16); // reopened and closed again later
  assert.equal(endOfDayPlan(tasks).length, 1);
  assert.deepEqual(endOfDayPlan([]), []);
});

test("day names", () => {
  assert.equal(dayName("2026-12-15", "2026-12-15"), "Today");
  assert.equal(dayName("2026-12-14", "2026-12-15"), "Yesterday");
  assert.equal(dayName("2026-12-01", "2026-12-15"), "2026-12-01");
});

import { shortcutOf } from "../phone/views.js";
test("shortcut links", () => {
  assert.equal(shortcutOf("tinkerbell-pocket://new"), "new");
  assert.equal(shortcutOf("tinkerbell-pocket://Brief/"), "brief");
  assert.equal(shortcutOf("tinkerbell-pocket://today"), "today");
  assert.equal(shortcutOf("tinkerbell-pocket://other"), null);
  assert.equal(shortcutOf("https://example.com/new"), null);
  assert.equal(shortcutOf(undefined), null);
});
