import test from "node:test";
import assert from "node:assert/strict";
import { encodeBatch, parseFrame, FrameCollector } from "../phone/frames.js";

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
  const bad = frames[0].replace(/.$/, (ch) => (ch === "A" ? "B" : "A"));
  assert.equal((await run([bad])).status, "error");
  assert.equal((await new FrameCollector().add("https://example.com")).status, "ignored");
  assert.equal(parseFrame("TB1:abcdefgh:3/2:xx"), null);
});
