import test from "node:test";
import assert from "node:assert/strict";
import { encodeBatch, encodeOutbox, parseFrame, FrameCollector } from "../phone/frames.js";

const mk = (n, len = 40) =>
  Array.from({ length: n }, (_, i) => ({
    id: Math.random().toString(36).slice(2, 10).padEnd(8, "0"),
    text: `#proj${i % 3} call back about order ${i} +Frank ${"x".repeat(len - 30)}`,
    created: 1_700_000_000_000 + i * 61_000,
  }));

const sec = (l) => l.map((x) => ({ ...x, created: Math.floor(x.created / 1000) * 1000 }));

async function run(frames) {
  const c = new FrameCollector();
  let last;
  for (const f of frames) last = await c.add(f);
  return last;
}

test("one line is one frame and round-trips", async () => {
  const lines = mk(1);
  const { frames } = await encodeBatch(lines);
  assert.equal(frames.length, 1);
  const r = await run(frames);
  assert.equal(r.status, "done");
  assert.deepEqual(r.lines, sec(lines));
});

test("30 short lines: frame count and round-trip", async () => {
  const lines = mk(30);
  const { frames } = await encodeBatch(lines);
  console.log("30 lines ->", frames.length, "frames, chars:", frames.map((f) => f.length).join(","));
  assert.ok(frames.length <= 4);
  const r = await run(frames);
  assert.deepEqual(r.lines, sec(lines));
});

test("any order, repeated frames, cycling", async () => {
  const lines = mk(30);
  const { frames } = await encodeBatch(lines);
  const c = new FrameCollector();
  const order = [...frames, ...frames].reverse();
  let last;
  for (const f of order) {
    last = await c.add(f);
    if (last.status === "done") break;
  }
  assert.equal(last.status, "done");
  assert.deepEqual(last.lines, sec(lines));
});

test("unicode, emoji, tabs and newlines in text", async () => {
  const lines = [{ id: "abc12345", text: "Müller\tbestellen 🎉\nzweite Zeile", created: 1_700_000_000_000 }];
  const r = await run((await encodeBatch(lines)).frames);
  assert.equal(r.lines[0].text, "Müller bestellen 🎉 zweite Zeile");
});

test("a new batch mid-scan restarts the collection", async () => {
  const a = await encodeBatch(mk(30));
  const b = await encodeBatch(mk(2));
  const c = new FrameCollector();
  await c.add(a.frames[0]);
  const r = await c.add(b.frames[0]);
  assert.equal(r.status, b.frames.length === 1 ? "done" : "progress");
});

test("corrupt data is rejected, junk is ignored", async () => {
  const { frames } = await encodeBatch(mk(3));
  // A character in the middle: the last one can hold unused bits, so changing it may not change the bytes.
  const at = frames[0].lastIndexOf(":") + 11;
  const bad = frames[0].slice(0, at) + (frames[0][at] === "A" ? "B" : "A") + frames[0].slice(at + 1);
  assert.equal((await run([bad])).status, "error");
  assert.equal((await new FrameCollector().add("https://example.com")).status, "ignored");
  assert.equal(parseFrame("TB1:abcdefgh:3/2:xx"), null);
});

const outbox = {
  tags: [{ name: "Work", color: "#4c8bf5" }, { name: "Home", color: null }],
  persons: [{ name: "Frank", color: "#e07a5f" }],
  entries: [
    { id: 12, text: "Buy milk\tand eggs 🎉", due: 1_800_000_000, waiting: true, important: true, snooze: 1_800_100_000 },
    { id: 40, text: "Call Müller", due: null, waiting: false, important: false, snooze: null },
  ],
};

test("laptop outbox round-trips for the phone, and the laptop refuses it", async () => {
  const { frames } = await encodeOutbox(outbox);
  const phone = new FrameCollector(["L1", "L2"]);
  let r;
  for (const f of frames) r = await phone.add(f);
  assert.equal(r.status, "done");
  assert.deepEqual(r.outbox.tags, outbox.tags);
  assert.deepEqual(r.outbox.persons, outbox.persons);
  assert.deepEqual(r.outbox.entries, [
    { id: 12, text: "Buy milk and eggs 🎉", due: 1_800_000_000, waiting: true, important: true, snooze: 1_800_100_000 },
    { id: 40, text: "Call Müller", due: null, waiting: false, important: false, snooze: null },
  ]);
  const laptop = new FrameCollector();
  let bad;
  for (const f of frames) bad = await laptop.add(f);
  assert.equal(bad.status, "error");
});

test("done marks ride in v3 and a plain batch stays v1", async () => {
  const lines = mk(2);
  const withDone = await run((await encodeBatch(lines, undefined, [12, 40])).frames);
  assert.deepEqual(withDone.lines, sec(lines));
  assert.deepEqual(withDone.done, [12, 40]);
  const onlyDone = await run((await encodeBatch([], undefined, [7])).frames);
  assert.deepEqual(onlyDone.lines, []);
  assert.deepEqual(onlyDone.done, [7]);
  const plain = await run((await encodeBatch(lines)).frames);
  assert.deepEqual(plain.done, []);
});

test("a ticked phone line rides in v4 with its done time, next to done marks", async () => {
  const lines = mk(3);
  lines[1].done = lines[1].created + 90_000;
  const r = await run((await encodeBatch(lines, undefined, [5])).frames);
  assert.equal(r.lines.length, 3);
  assert.deepEqual(r.lines.map((l) => l.id), lines.map((l) => l.id));
  assert.deepEqual(r.lines.map((l) => l.text), lines.map((l) => l.text));
  assert.deepEqual(r.lines.map((l) => l.done), [null, Math.floor(lines[1].done / 1000) * 1000, null]);
  assert.deepEqual(r.done, [5]);
});

test("the phone does not take a phone batch", async () => {
  const phone = new FrameCollector(["L1", "L2"]);
  let r;
  for (const f of (await encodeBatch(mk(1))).frames) r = await phone.add(f);
  assert.equal(r.status, "error");
});

test("phone changes to laptop entries ride in v5, with ticks and lines", async () => {
  const lines = mk(1);
  const changes = [
    { id: 12, field: "status", value: "waiting" },
    { id: 12, field: "important", value: "1" },
    { id: 40, field: "snooze", value: "1800100000" },
    { id: 41, field: "snooze", value: "" },
    { id: 43, field: "status", value: "dropped" },
    { id: 44, field: "text", value: "Call Müller about the 🎉 order" },
    { id: 45, field: "text", value: "   " },
    { id: 42, field: "status", value: "bogus" },
  ];
  const r = await run((await encodeBatch(lines, undefined, [7], changes)).frames);
  assert.equal(r.status, "done");
  assert.equal(r.lines.length, 1);
  assert.equal(r.lines[0].done, null);
  assert.deepEqual(r.done, [7]);
  assert.deepEqual(r.changes, changes.slice(0, 6));
});

test("without changes a batch stays on the old heads and reports none", async () => {
  const r = await run((await encodeBatch(mk(2))).frames);
  assert.deepEqual(r.changes, []);
});
