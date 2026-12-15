import { test } from "node:test";
import assert from "node:assert/strict";
import { captureFocus } from "../phone/shortcuts.js";

function fixture(hidden = false, keyboard) {
  const doc = new EventTarget();
  doc.hidden = hidden;
  const frames = [];
  let shows = 0;
  const field = {
    value: "A half-typed thought #Garden", selectionStart: 7, selectionEnd: 12,
    disabled: false, inert: false, focused: 0,
    closest() { return this.inert; },
    focus() { this.focused++; doc.activeElement = this; },
  };
  const request = captureFocus(field, keyboard ?? { show: async () => { shows++; } }, doc, (f) => frames.push(f));
  return { doc, field, request, shows: () => shows,
    visible(value) { doc.hidden = !value; doc.dispatchEvent(new Event("visibilitychange")); },
    async flush() { while (frames.length) frames.shift()(); await Promise.resolve(); await Promise.resolve(); },
  };
}

test("warm capture focuses and requests keyboard without touching draft or selection", async () => {
  const f = fixture();
  f.request(); await f.flush();
  assert.equal(f.field.focused, 1);
  assert.equal(f.shows(), 1);
  assert.equal(f.field.value, "A half-typed thought #Garden");
  assert.deepEqual([f.field.selectionStart, f.field.selectionEnd], [7, 12]);
});

test("cold/background shortcut waits for foreground and coalesces repeated taps", async () => {
  const f = fixture(true);
  f.request(); f.request(); await f.flush();
  assert.equal(f.field.focused, 0);
  assert.equal(f.shows(), 0);
  f.visible(true); await f.flush();
  assert.equal(f.field.focused, 1);
  assert.equal(f.shows(), 1);
  f.visible(false); f.visible(true); await f.flush();
  assert.equal(f.field.focused, 1); // listener was removed
});

test("backgrounding before the frame waits for the next foreground", async () => {
  const f = fixture();
  f.request(); f.visible(false); await f.flush();
  assert.equal(f.shows(), 0);
  f.visible(true); await f.flush();
  assert.equal(f.field.focused, 1);
  assert.equal(f.shows(), 1);
});

test("capture cannot steal focus through a dialog or while storage is blocked", async () => {
  for (const prop of ["inert", "disabled"]) {
    const f = fixture(); f.field[prop] = true;
    f.request(); await f.flush();
    assert.equal(f.field.focused, 0);
    assert.equal(f.shows(), 0);
  }
});

test("missing or failing native keyboard leaves ordinary field focus working", async () => {
  for (const keyboard of [{}, { show: async () => { throw Error("unsupported"); } }]) {
    const f = fixture(false, keyboard);
    f.request(); await f.flush();
    assert.equal(f.field.focused, 1);
  }
});
