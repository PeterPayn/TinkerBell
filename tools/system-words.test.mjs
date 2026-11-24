// System words: Pocket and the PC UI share phone/compose.js; the core has its own copy.
// All of them are checked against tools/system-words.json. Run: node --test tools/system-words.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { systemWord, isTopic } from "../phone/compose.js";

const cases = JSON.parse(readFileSync(new URL("./system-words.json", import.meta.url), "utf8"));

test("system words switch a system tag", () => {
  for (const [word, kind] of cases.system) assert.equal(systemWord(word), kind, word);
});

test("other words stay personal tags", () => {
  for (const word of cases.personal) assert.equal(systemWord(word), null, word);
});

test("a system word is never a topic tag", () => {
  for (const [word] of cases.system) assert.ok(!isTopic(word.replace(/^#/, "")), word);
});
