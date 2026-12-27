// Settings page: theme, switches, backup, sync file.
import { backupName, makeBackup, readBackup } from "../backup.js";
import { canManage, styleOf } from "../lists.js";
import * as sync from "../sync.js";
import { fileSummary, runFile } from "../syncfile.js";
import { els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { buzz } from "./joy.js";
import { render } from "./list.js";
import { openAbout } from "./menu.js";
import { LocalNotes, StatusBar, cap, native } from "./platform.js";
import { decideConflicts, nowSecs, syncDocument } from "./send.js";
import { renderLists } from "./settings-lists.js";
import { KEY, persist, replaceState, state, update } from "./store.js";
import { plural } from "./util.js";
import { renderWifi } from "./wifi-sync.js";

// ---- settings: look, feel, start list, housekeeping
export function applyTheme() {
  const t = state.settings.theme;
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#17181a" : "#fcfaf4");
  StatusBar?.setStyle({ style: dark ? "DARK" : "LIGHT" }).catch(() => {}); // DARK = light clock for a dark page
}

export function renderSettings() {
  for (const b of els.stTheme.children) { const on = b.dataset.theme === state.settings.theme; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
  els.stSyncCode.value = state.syncEngine?.file?.code ?? "";
  els.stCelebrate.checked = state.settings.celebrate;
  els.stVibrate.checked = state.settings.vibrate;
  els.stRemind.checked = state.settings.reminders;
  els.stWorkdays.checked = state.settings.workdaysOnly;
  els.stDueAt.value = state.settings.dueAt;
  els.stBriefAt.value = state.settings.briefAt;
  els.stRemindNote.textContent = LocalNotes ? "Reminders are raised by this phone, a few minutes late at most." : "Reminders ring only in the Android and iPhone app.";
  els.stStart.value = state.settings.start;
  const n = state.lines.filter((l) => l.drop).length;
  els.stDroppedInfo.textContent = n ? `${plural(n, "deleted phone line")} in Deleted. Deleted PC tasks are not counted here.` : "No deleted phone lines.";
  els.stClearDropped.disabled = n === 0;
  for (const b of els.stStyle.children) { const on = b.dataset.style === styleOf(state); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
  els.stStyleNote.textContent = canManage(state)
    ? "Standalone: you manage tags, people and folders on this phone. Switch any time; it only changes which controls you see, never your data."
    : "PC companion: tags, people and folders are managed in TinkerBell on the PC. You can still type a new tag or person here. Switch any time; it only changes which controls you see, never your data.";
  renderWifi();
  renderLists();
}

export function openSettings() {
  renderSettings();
  els.settings.hidden = false;
}
// SY2 sync file: open the file, take in what the others wrote, save it again (same save path as the backup).
async function syncFileRound(text, name) {
  const code = els.stSyncCode.value.trim();
  if (!code) { toast("Type the sync code first."); return; }
  try {
    const doc = syncDocument();
    sync.engine(doc);
    (state.syncEngine.file ??= { written: 0, seen: {} }).code = code;
    const r = await runFile(doc, text, code, nowSecs());
    if (!persist()) throw Error("the phone could not save it");
    render();
    const fs = native("Filesystem"), share = native("Share");
    if (cap?.isNativePlatform?.()) {
      if (!fs || !share) throw Error("Sharing is unavailable in this app build.");
      const file = await fs.writeFile({ path: "sync/" + name, data: r.text, directory: "CACHE", encoding: "utf8", recursive: true });
      await share.share({ title: "TinkerBell sync file", files: [file.uri], dialogTitle: "Save the sync file over the old one" });
    } else {
      const url = URL.createObjectURL(new Blob([r.text], { type: "application/json" }));
      const a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    toast(fileSummary(r.report));
    for (const id of Object.keys(state.syncEngine.partners ?? {})) {
      const p = state.syncEngine.partners[id];
      await decideConflicts({ id, name: p.name || "Other device" });
    }
  } catch (e) { toast("Sync file: " + e.message); }
}

export function initSettings1() {
  matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);
}

export function initSettings2() {
  els.stAbout.addEventListener("click", openAbout);
  els.stTheme.addEventListener("click", (e) => {
    const t = e.target.closest("button")?.dataset.theme;
    if (!t) return;
    state.settings.theme = t;
    persist();
    applyTheme();
    renderSettings();
  });
  els.stCelebrate.addEventListener("change", () => { update((s) => { s.settings.celebrate = els.stCelebrate.checked; }); });
  els.stRemind.addEventListener("change", () => { update((s) => { s.settings.reminders = els.stRemind.checked; }); });
  els.stWorkdays.addEventListener("change", () => { update((s) => { s.settings.workdaysOnly = els.stWorkdays.checked; }); });
  els.stDueAt.addEventListener("change", () => { if (els.stDueAt.value) { state.settings.dueAt = els.stDueAt.value; persist(); } else els.stDueAt.value = state.settings.dueAt; });
  els.stBriefAt.addEventListener("change", () => { update((s) => { s.settings.briefAt = els.stBriefAt.value; }); });
  els.stVibrate.addEventListener("change", () => {
    state.settings.vibrate = els.stVibrate.checked;
    persist();
    buzz(20); // a sample, so the switch can be felt
  });
  els.stStart.addEventListener("change", () => { update((s) => { s.settings.start = els.stStart.value; }); });
  els.stBackup.addEventListener("click", async () => {
    try {
      const now = Math.floor(Date.now() / 1000);
      const data = makeBackup(state, now), name = backupName(now);
      const fs = native("Filesystem"), share = native("Share");
      if (cap?.isNativePlatform?.()) {
        if (!fs || !share) throw Error("Sharing is unavailable in this app build.");
        const file = await fs.writeFile({ path: "backup/" + name, data, directory: "CACHE", encoding: "utf8", recursive: true });
        await share.share({ title: "TinkerBell Pocket backup", files: [file.uri], dialogTitle: "Save the backup file" });
      } else {
        const url = URL.createObjectURL(new Blob([data], { type: "application/json" }));
        const a = document.createElement("a"); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (e) { toast("Could not save the backup: " + e.message); }
  });
  els.stSyncCode.addEventListener("change", () => { const e = sync.engine(syncDocument()); (e.file ??= { written: 0, seen: {} }).code = els.stSyncCode.value.trim(); persist(); });
  els.stSyncFile.addEventListener("click", () => { els.stSyncPick.value = ""; els.stSyncPick.click(); });
  els.stSyncPick.addEventListener("change", async () => {
    const f = els.stSyncPick.files?.[0];
    if (f) await syncFileRound(await f.text(), f.name || "tinkerbell-sync.json");
  });
  els.stSyncNew.addEventListener("click", () => syncFileRound("", "tinkerbell-sync.json"));
  els.stRestore.addEventListener("click", () => { els.stRestoreFile.value = ""; els.stRestoreFile.click(); });
  els.stRestoreFile.addEventListener("change", async () => {
    const f = els.stRestoreFile.files?.[0];
    if (!f) return;
    let r;
    try { r = readBackup(await f.text()); } catch (e) { toast(e.message); return; }
    const when = r.summary.saved_at ? " from " + new Date(r.summary.saved_at * 1000).toLocaleDateString() : "";
    const text = `This backup${when} has ${plural(r.summary.tasks, "task")}${r.summary.deleted ? " and " + r.summary.deleted + " in Deleted" : ""}. Everything on this phone is replaced by it. One copy of what is here now is kept.`;
    if (!(await ask(text, "Restore", "Cancel", "Restore backup?", "danger"))) return;
    try {
      localStorage.setItem(KEY + ".pre-restore", JSON.stringify({ ...state, savedAt: Date.now() }));
      if (!replaceState(r.data)) throw Error("the phone could not save it");
      render(); renderSettings();
      toast("Backup restored");
    } catch (e) { toast("Restore failed: " + e.message); }
  });
  els.stClearDropped.addEventListener("click", async () => {
    const n = state.lines.filter((l) => l.drop).length;
    if (!n || !(await ask(`${plural(n, "deleted line")} will be gone for good. This cannot be undone.`, `Delete ${plural(n, "line")}`, "Cancel", "Delete for good?", "danger"))) return;
    for (const l of state.lines.filter((x) => x.drop)) delete state.notes["own:" + l.id];
    state.lines = state.lines.filter((l) => !l.drop);
    persist();
    render();
    renderSettings();
    toast(`${plural(n, "line")} deleted.`);
  });
  els.stBack.addEventListener("click", () => { els.settings.hidden = true; });
}
