import test from "node:test";
import assert from "node:assert/strict";
import { BACK_ORDER, topLayer } from "../phone/back.js";

test("plain list: nothing to close, Back leaves the app", () => {
  assert.equal(topLayer({}), null);
});

test("the topmost layer closes first", () => {
  assert.equal(topLayer({ ask: true, drawer: true, help: true }), "ask");
  assert.equal(topLayer({ drawer: true, settings: true }), "drawer");
  assert.equal(topLayer({ actions: true, focus: true }), "actions"); // the action sheet sits over the task card
  assert.equal(topLayer({ help: true, tour: true }), "help");
  assert.equal(topLayer({ pop: true, compose: true }), "pop"); // All tags closes before the sheet under it
  assert.equal(topLayer({ compose: true, edit: true }), "compose");
  assert.equal(topLayer({ edit: true }), "edit");
});

test("every layer has exactly one place", () => {
  assert.equal(new Set(BACK_ORDER).size, BACK_ORDER.length);
  for (const k of BACK_ORDER) assert.equal(topLayer({ [k]: true }), k);
});
