// The entry panel's Undo (ui/src/lib/undo.ts) and link finder (ui/src/lib/links.ts).
// Run: node --experimental-strip-types --test tools/undo.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { snap, undoSteps } from "../ui/src/lib/undo.ts";
import { findLinks } from "../ui/src/lib/links.ts";

const base = () => ({
  priv: false, inbox: false, important: false, due: null, status: "open", until: null, never: false,
  handed: null, tags: [], persons: [], repeat: null, deleted: false,
});
const weekly = { kind: "weekly", weekday: 1 };

test("snap reads every field the panel can change", () => {
  const s = snap({ private: true, inbox: false, important: true, follow_up_at: 5, status: "waiting", snooze_until: 9, snooze_never: false, handed_to: "Ann", deleted_at: null,
    tags: [{ id: 2 }], persons: [{ id: 3 }], schedule: { id: 1, rule: weekly, next_date: "2026-11-30", paused: true } });
  assert.deepEqual(s, { priv: true, inbox: false, important: true, due: 5, status: "waiting", until: 9, never: false, handed: "Ann", tags: [2], persons: [3], repeat: { rule: weekly, paused: true }, deleted: false });
});

test("nothing changed: nothing to undo", () => assert.deepEqual(undoSteps(base(), base()), []));

test("hand off is undone by take back, then status and follow-up are put back", () => {
  const after = { ...base(), handed: "Ann", status: "waiting", due: 100 };
  assert.deepEqual(undoSteps(base(), after), [{ op: "takeBack" }]);
  const before = { ...base(), status: "open", due: 50 };
  assert.deepEqual(undoSteps(before, after), [{ op: "takeBack" }, { op: "due", due: 50 }]);
});

test("take back is undone by hand off with the old name and date", () => {
  const before = { ...base(), handed: "Ann", status: "waiting", due: 100 };
  assert.deepEqual(undoSteps(before, base()), [{ op: "handOff", to: "Ann", due: 100 }]);
});

test("a follow-up change alone only puts the date back", () => {
  const before = { ...base(), handed: "Ann", status: "waiting", due: 100 };
  assert.deepEqual(undoSteps(before, { ...before, due: 200 }), [{ op: "due", due: 100 }]);
});

test("restore is undone by delete, last; delete is undone by restore, first", () => {
  const live = base();
  const gone = { ...base(), deleted: true };
  assert.deepEqual(undoSteps(gone, live), [{ op: "delete" }]);
  assert.deepEqual(undoSteps(live, { ...gone, important: true }), [{ op: "restore" }, { op: "flags", flags: { important: false } }]);
});

test("repeat: a new rule is undone by the old rule, and pausing is put back", () => {
  const before = { ...base(), repeat: { rule: weekly, paused: true } };
  const after = { ...base(), repeat: { rule: { kind: "daily" }, paused: false } };
  assert.deepEqual(undoSteps(before, after), [{ op: "repeat", rule: weekly }, { op: "pause", paused: true }]);
  assert.deepEqual(undoSteps(base(), after), [{ op: "repeat", rule: null }]);
  assert.deepEqual(undoSteps({ ...base(), repeat: { rule: weekly, paused: false } }, { ...base(), repeat: { rule: weekly, paused: true } }), [{ op: "pause", paused: false }]);
});

test("tags, people, snooze and flags are put back", () => {
  const before = { ...base(), tags: [1, 2], persons: [7], until: 10 };
  const after = { ...base(), tags: [2, 3], persons: [], until: null, never: true, priv: true };
  assert.deepEqual(undoSteps(before, after), [
    { op: "flags", flags: { private: false } },
    { op: "snooze", until: 10, never: false },
    { op: "detachTag", id: 3 }, { op: "attachTag", id: 1 }, { op: "attachPerson", id: 7 },
  ]);
});

test("links: only plain https links open; http and odd characters show as text", () => {
  const l = findLinks("see https://example.com/a?b=1#c. and http://old.example.com, also https://x.com/ü and https://example.com/a?b=1#c");
  assert.deepEqual(l, [
    { url: "https://example.com/a?b=1#c", opens: true },
    { url: "http://old.example.com", opens: false },
    { url: "https://x.com/ü", opens: false },
  ]);
  assert.equal(findLinks("https://e.com/" + "a".repeat(200))[0].opens, false);
  assert.deepEqual(findLinks("nothing here"), []);
});
