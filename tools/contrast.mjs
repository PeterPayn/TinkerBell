// Contrast check for both skins (styling-spec §12): text 4.5:1, controls and focus 3:1.
// Reads literal palette tokens from ui/themes/*.css. Run: node tools/contrast.mjs
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../ui/themes/dark.css", import.meta.url), "utf8");
// Literal colours, plus aliases like `--a: var(--b);` resolved to b's colour.
const colours = (text) => {
  const out = Object.fromEntries([...text.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));
  for (const [, name, ref] of text.matchAll(/--([a-z-]+):\s*var\(--([a-z-]+)\)\s*;/g)) if (out[ref]) out[name] = out[ref];
  return out;
};
const tok = colours(css);
const lum = (h) => {
  const c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const tags = ["#62B8E8", "#B79CF2", "#80C896", "#FFC94D", "#E986B1", "#F2A66F", "#65D1C1", "#92A6FF"];
const pairs = [
  ...["bg-app", "bg-sidebar", "bg-card", "bg-card-selected", "bg-field"].flatMap((b) => [["text-primary", b, 4.5], ["text-secondary", b, 4.5], ["gold", b, 4.5]]),
  ["on-gold", "gold", 4.5], ["on-gold", "gold-hover", 4.5], ["on-gold", "gold-pressed", 4.5],
  ["text-primary", "vermilion-soft", 4.5], ["error", "error-soft", 4.5],
  ["vermilion", "bg-card-selected", 3], ["border-control", "bg-field", 3], ["border-control", "bg-app", 3], ["focus-ring", "bg-app", 3], ["focus-ring", "bg-card", 3],
  ...tags.map((t) => [["tag-ink", t, 4.5]]).flat(),
];
let bad = 0;
for (const [fg, bg, min] of pairs) {
  const f = tok[fg] ?? fg, b = tok[bg] ?? bg;
  if (!/^#/.test(f) || !/^#/.test(b)) { console.log(`unknown token: ${fg} / ${bg}`); bad++; continue; }
  const r = ratio(f, b);
  if (r < min) { console.log(`FAIL ${fg} on ${bg}: ${r.toFixed(2)} < ${min}`); bad++; }
}
console.log(bad ? `${bad} dark contrast problem(s)` : `dark contrast ok (${pairs.length} pairs)`);

const lightCss = readFileSync(new URL("../ui/themes/light.css", import.meta.url), "utf8");
const root = lightCss.match(/:root\[data-theme="light"\]\s*\{([^}]+)\}/)?.[1] ?? "";
const light = colours(root);
const darkRoot = css.match(/:root\s*\{([^}]+)\}/)?.[1] ?? "";
for (const [, name] of darkRoot.matchAll(/--([a-z-]+):/g)) {
  if (!["fade", "radius", "radius-s"].includes(name) && !name.startsWith("motion-") && !light[name]) { // timings are not colours
    console.log(`missing literal light colour token: ${name}`); bad++;
  }
}
const lightPairs = [
  ...["bg-app", "bg-sidebar", "bg-card", "bg-card-selected", "bg-field"].flatMap((b) => [["text-primary", b, 4.5], ["text-secondary", b, 4.5], ["gold", b, 4.5]]),
  ["on-gold", "gold", 4.5], ["on-gold", "gold-hover", 4.5], ["on-gold", "gold-pressed", 4.5],
  ["text-disabled", "bg-card-selected", 4.5], ["vermilion", "bg-card-selected", 4.5],
  ["error", "error-soft", 4.5], ["ok", "ok-soft", 4.5],
  ["border-control", "bg-field", 3], ["border-control", "bg-card-selected", 3],
  ["focus-ring", "bg-app", 3], ["focus-ring", "bg-card-selected", 3],
];
let lightBad = 0;
for (const [fg, bg, min] of lightPairs) {
  if (!light[fg] || !light[bg] || ratio(light[fg], light[bg]) < min) {
    console.log(`FAIL light ${fg} on ${bg}`); bad++; lightBad++;
  }
}
console.log(lightBad ? `${lightBad} light contrast problem(s)` : `light contrast ok (${lightPairs.length} pairs)`);
process.exit(bad ? 1 : 0);
