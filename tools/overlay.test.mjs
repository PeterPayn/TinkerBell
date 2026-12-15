import { test } from "node:test";
import assert from "node:assert/strict";
import { topLayer } from "../phone/back.js";
import { MODAL_LAYERS, modalPlan, tabTarget, firstFocus, shouldRestore } from "../phone/overlay.js";

test("a confirm over settings: settings is covered, the confirm is the only live layer", () => {
  const open = { settings: true, ask: true };
  const p = modalPlan(open, topLayer(open));
  assert.equal(p.top, "ask");
  assert.deepEqual(p.covered, ["settings"]);
  assert.ok(p.pageInert);
});

test("nothing modal open: nothing inert", () => {
  const open = { edit: true, pop: true, tour: true };
  assert.deepEqual(modalPlan(open, topLayer(open)), { top: null, covered: [], pageInert: false });
});

test("non-modal layers on top do not steal the top: a sheet under the capture pop-up stays live", () => {
  const open = { filter: true, pop: true };
  assert.equal(modalPlan(open, topLayer(open)).top, "filter");
});

test("every modal layer is part of the Back order, so Back and focus share one stack", async () => {
  const { BACK_ORDER } = await import("../phone/back.js");
  for (const k of MODAL_LAYERS) assert.ok(BACK_ORDER.includes(k), k);
});

test("Tab wraps at both ends and pulls stray focus in", () => {
  const [a, b, c] = ["a", "b", "c"];
  assert.equal(tabTarget([a, b, c], c, false), a);
  assert.equal(tabTarget([a, b, c], a, true), c);
  assert.equal(tabTarget([a, b, c], b, false), null);
  assert.equal(tabTarget([a, b, c], "outside", false), a);
  assert.equal(tabTarget([a, b, c], "outside", true), c);
  assert.equal(tabTarget([], a, false), null);
});

test("first focus takes the first candidate that exists (Cancel before the action)", () => {
  assert.equal(firstFocus([null, "cancel", "yes"]), "cancel");
  assert.equal(firstFocus([null, undefined]), null);
});

test("focus returns to a live opener, never to a gone, covered or hidden one, nor a text field on touch", () => {
  const ok = { connected: true, inert: false, visible: true, textField: false, touch: true };
  assert.equal(shouldRestore(ok), true);
  assert.equal(shouldRestore({ ...ok, connected: false }), false);
  assert.equal(shouldRestore({ ...ok, inert: true }), false);
  assert.equal(shouldRestore({ ...ok, visible: false }), false);
  assert.equal(shouldRestore({ ...ok, textField: true }), false);
  assert.equal(shouldRestore({ ...ok, textField: true, touch: false }), true);
});

test("when the Back stack names a non-modal layer, the topmost open modal layer stays live", () => {
  const p = modalPlan({ settings: true, ask: true }, "tour");
  assert.equal(p.top, "ask");
  assert.deepEqual(p.covered, ["settings"]);
});

test('a restored brief deck takes priority over an open task editor', () => {
  const open = { briefDeck: true, focus: true };
  assert.equal(topLayer(open), 'briefDeck');
  assert.equal(modalPlan(open, topLayer(open)).top, 'briefDeck');
});
