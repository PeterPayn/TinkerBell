// Tag and person picking helpers (ui/src/lib/entryline.ts, RV3).
// Run: node --experimental-strip-types --test tools/entryline.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { dropToken, reservedNote, systemChip, systemChoices } from "../ui/src/lib/entryline.ts";

test("system words name their chip, any case, with or without #", () => {
  assert.equal(systemChip("Important"), "Important");
  assert.equal(systemChip("#inbox"), "Review");
  assert.equal(systemChip("due:fri"), "Due");
  assert.equal(systemChip("every:mon"), "Repeat");
  assert.equal(systemChip("project"), null);
});

test("a system word as a tag name gets the core's line", () => {
  assert.equal(reservedNote("#important"), "important is a system tag. Use the Important chip.");
  assert.equal(reservedNote("Review"), "Review is a system tag. Use the Review chip.");
  assert.equal(reservedNote("importantish"), null);
  assert.equal(reservedNote(""), null);
});

test("typed text offers the system words it starts or is", () => {
  assert.deepEqual(systemChoices("imp"), ["important"]);
  assert.deepEqual(systemChoices("#pr"), ["private"]);
  assert.deepEqual(systemChoices("in"), ["review"]); // inbox is the old name of review
  assert.deepEqual(systemChoices("due:fri"), ["due:fri"]);
  assert.deepEqual(systemChoices("i"), []); // one letter offers nothing
  assert.deepEqual(systemChoices("project"), []);
});

test("dropToken takes one tag or person word out of the line", () => {
  assert.equal(dropToken("call #Work about it", "#", "work"), "call about it");
  assert.equal(dropToken("call #work, then", "#", "work"), "call , then");
  assert.equal(dropToken("ask +Anna today", "+", "anna"), "ask today");
  assert.equal(dropToken('ask +"Anna Meier" now', "+", "Anna Meier"), "ask now");
  assert.equal(dropToken("#workshop stays", "#", "work"), "#workshop stays");
  assert.equal(dropToken("a #due:fri b", "#", "due:fri"), "a b");
});
