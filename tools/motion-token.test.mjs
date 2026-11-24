// The PC's one timing helper (ui/src/lib/motion.ts). Run: node --experimental-strip-types --test tools/motion-token.test.mjs
import test from "node:test";
import assert from "node:assert/strict";

let reduced = false;
let vars = {};
globalThis.matchMedia = () => ({ matches: reduced });
globalThis.getComputedStyle = () => ({ getPropertyValue: (name) => vars[name] ?? "" });
globalThis.document = { documentElement: {} };
let frames = [];
globalThis.requestAnimationFrame = (cb) => frames.push(cb);
const { token, timing, ms, slotIn, slotOut } = await import("../ui/src/lib/motion.ts");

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

test("a chip that was drawn fades out without holding space; one never drawn leaves at once", () => {
  reduced = false;
  frames = [];
  const chip = () => ({ dataset: {}, classList: { contains: () => false }, className: "chip", offsetTop: 2, offsetLeft: 40, offsetWidth: 60, offsetHeight: 22 });
  const foldStep = chip();
  slotIn(foldStep, { duration: 200 });
  assert.deepEqual(slotOut(foldStep, { duration: 200 }), { duration: 0 });

  const shown = chip();
  assert.equal(slotIn(shown, { duration: 200 }).css(0.5), "opacity:0.5");
  while (frames.length) frames.shift()();
  const out = slotOut(shown, { duration: 200 });
  assert.equal(out.duration, 200);
  assert.match(out.css(0.5), /position:absolute;top:2px;left:40px;width:60px;height:22px;opacity:0.5/);
});
