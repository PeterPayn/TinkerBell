// The phone's snooze and due-label helpers must give the same answers as the laptop's.
// Run: node --experimental-strip-types --test tools/phone-snooze.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as phone from "../phone/snooze.js";
import * as laptop from "../ui/src/lib/snooze.ts";

const at = (y, m, d, h) => Math.floor(new Date(y, m - 1, d, h).getTime() / 1000);

test("snooze choices match the laptop on every weekday and a late evening", () => {
  for (let d = 16; d <= 23; d++) {
    for (const h of [8, 12, 22]) {
      const now = at(2026, 11, d, h);
      for (const [id] of phone.SNOOZE_CHOICES) assert.equal(phone.snoozeUntil(id, now), laptop.snoozeUntil(id, now), `${id} on ${d} at ${h}`);
    }
  }
});

test("due labels match the laptop", () => {
  const now = at(2026, 11, 19, 12);
  for (const off of [null, -86400 * 3, -60, 600, 3 * 3600, 20 * 3600, 86400 * 2, 86400 * 9, 86400 * 30, 86400 * 200]) {
    const when = off === null ? null : now + off;
    assert.deepEqual(phone.dueLabel(when, now), laptop.dueLabel(when, now));
  }
});
