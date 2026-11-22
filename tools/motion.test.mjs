import test from 'node:test';
import assert from 'node:assert/strict';
import { moveTiles, captureCard } from '../phone/motion.js';
let reduced = false;
globalThis.matchMedia = () => ({ matches: reduced });
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.document = { documentElement: {}, body: { append() {} } };
const rect = (left, top) => ({ left, top, width: 200, height: 60 });
function node(at) {
  const calls = [], classes = new Set();
  const el = {
    isConnected: true, style: {}, calls, at,
    classList: { contains: x => classes.has(x), add: x => classes.add(x), remove: x => classes.delete(x) },
    getBoundingClientRect: () => el.at,
    animate(frames, options) { const a = { frames, options, finished: Promise.resolve(), cancel() { a.cancelled = true; } }; calls.push(a); return a; },
    querySelectorAll: () => [], removeAttribute() {}, setAttribute() {}, remove() { el.removed = true; },
    cloneNode() { return (el.copy = node(at)); },
  };
  return el;
}
test('tiles animate both axes to their new geometry and cancel interrupted movements', () => {
  reduced = false;
  const a = node(rect(30, 80));
  moveTiles(new Map([[a, rect(10, 20)]]));
  assert.equal(a.calls[0].frames[0].transform, 'translate(-20px, -60px)');
  assert.equal(a.calls[0].frames[1].transform, 'none');
  moveTiles(new Map([[a, rect(20, 40)]]));
  assert.equal(a.calls[0].cancelled, true);
  assert.equal(a.calls[1].options.duration, 220);
});
test('capture reserves the saved row, collects chips, settles, and removes every visual copy', async () => {
  const row = node(rect(12, 90)), chip = node(rect(25, 500));
  const done = captureCard(row, rect(12, 600), [chip]);
  assert.equal(row.classList.contains('capture-reserved'), true);
  assert.equal(row.copy.inert, true);
  const frames = row.copy.calls[0].frames;
  assert.match(frames[0].transform, /510px/);
  assert.equal(frames.at(-1).transform, 'none');
  assert.equal(frames.at(-2).offset, .95);
  await done;
  assert.equal(row.classList.contains('capture-reserved'), false);
  assert.equal(row.copy.removed, true);
  assert.equal(chip.copy.removed, true);
});
test('reduced motion saves instantly without visual copies or tile movement', async () => {
  reduced = true;
  const row = node(rect(0, 0));
  moveTiles(new Map([[row, rect(0, 300)]]));
  await captureCard(row, rect(0, 500));
  assert.equal(row.calls.length, 0);
  assert.equal(row.copy, undefined);
  reduced = false;
});
test('a second capture can move the landing slot while the first card is in flight', async () => {
  const row = node(rect(12, 90));
  const done = captureCard(row, rect(12, 600));
  row.at = rect(12, 160);
  await done;
  assert.equal(row.copy.calls.length, 2);
  assert.equal(row.copy.calls[1].frames.at(-1).transform, 'translate(0px,70px)');
  assert.equal(row.classList.contains('capture-reserved'), false);
});
test('cancelling card travel never leaves an invisible saved row', async () => {
  const row = node(rect(0, 0));
  row.cloneNode = () => {
    const copy = node(rect(0, 0));
    copy.animate = () => ({ finished: Promise.reject(new Error('cancelled')) });
    return row.copy = copy;
  };
  await captureCard(row, rect(0, 500));
  assert.equal(row.classList.contains('capture-reserved'), false);
  assert.equal(row.copy.removed, true);
});
