// LLM batch reader and prompts (LB1). Run: node --test tools/batch.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parseBatch, batchPrompt, fixPrompt, batchKey, bareText, BATCH_HEAD } from "../phone/batch.js";

test("a clean block: entries, details, words kept", () => {
  const r = parseBatch(`Sure! Here you go:\n\n${BATCH_HEAD}\n- Call supplier #proj1 +Frank #due:fri\n  > They promised Tuesday.\n  > Ask for tracking.\n- Draft RFI #rfi\nEND\nAnything else?`);
  assert.equal(r.found, true);
  assert.deepEqual(r.items, [
    { line: "Call supplier #proj1 +Frank #due:fri", details: ["They promised Tuesday.", "Ask for tracking."] },
    { line: "Draft RFI #rfi", details: [] },
  ]);
  assert.deepEqual(r.problems, []);
});

test("markdown leftovers: fences, bold head, other list marks, boxes", () => {
  const r = parseBatch("```\n**TINKERBELL BATCH v1**\n* one\n• two\n1. three\n2) four\n- [ ] five\n- [x] six\n**END**\n```");
  assert.deepEqual(r.items.map((i) => i.line), ["one", "two", "three", "four", "five", "six"]);
  assert.deepEqual(r.problems, []);
});

test("problems: stray text, orphan detail, words only; they make no entry", () => {
  const r = parseBatch(`${BATCH_HEAD}\n> orphan\nNote: these are rough\n- #rfi +Frank\n- real one\nEND`);
  assert.deepEqual(r.items.map((i) => i.line), ["real one"]);
  assert.deepEqual(r.problems.map((p) => p.raw), ["> orphan", "Note: these are rough", "- #rfi +Frank"]);
});

test("no head line: the whole paste is read, chatter shows as a problem", () => {
  const r = parseBatch("Here are your tasks\n- a\n- b");
  assert.equal(r.found, false);
  assert.deepEqual(r.items.map((i) => i.line), ["a", "b"]);
  assert.equal(r.problems.length, 1);
});

test("a stray line ends the details of the entry above", () => {
  const r = parseBatch(`${BATCH_HEAD}\n- a\nstray\n> late\nEND`);
  assert.deepEqual(r.items, [{ line: "a", details: [] }]);
  assert.equal(r.problems.length, 2);
});

test("bare text and duplicate key", () => {
  assert.equal(bareText('Call +"Anna Schmidt" about #rfi #due:fri now'), "Call about now");
  assert.equal(bareText("5% more +5"), "5% more +5");
  assert.equal(batchKey({ line: "Call  Frank", details: ["x"] }), batchKey({ line: "call frank", details: ["X"] }));
  assert.notEqual(batchKey({ line: "a", details: [] }), batchKey({ line: "a", details: ["b"] }));
});

test("prompts carry the format and no app data", () => {
  const p = batchPrompt("only my action items");
  assert.ok(p.includes(BATCH_HEAD) && p.includes("#due:WHEN") && p.includes("What I want: only my action items"));
  assert.ok(!batchPrompt("  ").includes("What I want"));
  const f = fixPrompt([{ raw: "- #rfi", reason: "no text" }]);
  assert.ok(f.includes('1. "- #rfi": no text') && f.includes(BATCH_HEAD));
});

// The shared example pastes (LB3): the PC and the phone must read a paste the same way. The phone page runs the
// same file in tools/phone/test.py. `today` is a Friday, so "fri" means the next one.
import { readFileSync } from "node:fs";
import { readBatch, keyHash, wordProblem } from "../phone/batch.js";
const CASES = JSON.parse(readFileSync(new URL("./batch-cases.json", import.meta.url), "utf8"));
const TODAY = "2026-11-27";
for (const c of CASES) {
  test(`shared case: ${c.name}`, () => {
    const r = readBatch(c.text, TODAY);
    assert.equal(r.found, c.found);
    assert.deepEqual(r.items, c.items);
    assert.deepEqual(r.problems, c.problems);
    if (c.keys !== undefined) assert.equal(new Set(r.items.map((i) => keyHash(batchKey(i)))).size, c.keys);
  });
}

test("key hash is stable and tells entries apart", () => {
  assert.equal(keyHash("a"), keyHash("a"));
  assert.notEqual(keyHash("a"), keyHash("b"));
  assert.equal(wordProblem("x #due:mon", TODAY), "");
  assert.equal(wordProblem("x #every:month", TODAY), "");
});
