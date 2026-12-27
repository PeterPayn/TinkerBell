// Offline update hint.
import { persist, state } from "./store.js";

// ---- offline update hint (no network): the build carries the newest PC version known then.
// It is only remembered. When data arrives from the PC, the PC's own version is compared with it (updateHint).
// The sync hands it to the PC, which tells once per PC + app version when its own is older.
export let appVersion = "";
function newerVersion(a, b) {
  const p = (v) => String(v || "").split(".").map((x) => Number(x) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
export function checkNewExe() {
  fetch("version.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => {
    appVersion = String(j.version || "");
    const exe = String(j.exe || "");
    if (!/^\d+(\.\d+)*$/.test(exe) || !newerVersion(exe, state.knownExe)) return;
    state.knownExe = exe; // only remembered; the phone speaks up during a transfer, never on start-up
    persist();
  }).catch(() => {});
}

// A soft hint for a transfer from the PC: "might", never "is". A false alarm is fine, a wrong claim is not.
// `pc`: the PC's own version from the data, or null (older PC). Returns "" when there is nothing to say.
export function updateHint(pc) {
  const known = state.knownExe;
  if (pc) {
    const met = newerVersion(pc, known) ? pc : known; // a PC version actually met wins over the bundled one
    const hint = newerVersion(known, pc)
      ? `Your PC version (${pc}) might be out of date. This app was built when ${known} was current. Check https://github.com/PeterPayn/TinkerBell/releases for a newer Windows build.`
      : "";
    state.knownExe = met;
    return hint;
  }
  if (!known || state.hintedApp === appVersion) return "";
  state.hintedApp = appVersion; // the cautious "can't tell" line, once per app version
  return `I can't tell whether your PC is up to date. It should be at least ${known}.`;
}
