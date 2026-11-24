// The PC's one timing helper (ui/src/lib/motion.ts). Run: node --experimental-strip-types --test tools/motion-token.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

let reduced = false;
let vars = {};
globalThis.matchMedia = () => ({ matches: reduced });
globalThis.getComputedStyle = () => ({ getPropertyValue: (name) => vars[name] ?? "" });
globalThis.document = { documentElement: {} };
const { token, timing, ms } = await import("../ui/src/lib/motion.ts");

test("a token reads ms and s, and falls back when the theme does not set it", () => {
  reduced = false;
  vars = { "--motion-row": " 380ms", "--motion-fly": "0.9s", "--fade": "200ms" };
  assert.equal(token("--motion-row", 1), 380);
  assert.equal(token("--motion-fly", 1), 900);
  assert.equal(token("--motion-pop", 560), 560);
  assert.equal(ms(), 200);
});

test("the steps of an effect scale with their token and keep their rhythm", () => {
  reduced = false;
  vars = { "--motion-row": "760ms" };
  const row = timing("--motion-row", 380);
  assert.equal(row(380), 760);
  assert.equal(row(220), 440);
});

test("reduced motion makes every time 0", () => {
  reduced = true;
  vars = { "--motion-row": "380ms", "--fade": "200ms" };
  assert.equal(token("--motion-row", 380), 0);
  assert.equal(timing("--motion-row", 380)(280), 0);
  assert.equal(ms(), 0);
});
