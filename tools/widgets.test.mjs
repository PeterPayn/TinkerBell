import { test } from "node:test";
import assert from "node:assert/strict";
import { widgetSnapshot, snapshotBody, taskOfLink, parseQueue, queueToApply, WIDGET_MAX } from "../phone/widgets.js";

const it = (id, o = {}) => ({ kind: "own", id, text: "Task " + id, done: false, dropped: false, today: false, brief: null, private: false, ...o });

test("snapshot counts today and brief from open tasks only", () => {
  const s = widgetSnapshot([it("a", { today: true, brief: 0 }), it("b", { brief: 1 }), it("c", { today: true, done: true, brief: 0 }), it("d", { today: true, dropped: true })], 5000);
  assert.equal(s.todayCount, 1);
  assert.equal(s.briefCount, 2);
  assert.deepEqual(s.today, [{ key: "own:a", text: "Task a" }]);
  assert.equal(s.at, 5);
});

test("private tasks show as Private item and the list is capped", () => {
  const many = Array.from({ length: WIDGET_MAX + 5 }, (_, i) => it("t" + i, { today: true }));
  many[0].private = true;
  const s = widgetSnapshot(many);
  assert.equal(s.today.length, WIDGET_MAX);
  assert.equal(s.todayCount, WIDGET_MAX + 5);
  assert.equal(s.today[0].text, "Private item");
});

test("snapshotBody ignores the time", () => {
  const a = widgetSnapshot([it("a", { today: true })], 1000), b = widgetSnapshot([it("a", { today: true })], 9000);
  assert.equal(snapshotBody(a), snapshotBody(b));
});

test("task links", () => {
  assert.equal(taskOfLink("tinkerbell-pocket://task/own:abc1"), "own:abc1");
  assert.equal(taskOfLink("tinkerbell-pocket://task/laptop:42/"), "laptop:42");
  assert.equal(taskOfLink("tinkerbell-pocket://task/x:1"), null);
  assert.equal(taskOfLink("tinkerbell-pocket://today"), null);
  assert.equal(taskOfLink(null), null);
});

test("queue parsing drops bad and duplicate entries", () => {
  const q = parseQueue(JSON.stringify([{ key: "own:a", op: "done", at: 3 }, { key: "own:a", op: "done" }, { key: "bad", op: "done" }, { key: "own:b", op: "delete" }, null, { key: "laptop:7", op: "done" }]));
  assert.deepEqual(q, [{ key: "own:a", op: "done", at: 3 }, { key: "laptop:7", op: "done", at: 0 }]);
  assert.deepEqual(parseQueue("nonsense"), []);
  assert.deepEqual(parseQueue('{"a":1}'), []);
  assert.deepEqual(parseQueue(undefined), []);
});

test("only open tasks are ticked", () => {
  const q = parseQueue('[{"key":"own:a","op":"done"},{"key":"own:b","op":"done"}]');
  assert.deepEqual(queueToApply(q, (k) => k === "own:a"), ["own:a"]);
});
