// PF2 phone sync engine: the shared fixture, then two phone documents talking to each other (the engine is
// symmetric: phone with phone works like phone with PC). Run: node tools/sync.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canon, fnv, stateHash, merge3, fieldsFrom, fieldsOut, makeMessage, receiveMessage, linkTask, openConflicts, engine, HINT_AT, resolveConflict, setKeepMine, hintText, statusLine, ruleText, appDoc } from "../phone/sync.js";
import { migrateDocument, makeTask } from "../phone/tasks.js";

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


// PF3: keep mine makes the partner take the value (no second question); take theirs changes this side only.
{
  const a = doc(), b = doc();
  const t = phoneTask(a, 1, "Report");
  exchange(a, b, NOW);
  const tb = find(b, t.uid);
  t.text = "Report v2"; tb.text = "Report final";
  receiveMessage(a, makeMessage(b, engine(a).device, NOW + 5), NOW + 6);
  eq(openConflicts(a, engine(b).device).length, 1, "conflict listed");
  ok(resolveConflict(a, engine(b).device, t.uid, "text", false, NOW + 7), "resolved");
  eq(openConflicts(a, engine(b).device).length, 0, "list empty");
  const back = makeMessage(a, engine(b).device, NOW + 8);
  eq(back.entries[0].decided, ["text"], "decided travels");
  const r = receiveMessage(b, back, NOW + 9);
  eq([r.conflicts, tb.text], [0, "Report v2"], "partner takes it");
  const again = receiveMessage(b, back, NOW + 9);
  eq([again.updated, again.conflicts], [0, 0], "idempotent");

  const c = doc(), d = doc();
  const u = phoneTask(c, 1, "Plan");
  exchange(c, d, NOW);
  const ud = find(d, u.uid);
  u.text = "Plan A"; ud.text = "Plan B";
  receiveMessage(c, makeMessage(d, engine(c).device, NOW + 5), NOW + 6);
  resolveConflict(c, engine(d).device, u.uid, "text", true, NOW + 7);
  eq([u.text, ud.text], ["Plan B", "Plan B"], "take theirs");
}

// PF3: the repeat rule travels as a field; text helpers.
{
  const a = doc(), b = doc();
  const t = phoneTask(a, 1, "Water plants #every:wed");
  eq(ruleText(t.repeat), "weekly:3", "rule text");
  exchange(a, b, NOW);
  eq(ruleText(find(b, t.uid).repeat), "weekly:3", "repeat arrives");
  eq(hintText({ hint: true, behind: 6, conflicts: 0 }, "the PC", "the phone"), "The PC has newer changes to 6 tasks in this transfer. Send from the PC to bring the phone up to date.", "hint text");
  eq(hintText({ hint: false, behind: 6, conflicts: 0 }, "the PC", "the phone"), "", "no hint");
  ok(/^Phone: last sent .+, last received never$/.test(statusLine("Phone", NOW, null, NOW)), "status line");
}

// PF3: the engine on the app's real document (task views), the way the phone screens read it.
{
  const { taskViews } = await import("../phone/task-views.js");
  const { migrateDocument: migrate } = await import("../phone/tasks.js");
  const mk = () => taskViews(migrate(null));
  const a = mk(), b = mk();
  const A = appDoc(a), B = appDoc(b);
  a.lines.push({ id: "own1", text: "Call the plumber #home +Sam #important", created: NOW * 1000 });
  const m1 = makeMessage(A, engine(B).device, NOW);
  eq(m1.entries.length, 1, "phone line is linked on the way");
  const r1 = receiveMessage(B, m1, NOW + 1);
  eq(r1.created, 1, "arrives");
  eq(b.laptop.entries.length, 1, "shows where PC tasks show");
  receiveMessage(A, makeMessage(B, engine(A).device, NOW + 2), NOW + 3); // the answer: both now agree
  const view = b.laptop.entries[0];
  ok(view.text === "Call the plumber Sam" && view.important === true && view.waiting === false, "view fields");
  eq(b.tasks[0].tags, ["home"], "tags");
  // The partner changes it to waiting with a new text; the line on `a` follows and its screens read it.
  view.waiting = true;
  view.text = "Call the plumber again";
  b.tasks[0].modified_at = NOW + 5;
  const back = makeMessage(B, engine(A).device, NOW + 6);
  const r2 = receiveMessage(A, back, NOW + 7);
  eq(r2.conflicts, 0, "no conflict");
  eq([a.lines[0].text.startsWith("Call the plumber again"), a.lines[0].waiting], [true, true], "line follows");
  receiveMessage(B, makeMessage(A, engine(B).device, NOW + 7), NOW + 8); // A's answer: both agree again
  // A delete travels the way the app's own Delete does it.
  a.lines[0].drop = (NOW + 8) * 1000;
  receiveMessage(B, makeMessage(A, engine(B).device, NOW + 9), NOW + 10);
  ok(b.laptop.entries[0].drop != null && b.laptop.entries[0].status === "dropped", "delete arrives as a drop");
  // The same message twice changes nothing.
  const before = JSON.stringify(b.tasks);
  receiveMessage(B, makeMessage(A, engine(B).device, NOW + 9), NOW + 10);
  eq(JSON.stringify(b.tasks), before, "idempotent on views");
}
// "Keep my changes on this phone": the PC's changes arrive, the phone's own never leave, a PC delete still arrives.
{
  const a = doc(), b = doc(); // a = phone, b = PC
  const t = phoneTask(a, 1, "Order filters");
  exchange(a, b, NOW);
  const tb = find(b, t.uid);
  setKeepMine(a, engine(b).device, t, true);
  t.description = "only on the phone"; t.modified_at = NOW + 5;
  tb.status = "waiting"; tb.modified_at = NOW + 6;
  exchange(a, b, NOW + 10);
  ok(t.status === "waiting", "PC change arrived on the phone");
  eq(t.description, "only on the phone", "phone change kept");
  eq(tb.description ?? "", "", "phone change never reached the PC");
  const msg = makeMessage(a, engine(b).device, NOW + 20);
  eq(msg.one_way, [t.uid], "the message names the one-way task");
  eq(msg.entries.length, 0, "nothing of it is sent");
  tb.text = "Order the filters"; tb.modified_at = NOW + 30;
  t.text = "Order filters now"; t.modified_at = NOW + 31;
  exchange(a, b, NOW + 40);
  eq(t.text, "Order the filters", "same field changed on both: the PC wins, no question");
  eq(openConflicts(a, engine(b).device).length, 0, "no conflict listed");
  tb.deleted_at = NOW + 50; tb.modified_at = NOW + 50;
  exchange(a, b, NOW + 60);
  ok(t.deleted_at || t.dropped || t.status === "done", "a PC delete arrives");
}
console.log(n + " checks passed");
