// Share to Pocket.
import { appendNotes, newTaskOf, sharedOf, summaryOf } from "../share.js";
import { findTask } from "../task-edit.js";
import { addFiles } from "./attachments.js";
import { els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { focusKey, renderFocus } from "./focus.js";
import { filter } from "./items.js";
import { render } from "./list.js";
import { Files, ShareTarget } from "./platform.js";
import { session } from "./session.js";
import { persist, restoring, state } from "./store.js";
import { clean, newId } from "./util.js";

// AT2b: Share to TinkerBell Pocket. The app copied what was shared into its cache; here it becomes a new task or
// goes onto the task that is open. Asked at start and whenever the app comes back to the front.
let sharing = false;
async function takeShare() {
  if (!ShareTarget || !Files || sharing) return;
  sharing = true;
  try {
    await restoring.catch(() => {});
    const shared = sharedOf(await ShareTarget.takeShared());
    if (!shared) return;
    const open = els.focus.hidden ? null : findTask(state.tasks, focusKey);
    let task = null;
    if (open && !open.deleted_at && await ask(`Shared: ${summaryOf(shared)}\nOpen task: ${open.text.slice(0, 80)}`, "Add to open task", "New task", "Share to Pocket")) task = open;
    if (task) {
      const notes = appendNotes(task.description, shared);
      if (notes !== task.description) { task.description = notes; task.modified_at = Date.now() / 1000; task.sync.phone_changed = Date.now(); persist(); if (focusKey) renderFocus(); }
    } else {
      const { title, notes } = newTaskOf(shared), id = newId();
      state.lines.push({ id, text: clean(title), created: Date.now(), done: null });
      task = findTask(state.tasks, "own:" + id);
      if (!task) { state.lines = state.lines.filter((x) => x.id !== id); throw Error("the task could not be made"); }
      if (notes) task.description = notes;
      session.captureTop.unshift("own:" + id);
      if (filter.status === "done") filter.status = "open";
      if (!persist()) return;
      render();
      toast(shared.items.length ? "Task added from share. Attaching the files." : "Task added from share");
    }
    const files = [];
    for (const i of shared.items) {
      try {
        const r = await Files.readFile({ path: i.path, directory: "CACHE" });
        const bin = atob(r.data), bytes = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
        files.push(new File([bytes], i.name, { type: i.type }));
      } catch (e) { toast("Could not read " + i.name + ": " + e.message); }
    }
    if (files.length) await addFiles(files, task);
    for (const i of shared.items) await Files.deleteFile({ path: i.path, directory: "CACHE" }).catch(() => {});
  } catch (e) { toast("Could not take the shared content: " + e.message); }
  finally { sharing = false; }
}

export function initShareIntake() {
  if (ShareTarget) {
    takeShare();
    document.addEventListener("visibilitychange", () => { if (!document.hidden) takeShare(); });
    window.addEventListener("focus", () => takeShare());
  }
}
