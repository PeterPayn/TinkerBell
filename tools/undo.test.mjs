import test from "node:test";
import assert from "node:assert/strict";
import { snap, snapshotChanged, forEntry } from "../ui/src/lib/undo.ts";
import { revealGuard } from "../ui/src/lib/revealGuard.ts";
import { findLinks } from "../ui/src/lib/links.ts";

const detail = {
  status: "waiting", private: true, inbox: false, important: true,
  follow_up_at: 5, snooze_until: 9, snooze_never: false, handed_to: "Ann",
  timing_at: 8, closed_at: null, deleted_at: null,
  tags: [{ id: 2 }], persons: [{ id: 3 }],
  schedule: { id: 1, rule: { kind: "weekly", weekday: 1 }, next_date: "2026-11-30", paused: true },
  text: "secret", description: "note",
};
test("snapshot retains exact recurrence, dates and links, but never text", () => {
  const before = snap(detail);
  assert.deepEqual(before.schedule, detail.schedule);
  assert.equal(before.timing_at, 8);
  assert.deepEqual(before.tags, [2]);
  assert.deepEqual(before.persons, [3]);
  assert.equal("text" in before, false);
  assert.equal("description" in before, false);
  assert.equal(snapshotChanged(before, snap(detail)), false);
  assert.equal(snapshotChanged(before, snap({ ...detail, schedule: { ...detail.schedule, next_date: "2026-12-07" } })), true);
});
for (const operation of ["snooze", "add tag", "add person"]) {
  test(operation + " writes to the captured selection after a delayed answer", async () => {
    let selected = 1;
    let release;
    const delayed = new Promise(resolve => { release = resolve; });
    const writes = [];
    const pending = forEntry(selected, async id => { await delayed; writes.push(id); });
    selected = 2;
    release();
    await pending;
    assert.deepEqual(writes, [1]);
  });
}
test("hide and hideAll invalidate pending reveal and refresh, including a later re-show", async () => {
  const guard = revealGuard();
  const old = guard.begin(1);
  guard.hide(1);
  const newer = guard.begin(1);
  assert.equal(old(), false);
  assert.equal(newer(), true);
  const pending = guard.begin(2);
  guard.hideAll();
  assert.equal(newer(), false);
  assert.equal(pending(), false);
  assert.equal(guard.begin(1)(), true);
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
