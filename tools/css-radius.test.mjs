// Corner tokens (UX4): Pocket uses only --radius, --radius-s, circles and square corners. Run: node --test tools/css-radius.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

test("phone/style.css sets border-radius only from the two tokens, 50% for real circles, or 0", () => {
  const css = readFileSync(new URL("../phone/style.css", import.meta.url), "utf8");
  const bad = [...css.matchAll(/border-radius:\s*([^;}]+)/g)].map((m) => m[1].trim()).filter((v) => !/^(var\(--radius(-s)?\)|50%|0)$/.test(v));
  assert.deepEqual(bad, []);
  assert.match(css, /--radius:\s*10px;\s*--radius-s:\s*6px;/);
});

test("the two tokens match the desktop skins", () => {
  const dark = readFileSync(new URL("../ui/themes/dark.css", import.meta.url), "utf8");
  assert.match(dark, /--radius:\s*10px;\s*--radius-s:\s*6px;/);
});
