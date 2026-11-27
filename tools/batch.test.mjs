// LLM batch reader and prompts (LB1). Run: node --test tools/batch.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { parseBatch, batchPrompt, fixPrompt, batchKey, bareText, alignTags, tagKey, BATCH_HEAD } from "../phone/batch.js";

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

// ---- Shared fixture (LB3): TinkerBell and Pocket must read the same paste the same way.
import { readFileSync } from "node:fs";
import { tokenNames } from "../ui/src/lib/tokens.ts";
import { plusNames } from "../ui/src/lib/persons.ts";
import { systemWord, namesIn, withTokens } from "../phone/compose.js";
import { batchLines, readBatch } from "../phone/batch.js";

const fixture = JSON.parse(readFileSync(new URL("./batch-cases.json", import.meta.url), "utf8"));
const dueWordOf = (names, kind) => names.find((n) => n.toLowerCase().startsWith(kind + ":"))?.slice(kind.length + 1) ?? null;

/** The words of an entry line as the PC reads them (Spark rules). */
function pcWords(line) {
  const names = tokenNames(line, true);
  return {
    tags: names.filter((n) => !systemWord(n)),
    people: plusNames(line, true).map((p) => (p.includes(" ") ? `"${p}"` : p)),
    system: names.map(systemWord).filter((w) => w && w !== "due" && w !== "every"),
    due: dueWordOf(names, "due"),
    every: dueWordOf(names, "every"),
  };
}
/** The same words as the phone reads them in the line it keeps. */
function phoneWords(line) {
  const names = namesIn(line, "#");
  const all = [...String(line).matchAll(/(?:^|\s)#([^\s#+]+)/g)].map((m) => m[1]);
  return {
    tags: names,
    people: namesIn(line, "+"),
    system: all.map(systemWord).filter((w) => w && w !== "due" && w !== "every"),
    due: dueWordOf(all, "due"),
    every: dueWordOf(all, "every"),
  };
}

for (const c of fixture.cases) {
  test(`fixture: ${c.name}`, () => {
    const r = readBatch(c.paste, "2026-11-27"); // the reader both apps use: an unreadable #due:/#every: word is left out and noted
    assert.deepEqual(r.items.map((i) => ({ line: i.line, details: i.details })), c.entries.map((e) => ({ line: e.line, details: e.details })));
    assert.deepEqual(r.problems.map((p) => p.raw), c.problems);
    if (c.reasons) assert.deepEqual(r.problems.map((p) => p.reason), c.reasons);
    for (const [i, e] of c.entries.entries()) {
      const want = { tags: e.tags, people: e.people, system: e.system, due: e.due, every: e.every };
      assert.deepEqual(pcWords(r.items[i].line), want, `PC words of "${e.line}"`);
      // The phone keeps people with their quotes out of namesIn ("+Anna" style words only), so compare plain names.
      const plain = (w) => ({ ...w, people: w.people.map((p) => p.replace(/^"|"$/g, "").split(" ")[0]) });
      assert.deepEqual(plain(phoneWords(r.items[i].line)), plain(want), `phone words of "${e.line}"`);
    }
    // A first paste adds each different entry once; the same paste again adds nothing.
    const first = batchLines(r.items, {}, new Set());
    assert.equal(first.lines.length, c.newEntries ?? c.entries.length);
    const again = batchLines(r.items, {}, new Set(first.lines.map((l) => l.key)));
    assert.equal(again.lines.length, 0);
  });
}

for (const c of fixture.chipCases) {
  test(`fixture chips: ${c.name}`, () => {
    const items = c.lines.map((line) => ({ line, details: [] }));
    const { lines } = batchLines(items, { ...c.chips, today: c.today });
    assert.deepEqual(lines.map((l) => l.text), c.texts);
  });
}

test("details become the line's description, a known key makes no line", () => {
  const items = [{ line: "a", details: ["x", "y"] }, { line: "b", details: [] }];
  const { lines, skipped } = batchLines(items, {}, new Set([batchKey(items[1])]));
  assert.deepEqual(lines.map((l) => [l.text, l.description]), [["a", "x\ny"]]);
  assert.equal(skipped, 1);
});

test("tag spellings land on the tag that exists (LB4)", () => {
  const names = ["RFI", "Project-X", "Spec Review"];
  assert.equal(tagKey("project_x"), tagKey("PROJECT-X"));
  assert.equal(alignTags("Draft #rfi #Rfi", names), "Draft #RFI #RFI");
  assert.equal(alignTags("Plan #project_x #Project-X", names), "Plan #Project-X #Project-X");
  // system words, #due:/#every: words and tags with spaces stay as typed
  assert.equal(alignTags("a #Important #due:fri #every:weekly #specreview", names), "a #Important #due:fri #every:weekly #specreview");
  assert.deepEqual(names, ["RFI", "Project-X", "Spec Review", "specreview"]);
});

test("a new tag typed two ways in one paste is one tag (LB4)", () => {
  const names = [];
  assert.equal(alignTags("one #Late-Parts", names), "one #Late-Parts");
  assert.equal(alignTags("two #late_parts", names), "two #Late-Parts");
});

test("two existing tags that match the same word: the exact spelling wins, otherwise left as typed", () => {
  assert.equal(alignTags("x #rfi", ["RFI", "rfi"]), "x #rfi");
  assert.equal(alignTags("x #Rfi", ["RFI", "rfi"]), "x #Rfi");
});

test("Pocket lines take the existing tag spelling and the pasted names (LB4)", () => {
  const items = [{ line: "a #rfi", details: [] }, { line: "b #Late-Parts", details: [] }, { line: "c #late_parts", details: [] }];
  const r = batchLines(items, {}, new Set(), ["RFI"]);
  assert.deepEqual(r.lines.map((l) => l.text), ["a #RFI", "b #Late-Parts", "c #Late-Parts"]);
});

test("curly quotes read as plain quotes: +\u201CAnna Schmidt\u201D is one person (LB4)", () => {
  const r = parseBatch(`${BATCH_HEAD}\n- Call +\u201CAnna Schmidt\u201D\nEND`);
  assert.equal(r.items[0].line, 'Call +"Anna Schmidt"');
});
