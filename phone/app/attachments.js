// Files on a task.
import {
  DIR as ATT_DIR,
  addAttachment,
  attachmentRecord,
  canPreview,
  humanSize,
  isLarge,
  noteOf,
  removeAttachment,
  restoreAttachment,
  sweepPlan,
} from "../attach.js";
import { findTask } from "../task-edit.js";
import { els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { focusKey, renderFocus } from "./focus.js";
import { Files, ShareSheet } from "./platform.js";
import { persist, state } from "./store.js";

// AT2: files on a task. The file sits in the app's data folder; the task keeps a small record (attach.js).
const attachUrls = new Map(); // path -> data URL of a preview already made this session
export function renderAttachments(task, it) {
  const canAdd = !!Files && !it.dropped;
  els.fcAttAdd.hidden = els.fcAttPhoto.hidden = !canAdd;
  els.fcAttNote.textContent = Files ? "Files stay on this phone. QR does not send them." : "Files can be added in the Android and iPhone app.";
  const rows = task.attachments.map((a) => {
    const row = document.createElement("div"); row.className = "att-row";
    if (canPreview(a)) {
      const img = document.createElement("img"); img.className = "att-thumb" + (task.private ? " blur" : ""); img.alt = ""; img.loading = "lazy";
      row.append(img);
      previewOf(a).then((url) => { if (url) img.src = url; else img.remove(); });
    }
    const open = document.createElement("button"); open.type = "button"; open.className = "att-open";
    const name = document.createElement("span"); name.className = "att-name"; name.textContent = a.name;
    const sub = document.createElement("span"); sub.className = "att-sub"; sub.textContent = noteOf(a);
    open.append(name, sub);
    open.onclick = () => openAttachment(a);
    row.append(open);
    if (!it.dropped) {
      const rm = document.createElement("button"); rm.type = "button"; rm.className = "secondary"; rm.textContent = "Remove"; rm.setAttribute("aria-label", "Remove " + a.name);
      rm.onclick = () => dropAttachment(task, a);
      row.append(rm);
    }
    return row;
  });
  els.fcAtts.replaceChildren(...rows);
}
async function previewOf(a) {
  if (!Files || !a.file) return null;
  if (attachUrls.has(a.file)) return attachUrls.get(a.file);
  try {
    const r = await Files.readFile({ path: a.file, directory: "DATA" });
    const url = `data:${a.type || "image/jpeg"};base64,${r.data}`;
    attachUrls.set(a.file, url);
    return url;
  } catch { return null; }
}
async function openAttachment(a) {
  if (!a.local) { toast("This file is on the PC. Pair Wi-Fi sync in Settings to copy it here. QR carries no file bytes."); return; }
  try {
    if (!Files || !ShareSheet) throw Error("Opening files needs the app.");
    const { uri } = await Files.getUri({ path: a.file, directory: "DATA" });
    await ShareSheet.share({ title: a.name, files: [uri], dialogTitle: "Open " + a.name });
  } catch (e) { toast("Could not open the file: " + e.message); }
}
function dropAttachment(task, a) {
  const r = removeAttachment(task, a.uid);
  if (!r) return;
  if (!persist()) { restoreAttachment(task, r.gone, r.index); return; }
  renderFocus();
  toast("Removed " + a.name, { label: "Undo", run: () => { restoreAttachment(task, r.gone, r.index); persist(); if (focusKey) renderFocus(); } });
}
const toBase64 = (file) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result).split(",", 2)[1] ?? "");
  fr.onerror = () => reject(fr.error);
  fr.readAsDataURL(file);
});
async function sha256Of(file) {
  const h = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export async function addFiles(files, task = findTask(state.tasks, focusKey)) {
  if (!task || !Files) return;
  let added = 0, same = 0;
  for (const file of files) {
    try {
      if (isLarge(file.size) && !(await ask(`${file.name} is ${humanSize(file.size)}. Copying it takes a while and uses phone storage.`, "Add it", "Skip", "Large file"))) continue;
      const sha256 = await sha256Of(file);
      const rec = attachmentRecord({ name: file.name || "photo.jpg", type: file.type, size: file.size, sha256, now: Math.floor(Date.now() / 1000) });
      if (task.attachments.some((a) => a.sha256 === sha256)) { same++; continue; }
      await Files.writeFile({ path: rec.file, data: await toBase64(file), directory: "DATA", recursive: true });
      if (addAttachment(task, rec)) added++;
    } catch (e) { toast("Could not add " + (file.name || "the file") + ": " + e.message); }
  }
  if (added) { persist(); if (focusKey) renderFocus(); toast(added === 1 ? "File added" : `${added} files added`); }
  else if (same) toast("That file is already on the task");
}
// At start: remove stored files that no task has used for 14 days.
async function sweepAttachments() {
  if (!Files) return;
  try {
    const dir = await Files.readdir({ path: ATT_DIR, directory: "DATA" }).catch(() => null);
    if (!dir) return;
    const now = Math.floor(Date.now() / 1000);
    const plan = sweepPlan(dir.files.map((f) => `${ATT_DIR}/${f.name ?? f}`), state.tasks, state.attachGrace, now);
    for (const path of plan.remove) await Files.deleteFile({ path, directory: "DATA" }).catch(() => {});
    state.attachGrace = plan.grace;
    persist();
  } catch { /* the next start tries again */ }
}

export function initAttachments1() {
  els.fcAttAdd.addEventListener("click", () => { els.fcAttFile.value = ""; els.fcAttFile.click(); });
  els.fcAttPhoto.addEventListener("click", () => { els.fcAttCam.value = ""; els.fcAttCam.click(); });
  for (const input of [els.fcAttFile, els.fcAttCam]) input.addEventListener("change", () => { const f = [...(input.files ?? [])]; if (f.length) addFiles(f); });
}

export function initAttachments2() {
  setTimeout(sweepAttachments, 5000);
}
