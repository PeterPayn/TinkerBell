import test from "node:test";
import assert from "node:assert/strict";
import { encodeBatch, encodeOutbox, encodeSync, encodeMessage, parseFrame, FrameCollector } from "../phone/frames.js";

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
    { id: 12, text: "Buy milk\tand eggs 🎉", due: 1_800_000_000, waiting: true, important: true, snooze: 1_800_100_000, modified: 1_800_200_000, note: "Agenda:\n- budget\n- hiring\tTab \\ slash" },
    { id: 40, text: "Call Müller", due: null, waiting: false, important: false, snooze: null, modified: 1_800_300_000, note: "" },
  ],
};

test("laptop outbox round-trips for the phone, and the laptop refuses it", async () => {
  const { frames } = await encodeOutbox(outbox);
  const phone = new FrameCollector(["L1", "L2", "L3"]);
  let r;
  for (const f of frames) r = await phone.add(f);
  assert.equal(r.status, "done");
  assert.deepEqual(r.outbox.tags, outbox.tags);
  assert.deepEqual(r.outbox.persons, outbox.persons);
  assert.deepEqual(r.outbox.entries, [
    { id: 12, text: "Buy milk and eggs 🎉", due: 1_800_000_000, waiting: true, important: true, snooze: 1_800_100_000, modified: 1_800_200_000, note: "Agenda:\n- budget\n- hiring\tTab \\ slash" },
    { id: 40, text: "Call Müller", due: null, waiting: false, important: false, snooze: null, modified: 1_800_300_000, note: "" },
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
  const phone = new FrameCollector(["L1", "L2", "L3"]);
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

test("two-way sync (v6): lines and changed laptop tasks carry their change time, state and notes", async () => {
  const lines = [
    { id: "aaaa1111", text: "Call Fury #shield", created: 1_800_000_000_000, state: "dropped", at: 1_800_000_500_000, note: "a\tb\nc \\ d" },
    { id: "bbbb2222", text: "Buy shawarma", created: 1_800_000_100_000, state: "done", at: 1_800_000_600_000, note: "" },
  ];
  const tasks = [{ id: 7, base: 1_800_000_000, at: 1_800_000_700_000, state: "waiting", important: true, snooze: 1_800_100_000, note: "line 1\nline 2", text: "Send invoice" }];
  const r = await run((await encodeSync(lines, tasks)).frames);
  assert.equal(r.status, "done");
  assert.deepEqual(r.lines.map(({ done, ...x }) => x), lines.map((l) => ({ ...l })));
  assert.equal(r.lines[1].done, 1_800_000_600_000, "the old done field stays for a done line");
  assert.equal(r.lines[0].done, null);
  assert.deepEqual(r.tasks, tasks);
});

test("v6 is refused by the phone, and a bad state row is dropped", async () => {
  const { frames } = await encodeSync([], [{ id: 7, base: 1, at: 1000, state: "open", important: false, snooze: null, note: "", text: "x" }]);
  const phone = new FrameCollector(["L1", "L2", "L3"]);
  let r;
  for (const f of frames) r = await phone.add(f);
  assert.equal(r.status, "error");
  const bad = await encodeSync([{ id: "cccc3333", text: "x", created: 1000, state: "weird", at: 1000, note: "" }], []);
  const ok = await run(bad.frames);
  assert.equal(ok.lines.length, 0);
});


test("the list stamp and the held entries ride along in v6 and L3", async () => {
  const task = { id: 7, base: 1, at: 1000, state: "open", important: false, snooze: null, note: "", text: "x" };
  const sent = await encodeSync([], [task], undefined, { stamp: "0123456789", held: [{ id: 7, mod: 1234 }, { id: 9, mod: 0 }] });
  const r = await run(sent.frames);
  assert.equal(r.stamp, "0123456789");
  assert.deepEqual(r.held, [[7, 1234], [9, 0]]);
  assert.equal(r.tasks.length, 1);
  // No stamp (an older phone page): nothing is sent and nothing is read.
  const plain = await run((await encodeSync([], [task])).frames);
  assert.equal(plain.stamp, null);
  assert.deepEqual(plain.held, []);
  // A garbage stamp is ignored.
  const bad = await run((await encodeSync([], [task], undefined, { stamp: "zz", held: [] })).frames);
  assert.equal(bad.stamp, null);
  // L3 carries the stamp to the phone; an older phone ignores the row.
  const out = await encodeOutbox({ tags: [{ name: "Work", color: null }], persons: [], entries: [], stamp: "0123456789" });
  const phone = new FrameCollector(["L1", "L2", "L3"]);
  let o;
  for (const f of out.frames) o = await phone.add(f);
  assert.equal(o.outbox.stamp, "0123456789");
  assert.equal(o.outbox.tags.length, 1);
});

test("hidden tags and people reach the phone flagged", async () => {
  const out = await encodeOutbox({
    tags: [{ name: "Work", color: null }, { name: "Secret", color: "#112233", hidden: true }],
    persons: [{ name: "Gina", color: null, hidden: false }, { name: "Frank", color: null, hidden: true }],
    entries: [],
  });
  const phone = new FrameCollector(["L1", "L2", "L3"]);
  let o;
  for (const f of out.frames) o = await phone.add(f);
  assert.deepEqual(o.outbox.tags.map((t) => [t.name, !!t.hidden]), [["Work", false], ["Secret", true]]);
  assert.deepEqual(o.outbox.persons.map((t) => [t.name, !!t.hidden]), [["Gina", false], ["Frank", true]]);
  assert.equal(o.outbox.tags[1].color, "#112233");
});

test("sync carries the newest PC version the phone knows; without it the field is null", async () => {
  const lines = [{ id: "a1b2c3d4", text: "call Frank", created: 1_700_000_000_000, state: "open", at: 1_700_000_000_000, note: "" }];
  const r = await run((await encodeSync(lines, [], undefined, null, { exe: "0.2.15", app: "0.2.16" })).frames);
  assert.equal(r.status, "done");
  assert.equal(r.exe, "0.2.15");
  assert.equal(r.app, "0.2.16");
  assert.equal(r.lines.length, 1);
  const plain = await run((await encodeSync(lines, [])).frames);
  assert.equal(plain.exe, null);
});

test("the database id travels both ways and a bad one is ignored", async () => {
  const id = "3f2b8c1e-9d4a-4e6b-8a7c-1d2e3f4a5b6c";
  const task = { id: 5, base: 100, at: 1_700_000_000_000, state: "open", important: false, snooze: null, note: "", text: "x" };
  const sync = await run((await encodeSync([], [task], undefined, { stamp: "0123456789", dbId: id, held: [] })).frames);
  assert.equal(sync.dbId, id);
  const none = await run((await encodeSync([], [task], undefined, { stamp: "0123456789", held: [] })).frames);
  assert.equal(none.dbId, null);
  const bad = await run((await encodeSync([], [task], undefined, { stamp: "0123456789", dbId: "not-an-id", held: [] })).frames);
  assert.equal(bad.dbId, null);
  const out = await encodeOutbox({ tags: [], persons: [], entries: [], stamp: "0123456789", dbId: id });
  const phone = new FrameCollector(["L1", "L2", "L3"]);
  let o;
  for (const f of out.frames) o = await phone.add(f);
  assert.equal(o.outbox.dbId, id);
});

test("the outbox carries the PC version; an old one without it reads as null", async () => {
  const box = { tags: [], persons: [], entries: [], stamp: "0123456789" };
  const read = async (b) => {
    const phone = new FrameCollector(["L1", "L2", "L3"]);
    let o;
    for (const f of (await encodeOutbox(b)).frames) o = await phone.add(f);
    return o.outbox.pc;
  };
  assert.equal(await read({ ...box, pc: "0.3.6" }), "0.3.6");
  assert.equal(await read({ ...box, pc: "x; drop" }), null);
  assert.equal(await read(box), null);
});

test("a code in an unknown format reports the reason version", async () => {
  const sync = (await encodeSync([], [])).frames;
  const phone = new FrameCollector(["L1", "L2", "L3"]); // does not know v6
  let r;
  for (const f of sync) r = await phone.add(f);
  assert.equal(r.status, "error");
  assert.equal(r.reason, "version");
});

test("L3 carries changed phone lines (F rows); v6 carries phone wins (W rows)", async () => {
  const out = await encodeOutbox({
    tags: [],
    persons: [],
    entries: [],
    lines: [{ phone_id: "ab12cd34", text: "buy oat milk", state: "done", modified: 1700000000, note: "two\nlitres" }],
  });
  const phone = new FrameCollector(["L1", "L2", "L3"]);
  let o;
  for (const f of out.frames) o = await phone.add(f);
  assert.deepEqual(o.outbox.lines, [{ id: "ab12cd34", modified: 1700000000, state: "done", note: "two\nlitres", text: "buy oat milk" }]);
  const sent = await encodeSync([{ id: "ab12cd34", text: "x", created: 1, state: "open", at: 2000, note: "" }], [], undefined, { wins: [{ id: "ab12cd34", seen: 1700000000 }] });
  const laptop = new FrameCollector(["v6"]);
  let r;
  for (const f of sent.frames) r = await laptop.add(f);
  assert.deepEqual(r.wins, [["ab12cd34", 1700000000]]);
});

test("v7: the sync message rides as one JSON row and reads back the same, both ways", async () => {
  const message = { v: 7, device: "ab12", name: "Phone", sent_at: 1800000000, folders: [], tags: [{ uid: "t1", name: "home" }], people: [],
    entries: [{ uid: "e1", deleted: false, at: 1800000000, fields: { text: "Grüße\tä\nz", tags: ["t1"] }, decided: ["text"] }], summary: { e1: "00ff" } };
  const { frames } = await encodeMessage(message, 60);
  assert.ok(frames.length > 1);
  for (const heads of [undefined, ["L1", "L2", "L3", "v7"]]) {
    const c = heads ? new FrameCollector(heads) : new FrameCollector();
    let r;
    for (const f of [...frames].reverse()) r = await c.add(f);
    assert.equal(r.status, "done");
    assert.deepEqual(r.sync, message);
  }
  const old = new FrameCollector(["L1", "L2", "L3"]);
  let last;
  for (const f of frames) last = await old.add(f);
  assert.deepEqual([last.status, last.reason], ["error", "version"]);
});

test("the Y row announces v7 in L3 and v6, and older readers skip it", async () => {
  const me = { id: "0123456789abcdef0123456789abcdef", name: "My PC" };
  const { frames } = await encodeOutbox({ tags: [], persons: [], entries: [{ id: 1, text: "x", due: null, waiting: false, important: false, snooze: null }], me });
  const c = new FrameCollector(["L1", "L2", "L3"]);
  let r;
  for (const f of frames) r = await c.add(f);
  assert.deepEqual(r.outbox.peer, me);
  assert.equal(r.outbox.entries.length, 1);
  const s = await encodeSync([{ id: "a", text: "t", created: 1000, state: "open", at: 1000, note: "" }], [], undefined, null, null, me);
  const lap = new FrameCollector();
  let q;
  for (const f of s.frames) q = await lap.add(f);
  assert.deepEqual(q.peer, me);
  assert.equal(q.lines.length, 1);
  const none = await encodeSync([], [], undefined, null, null, null);
  const again = new FrameCollector();
  let z;
  for (const f of none.frames) z = await again.add(f);
  assert.equal(z.peer, null);
});
