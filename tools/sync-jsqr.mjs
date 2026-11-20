// npm `jsqr` (ui/package.json) is the single source for phone/jsqr.js.
// `node tools/sync-jsqr.mjs` copies it; `--check` only compares (used by make check).
import { copyFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "ui", "node_modules", "jsqr", "dist", "jsQR.js");
const dst = join(root, "phone", "jsqr.js");

if (process.argv.includes("--check")) {
  if (!readFileSync(src).equals(readFileSync(dst))) {
    console.error("phone/jsqr.js differs from npm jsqr: run `node tools/sync-jsqr.mjs`");
    process.exit(1);
  }
} else {
  copyFileSync(src, dst);
  console.log("phone/jsqr.js synced from npm jsqr");
}
