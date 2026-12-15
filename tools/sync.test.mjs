// PF2 phone sync engine: the shared fixture, then two phone documents talking to each other (the engine is
// symmetric: phone with phone works like phone with PC). Run: node tools/sync.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canon, fnv, stateHash, merge3, fieldsFrom, fieldsOut, makeMessage, receiveMessage, linkTask, openConflicts, engine, HINT_AT } from "../phone/sync.js";
import { makeTask } from "../phone/tasks.js";

const cases = JSON.parse(readFileSync(new URL("./sync-cases.json", import.meta.url)));
let n = 0;
const ok = (c, msg) => { assert.ok(c, msg); n += 1; };
const eq = (a, b, msg) => { assert.deepEqual(a, b, msg); n += 1; };

for (const [text, hash] of cases.fnv) eq(fnv(text), hash, "fnv " + text);
for (const c of cases.canon) {
  eq(canon(fieldsFrom(c.fields)), c.canon, "canon");
  eq(stateHash(fieldsFrom(c.fields), false), c.hash, "hash");
}
for (const c of cases.merge) {
  const m = merge3(c.base && fieldsFrom(c.base), fieldsFrom(c.local), fieldsFrom(c.remote));
  eq(fieldsOut(m.fields), c.merged, c.name);
  eq(m.conflicts, c.conflicts, c.name + " conflicts");
  eq(m.localNewer, c.local_newer, c.name + " local newer");
}

const doc = () => ({ tasks: [] });
const NOW = 1_800_000_000;
function phoneTask(d, id, raw) {
  const t = makeTask({ id, text: raw, created_at: NOW }, "phone");
  d.tasks.push(t);
  return t;
}
const find = (d, uid) => d.tasks.find((t) => t.uid === uid);
function exchange(a, b, t) {
  receiveMessage(b, makeMessage(a, engine(b).device, t), t);
  receiveMessage(a, makeMessage(b, engine(a).device, t), t);
}

// A task made on one device arrives on the other with its tags; receiving twice changes nothing.
{
  const a = doc(), b = doc();
  const t = phoneTask(a, 1, "Call the plumber #home +Sam");
  t.important = true; t.description = "urgent";
  const msg = makeMessage(a, engine(b).device, NOW);
  eq(msg.entries.length, 1, "one entry");
  const r = receiveMessage(b, msg, NOW + 1);
  eq(r.created, 1, "created");
  const got = find(b, t.uid ?? msg.entries[0].uid);
  ok(got && got.text === t.text && got.important && got.description === "urgent", "fields arrive");
  eq(got.tags, ["home"], "tags by name");
  eq(got.persons, ["Sam"], "people by name");
  const snapshot = JSON.stringify(b);
  const r2 = receiveMessage(b, msg, NOW + 1);
  eq([r2.created, r2.updated, r2.deleted, r2.conflicts], [0, 0, 0, 0], "second receive is a no-op");
  eq(JSON.stringify(b).replace(/"lastReceived":\d+/, ""), snapshot.replace(/"lastReceived":\d+/, ""), "document unchanged");
}

// Different fields changed on each side are both kept; one more round brings both to the same state.
{
  const a = doc(), b = doc();
  const t = phoneTask(a, 1, "Plan trip");
  exchange(a, b, NOW);
  const tb = find(b, t.uid);
  t.text = "Plan the trip"; t.modified_at = NOW + 5;
  tb.description = "book hotel"; tb.status = "waiting"; tb.modified_at = NOW + 6;
  const ma = makeMessage(a, engine(b).device, NOW + 10), mb = makeMessage(b, engine(a).device, NOW + 10);
  receiveMessage(b, ma, NOW + 11);
  const r = receiveMessage(a, mb, NOW + 11);
  eq(r.conflicts, 0, "no conflict");
  exchange(a, b, NOW + 20);
  for (const x of [t, tb]) ok(x.text === "Plan the trip" && x.description === "book hotel" && x.status === "waiting", "both kept");
}

// A real conflict keeps our value and is listed once.
{
  const a = doc(), b = doc();
  const t = phoneTask(a, 1, "Report");
  exchange(a, b, NOW);
  const tb = find(b, t.uid);
  t.text = "Report v2"; tb.text = "Report final";
  const mb = makeMessage(b, engine(a).device, NOW + 5);
  const r = receiveMessage(a, mb, NOW + 6);
  eq(r.conflicts, 1, "conflict");
  eq(t.text, "Report v2", "ours stays");
  eq(openConflicts(a, engine(b).device), [{ uid: t.uid, field: "text", remote: "Report final" }], "listed");
  receiveMessage(a, mb, NOW + 7);
  eq(openConflicts(a, engine(b).device).length, 1, "still one");
}

// A delete travels when the other side did not change the task; against a change it is a conflict.
{
  const a = doc(), b = doc();
  const t = phoneTask(a, 1, "Old");
  exchange(a, b, NOW);
  const tb = find(b, t.uid);
  t.deleted_at = NOW + 3; t.archived_at = NOW + 3;
  const r = receiveMessage(b, makeMessage(a, engine(b).device, NOW + 4), NOW + 4);
  eq(r.deleted, 1, "deleted");
  ok(tb.deleted_at != null, "gone on b");

  const c = doc(), d = doc();
  const u = phoneTask(c, 1, "Keep?");
  exchange(c, d, NOW);
  const ud = find(d, u.uid);
  u.deleted_at = NOW + 3; u.archived_at = NOW + 3;
  ud.description = "still needed";
  const r2 = receiveMessage(d, makeMessage(c, engine(d).device, NOW + 4), NOW + 4);
  eq(r2.conflicts, 1, "delete against change");
  ok(ud.deleted_at == null, "kept");
}

// The hint shows from HINT_AT contradictions on.
for (const [count, expect] of [[HINT_AT - 1, false], [HINT_AT, true]]) {
  const a = doc(), b = doc();
  const ts = Array.from({ length: count }, (_, i) => phoneTask(a, i + 1, "Task " + i));
  exchange(a, b, NOW);
  for (const t of ts) { t.description = "newer"; find(b, t.uid).status = "waiting"; }
  const r = receiveMessage(a, makeMessage(b, engine(a).device, NOW + 5), NOW + 6);
  eq([r.behind, r.conflicts, r.hint], [count, 0, expect], "hint " + count);
}

console.log(n + " checks passed");
