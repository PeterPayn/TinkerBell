import test from 'node:test';
import assert from 'node:assert/strict';
import { BriefDeck, briefEntries, taskBrief, taskDue, promptDue, promptAnswer } from '../phone/brief.js';
import { makeTask } from '../phone/tasks.js';
import { dayKey, endOfDay } from '../phone/snooze.js';
const now = Math.floor(new Date(2026, 11, 14, 10).getTime() / 1000);
const task = (id, fields = {}, origin = 'phone') => Object.assign(makeTask({ id, text: 'Plan a picnic', created: now * 1000 }, origin), fields);

test('structured brief uses due, added, soon and untouched with shared group order', () => {
  const due = task('due', { follow_up_at: now - 60 });
  const added = task('added');
  const soon = task('soon', { follow_up_at: now + 86400 }, 'pc');
  const old = task('old', { created_at: now - 20 * 86400, modified_at: now - 15 * 86400 });
  assert.deepEqual(briefEntries([old, soon, added, due], {}, now).map((t) => t.id), ['due', 'added', 'soon', 'old']);
});
test('snoozed, reviewed, private-never, closed, deleted and archived records stay out', () => {
  const values = [task('sleep', { snooze_until: now + 3600 }), task('seen'), task('never', { snooze_never: true }),
    task('done', { status: 'done' }), task('deleted', { deleted_at: now }), task('archived', { archived_at: now })];
  assert.deepEqual(briefEntries(values, { 'own:seen': now }, now), []);
  assert.notEqual(taskBrief(task('seen', { follow_up_at: now - 60 }), { 'own:seen': now }, now + 86400), null);
});
test('phone timing matches PC: expired unsettled snooze is due, future snooze waits', () => {
  assert.equal(taskBrief(task('s', { snooze_until: now - 60, timing_at: now - 120 }), {}, now), 0);
  assert.equal(taskBrief(task('s', { follow_up_at: now - 60, snooze_until: now + 60 }), {}, now), null);
});
test('due date uses local end of date, explicit follow-up wins', () => {
  const t = task('d', { due_date: dayKey(now) });
  assert.equal(taskDue(t), endOfDay(now) - 59);
  t.follow_up_at = now; assert.equal(taskDue(t), now);
});
test('5:00 prompt waits for tasks, honors Not today, survives a restart and asks after one hour', () => {
  const early = Math.floor(new Date(2026, 11, 14, 4, 59).getTime() / 1000);
  assert.equal(promptDue({}, early, 1), false);
  assert.equal(promptDue({}, early + 60, 1), true);
  assert.equal(promptDue({}, now, 0), false);
  const skip = JSON.parse(JSON.stringify(promptAnswer('skip', now)));
  assert.equal(promptDue(skip, now + 3600, 1), false);
  assert.equal(promptDue(skip, now + 86400, 1), true);
  const later = promptAnswer('later', now);
  assert.equal(promptDue(later, now + 3599, 1), false);
  assert.equal(promptDue(later, now + 3600, 1), true);
});
test('swiping preserves skipped tasks; back revisits from the right, with stable positions', () => {
  const d = new BriefDeck(['a', 'b', 'c']);
  assert.equal(d.move(-1), false);
  d.move(1); assert.equal(d.key, 'b');
  d.answer(); assert.equal(d.key, 'c');
  d.move(-1); assert.equal(d.key, 'b');
  d.move(1); d.move(1);
  assert.equal(d.key, null); assert.equal(d.move(1), false);
  assert.deepEqual(d.skipped, ['a', 'c']);
  d.retry(); assert.deepEqual(d.order, ['a', 'c']); assert.equal(d.key, 'a');
});
test('Done/Delete vanish from navigation, Undo restores the card and the round, including after All clear', () => {
  const d = new BriefDeck(['a', 'b']); const before = d.snapshot();
  d.answer(true); assert.equal(d.key, 'b'); assert.equal(d.canBack, false);
  d.answer(true); assert.equal(d.key, null); assert.deepEqual(d.skipped, []); assert.equal(d.canBack, false);
  d.restore(before); assert.equal(d.key, 'a'); assert.deepEqual(d.skipped, ['a', 'b']);
});
