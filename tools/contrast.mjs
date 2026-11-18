// Contrast check for the dark skin (styling-spec §12): text 4.5:1, controls and focus 3:1.
// Reads the tokens from ui/themes/dark.css. Run: node tools/contrast.mjs
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../ui/themes/dark.css", import.meta.url), "utf8");
const tok = Object.fromEntries([...css.matchAll(/--([a-z-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)].map((m) => [m[1], m[2]]));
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
console.log(bad ? `${bad} contrast problem(s)` : `contrast ok (${pairs.length} pairs)`);
process.exit(bad ? 1 : 0);
