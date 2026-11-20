// The Received / Incomplete box after a scan. Run: node --experimental-strip-types --test tools/received.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { receivedOf } from "../ui/src/lib/received.ts";

const res = (o = {}) => ({ titles: ["a"], imported: 0, importedDone: 0, already: 0, failed: 0, done: 0, changed: 0, kept: 0, skipped: 0, ...o });

test("a complete import is green and names the counts the phone sent", () => {
  const r = receivedOf(res({ imported: 3 }), 3, 2, "x");
  assert.equal(r.ok, true);
  assert.equal(r.headline, "Received: 3 lines, 2 PC tasks");
  assert.equal(r.problem, "");
});

test("singular and a single kind of count", () => {
  assert.equal(receivedOf(res(), 1, 0, "x").headline, "Received: 1 line");
  assert.equal(receivedOf(res(), 0, 1, "x").headline, "Received: 1 PC task");
});

test("tasks left undecided make it red and tell the phone to answer Not yet", () => {
  const r = receivedOf(res({ imported: 1, skipped: 2 }), 1, 3, "x");
  assert.equal(r.ok, false);
  assert.equal(r.headline, "Incomplete");
  assert.match(r.problem, /2 left undecided/);
  assert.match(r.problem, /Not yet/);
});

test("lines that could not be saved make it red", () => {
  const r = receivedOf(res({ failed: 1 }), 2, 0, "x");
  assert.equal(r.ok, false);
  assert.match(r.problem, /1 could not be saved/);
});

test("old payloads without line or task counts use the fallback text", () => {
  assert.equal(receivedOf(res({ done: 2 }), 0, 0, "2 marked done").headline, "Received: 2 marked done");
});
