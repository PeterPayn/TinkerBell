// Writes src/lib/about.generated.json: app version and the licences of what ships in the exe.
// Runs before every UI build and check, so the About list cannot go stale.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ui = join(dirname(fileURLToPath(import.meta.url)), "..");
const root = join(ui, "..");

const meta = JSON.parse(
  execFileSync("cargo", ["metadata", "--format-version", "1", "--locked"], {
    cwd: root,
    maxBuffer: 256 * 1024 * 1024,
    encoding: "utf8",
  }),
);
const byId = new Map(meta.packages.map((p) => [p.id, p]));
const nodes = new Map(meta.resolve.nodes.map((n) => [n.id, n]));
const app = meta.packages.find((p) => p.name === "tinkerbell-app");

// Normal (shipped) dependencies only: no dev or build kinds.
const seen = new Set();
const walk = (id) => {
  if (seen.has(id)) return;
  seen.add(id);
  for (const d of nodes.get(id)?.deps ?? []) {
    if (d.dep_kinds.some((k) => k.kind === null)) walk(d.pkg);
  }
};
walk(app.id);

const workspace = new Set(meta.workspace_members);
const rust = [...seen]
  .filter((id) => !workspace.has(id))
  .map((id) => byId.get(id))
  .map((p) => ({ name: p.name, version: p.version, license: p.license ?? "see repository" }));

const lock = JSON.parse(readFileSync(join(ui, "package-lock.json"), "utf8")).packages;
const jsSeen = new Map();
const walkJs = (name) => {
  const entry = lock[`node_modules/${name}`];
  if (!entry || jsSeen.has(name)) return;
  jsSeen.set(name, { name, version: entry.version, license: entry.license ?? "see repository" });
  for (const dep of Object.keys(entry.dependencies ?? {})) walkJs(dep);
};
walkJs("svelte");

// Code copied into the exe by hand, not listed in any lockfile.
const copied = [{ name: "qr.js (QR Code Generator)", version: "2009", license: "MIT" }];
const byName = (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version);
const out = {
  version: app.version,
  rust: rust.sort(byName),
  js: [...jsSeen.values(), ...copied].sort(byName),
};
writeFileSync(join(ui, "src", "lib", "about.generated.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`about: v${out.version}, ${out.rust.length} Rust and ${out.js.length} JS packages`);
