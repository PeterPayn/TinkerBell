// Pocket Spark entry sheet: slots, remembered tags, tokens. Run: node --test tools/compose.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { namesIn, pickSlots, swapIn, withTokens, dueWord, usable, isTopic } from "../phone/compose.js";

test("names in a line: as typed, once each, smart and due words left out", () => {
  assert.deepEqual(namesIn("milk #Shopping #shopping #due:fri #important #private +Ivan", "#"), ["Shopping"]);
  assert.deepEqual(namesIn("call +Ivan +ivan +Eva", "+"), ["Ivan", "Eva"]);
  assert.deepEqual(namesIn("no marks here", "#"), []);
});

test("usable names are one word without # or +", () => {
  assert.ok(usable("shopping"));
  assert.ok(!usable("two words"));
  assert.ok(!usable("a#b"));
  assert.ok(!isTopic("due:fri"));
  assert.ok(!isTopic("Important"));
});

test("slots: selected first, then used lately, then the pool order; hidden counts the overflow", () => {
  const pool = ["Work", "Personal", "Shopping", "Home", "Car", "Garden", "Books"];
  const a = pickSlots({ pool, selected: ["shopping"], recent: ["car", "home"], n: 5 });
  assert.deepEqual(a.slots, ["Shopping", "Car", "Home", "Work", "Personal"]);
  assert.equal(a.hidden, 0);
  const b = pickSlots({ pool, selected: ["a", "b", "c", "d", "e", "f"], recent: [], n: 5 });
  assert.equal(b.slots.length, 5);
  assert.equal(b.hidden, 1);
  const c = pickSlots({ pool: ["One"], selected: [], recent: [], n: 5 });
  assert.deepEqual(c.slots, ["One"]);
});

test("a name from the All list takes the last unselected slot, others stay", () => {
  const slots = ["Shopping", "Car", "Home", "Work", "Personal"];
  const next = swapIn(slots, "Books", ["Shopping", "Personal"], 5);
  assert.deepEqual(next, ["Shopping", "Car", "Home", "Books", "Personal"]);
  assert.deepEqual(swapIn(slots, "home", [], 5), slots, "already visible: nothing moves");
  assert.deepEqual(swapIn(slots, "Books", slots, 5), slots, "all selected: nothing moves");
  assert.deepEqual(swapIn(["A"], "B", [], 5), ["A", "B"]);
});

test("the saved line carries the sheet's tags, people and due word, without doubles", () => {
  assert.equal(withTokens("milk", { tags: ["Shopping", "Personal"] }), "milk #Shopping #Personal");
  assert.equal(withTokens("milk #shopping", { tags: ["Shopping"] }), "milk #shopping", "typed tag counts once");
  assert.equal(withTokens("call", { persons: ["Ivan"], due: "tomorrow" }), "call +Ivan #due:tomorrow");
  assert.equal(withTokens("call #due:fri", { due: "today" }), "call #due:fri", "a typed due word wins");
  assert.equal(withTokens("x", { tags: ["bad name", "due:fri"] }), "x", "unusable names are skipped");
  assert.equal(withTokens("  x  ", {}), "x");
});

test("due words: only real choices", () => {
  assert.equal(dueWord("today"), "today");
  assert.equal(dueWord("mon"), "mon");
  assert.equal(dueWord("2026-11-24"), "2026-11-24");
  assert.equal(dueWord("2026-02-30"), "");
  assert.equal(dueWord("soon"), "");
  assert.equal(dueWord(""), "");
});
