// Tags, people and folders in Settings.
import {
  addFolder,
  canManage,
  deleteFolder,
  deleteName,
  infoOf,
  infoStore,
  managedRows,
  renameFolder,
  renameName,
  setColor,
  setFolder,
  setHidden,
  setStyle,
} from "../lists.js";
import { $, els } from "./dom.js";
import { ask, toast } from "./feedback.js";
import { render } from "./list.js";
import { nameColor } from "./richtext.js";
import { nowSecs } from "./send.js";
import { renderSettings } from "./settings.js";
import { persist, state } from "./store.js";
import { newId, plural } from "./util.js";

// ---- tags, people and folders (PF5): the controls show only in Standalone style
let renaming = null; // { kind, name } or { folder: id }
export function renderLists() {
  const show = canManage(state);
  els.stListsWrap.hidden = !show;
  if (!show) { els.stLists.replaceChildren(); renaming = null; return; }
  const frag = document.createDocumentFragment();
  const el = (tag, { ariaLabel, ...props } = {}, kids = []) => { const e = Object.assign(document.createElement(tag), props); if (ariaLabel) e.setAttribute("aria-label", ariaLabel); e.append(...kids); return e; };
  const btn = (label, _unused, aria) => el("button", { type: "button", className: "secondary", textContent: label, ariaLabel: aria }, []);
  const withData = (b, data) => { Object.assign(b.dataset, data); return b; };
  for (const kind of ["tags", "persons"]) {
    frag.append(el("h4", { textContent: kind === "tags" ? "Tags" : "People" }));
    const groups = managedRows(state, kind);
    if (groups.every((g) => !g.rows.length) && groups.length === 1) { frag.append(el("p", { textContent: kind === "tags" ? "No tags yet. Type #word in a task to make one." : "No people yet. Type +name in a task to make one." })); continue; }
    for (const g of groups) {
      if (g.folder) {
        const head = el("div", { className: "ml-folder" });
        if (renaming?.folder === g.folder.id) {
          head.append(el("input", { type: "text", value: g.folder.name, ariaLabel: "Folder name", id: "ml-edit" }),
            withData(btn("Save"), { act: "folder-save", id: g.folder.id }), withData(btn("Cancel"), { act: "cancel" }));
        } else {
          head.append(el("span", { textContent: g.folder.name }), withData(btn("Rename", 0, "Rename folder " + g.folder.name), { act: "folder-rename", id: g.folder.id }),
            withData(btn("Delete", 0, "Delete folder " + g.folder.name), { act: "folder-delete", id: g.folder.id }));
        }
        frag.append(head);
      } else if (groups.length > 1 && g.rows.length) frag.append(el("div", { className: "ml-folder" }, [el("span", { textContent: "No folder" })]));
      for (const r of g.rows) {
        const row = el("div", { className: "ml-row" });
        const d = { kind, name: r.name };
        if (renaming && renaming.kind === kind && renaming.name === r.name) {
          row.append(el("input", { type: "text", value: r.name, ariaLabel: "New name for " + r.name, id: "ml-edit" }),
            withData(btn("Save"), { ...d, act: "save" }), withData(btn("Cancel"), { act: "cancel" }));
        } else {
          row.append(el("span", { className: "ml-name" + (r.hidden ? " hid" : ""), textContent: (kind === "tags" ? "#" : "+") + r.name + (r.uses ? ` (${r.uses})` : "") }));
          if (kind === "tags") row.append(withData(el("input", { type: "color", value: nameColor("#", r.name).startsWith("#") && nameColor("#", r.name).length === 7 ? nameColor("#", r.name) : "#62b8e8", ariaLabel: "Colour of " + r.name }), { ...d, act: "color" }));
          row.append(withData(btn("Rename", 0, "Rename " + r.name), { ...d, act: "rename" }),
            withData(btn(r.hidden ? "Show" : "Hide", 0, (r.hidden ? "Show " : "Hide ") + r.name), { ...d, act: "hide" }),
            withData(btn("Delete", 0, "Delete " + r.name), { ...d, act: "delete" }));
          const folders = infoStore(state).folders;
          if (folders.length) {
            const sel = withData(el("select", { ariaLabel: "Folder of " + r.name }, [el("option", { value: "", textContent: "No folder" }), ...folders.map((f) => el("option", { value: f.id, textContent: f.name }))]), { ...d, act: "folder" });
            sel.value = r.folder;
            row.append(sel);
          }
        }
        frag.append(row);
      }
    }
  }
  els.stLists.replaceChildren(frag);
  $("ml-edit")?.focus();
}

function listsChanged(message) {
  persist();
  render();
  renderSettings();
  if (message) toast(message);
}

export function initSettingsLists() {
  els.stStyle.addEventListener("click", (e) => {
    const s = e.target.closest("button")?.dataset.style;
    if (!s) return;
    setStyle(state, s);
    persist();
    renderSettings();
  });
  els.stFolderForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const r = addFolder(state, els.stFolder.value, newId());
    if (r.error) { toast(r.error); return; }
    els.stFolder.value = "";
    listsChanged("Folder added.");
  });
  els.stLists.addEventListener("change", (e) => {
    const t = e.target, { act, kind, name } = t.dataset;
    if (act === "color") { setColor(state, name, t.value); listsChanged(); }
    else if (act === "folder") { setFolder(state, kind, name, t.value); listsChanged(); }
  });
  els.stLists.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const { act, kind, name, id } = b.dataset;
    if (act === "rename") { renaming = { kind, name }; renderLists(); }
    else if (act === "folder-rename") { renaming = { folder: id }; renderLists(); }
    else if (act === "cancel") { renaming = null; renderLists(); }
    else if (act === "save") {
      const r = renameName(state, kind, name, $("ml-edit").value, nowSecs());
      if (r.error) { toast(r.error); return; }
      renaming = null;
      listsChanged(r.changed ? `Renamed on ${plural(r.changed, "task")}.` : "Renamed.");
    } else if (act === "folder-save") {
      const r = renameFolder(state, id, $("ml-edit").value);
      if (r.error) { toast(r.error); return; }
      renaming = null;
      listsChanged("Folder renamed.");
    } else if (act === "hide") {
      setHidden(state, kind, name, !infoOf(state, kind, name).hidden);
      listsChanged();
    } else if (act === "delete") {
      const n = managedRows(state, kind).flatMap((g) => g.rows).find((r) => r.name === name)?.uses ?? 0;
      const label = (kind === "tags" ? "#" : "+") + name;
      if (!(await ask(n ? `${label} will be taken off ${plural(n, "task")} on this phone. The tasks stay.` : `${label} will be removed from this phone.`, `Delete ${label}`, "Cancel", `Delete ${label}?`, "danger"))) return;
      const changed = deleteName(state, kind, name, nowSecs());
      listsChanged(`${label} deleted${changed ? ` from ${plural(changed, "task")}` : ""}.`);
    } else if (act === "folder-delete") {
      const f = infoStore(state).folders.find((x) => x.id === id);
      if (!f || !(await ask(`The folder ${f.name} is removed. Its tags and people stay.`, "Delete folder", "Cancel", `Delete folder ${f.name}?`, "danger"))) return;
      deleteFolder(state, id);
      listsChanged("Folder deleted.");
    }
  });
}
