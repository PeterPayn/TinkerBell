// SY2 sync file, phone side: the shared fixture (same bytes as the Rust side), then two phones and the file.
// Run: node tools/syncfile.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { deriveKey, openSection, sealSection, parseFile, runFile, fileSummary } from "../phone/syncfile.js";
import { engine } from "../phone/sync.js";
import { makeTask } from "../phone/tasks.js";

const cases = JSON.parse(readFileSync(new URL("./sync-cases.json", import.meta.url))).file;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n += 1; };
const eq = (a, b, m) => { assert.deepEqual(a, b, m); n += 1; };
const NOW = 1_800_000_000;

// Shared fixture: the Rust side derives the same key and opens the same section.
{
  const key = await deriveKey(cases.code, true);
  eq(Buffer.from(await crypto.subtle.exportKey("raw", key)).toString("hex"), cases.key, "same key as Rust");
  const body = await openSection(key, cases.device, cases.section);
  eq(body.name, cases.name, "opens the fixture section");
  eq(await openSection(key, "someone-else", cases.section), null, "device id is bound");
  eq(await openSection(key, cases.device, { ...cases.section, counter: 4 }), null, "counter is bound");
  eq(await openSection(await deriveKey("other"), cases.device, cases.section), null, "other code");
  const again = await sealSection(key, "d", 1, { name: "x", to: {} });
  eq((await openSection(key, "d", again)).name, "x", "seal then open");
}

// Parsing says why.
eq(parseFile("").sections, {}, "empty is a new file");
assert.throws(() => parseFile("hello"), /not a TinkerBell sync file/); n += 1;
assert.throws(() => parseFile('{"tinkerbell_sync":99,"sections":{}}'), /newer/); n += 1;

const doc = () => ({ tasks: [] });
const phoneTask = (d, id, raw) => { const t = makeTask({ id, text: raw, created_at: NOW }, "phone"); d.tasks.push(t); return t; };

// Two phones through one file: a task made on A reaches B, B's edit comes back, a second read changes nothing.
{
  const a = doc(), b = doc();
  const t = phoneTask(a, "t1", "Water the plants");
  let file = "";
  let r = await runFile(a, file, "code", NOW); file = r.text;
  eq(r.report.read, 0, "A finds nobody");
  r = await runFile(b, file, "code", NOW); file = r.text;
  eq(r.report.read, 1, "B sees A");
  r = await runFile(a, file, "code", NOW + 1); file = r.text;
  r = await runFile(b, file, "code", NOW + 2); file = r.text;
  eq(r.report.created, 1, "the task arrives");
  eq(b.tasks.some((x) => x.text === "Water the plants"), true, "task on B");
  r = await runFile(b, file, "code", NOW + 3);
  eq([r.report.read, r.report.created, r.report.updated], [0, 0, 0], "second read is idle");
  eq(Object.keys(parseFile(file).sections).length, 2, "one section each");
  ok(/Synced/.test(fileSummary(r.report)), "summary");
}

// Another code reads nothing and keeps the other section; a lost write is written again.
{
  const a = doc(), b = doc();
  let r = await runFile(a, "", "code", NOW);
  let file = r.text;
  r = await runFile(b, file, "wrong", NOW);
  eq([r.report.read, r.report.unreadable], [0, 1], "wrong code");
  ok(/different sync code/.test(fileSummary(r.report)), "wrong code words");
  file = r.text;
  const me = engine(a).device;
  const f = parseFile(file); delete f.sections[me];
  r = await runFile(a, JSON.stringify(f), "code", NOW + 5);
  eq(r.report.rewritten, true, "lost write noticed");
  ok(parseFile(r.text).sections[me].counter > 1, "counter went up");
  eq((await runFile(a, r.text, "code", NOW + 6)).report.rewritten, false, "not again");
}

// A conflict copy is merged by the newer counter.
{
  const a = doc(), b = doc();
  const base = (await runFile(a, "", "code", NOW)).text;
  const copy = (await runFile(b, "", "code", NOW)).text;
  const r = await runFile(a, base, "code", NOW, [copy]);
  eq([r.report.copies, r.report.read], [1, 1], "copy merged");
}
console.log(`syncfile: ${n} checks passed`);
