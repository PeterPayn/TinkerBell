// App shortcuts, widget links, Back and Escape.
import { captureFocus } from "../shortcuts.js";
import { findTask } from "../task-edit.js";
import { shortcutOf } from "../views.js";
import { taskOfLink } from "../widgets.js";
import { els } from "./dom.js";
import { openFocus } from "./focus.js";
import { closeTop, layerEl } from "./layers.js";
import { showView } from "./menu.js";
import { cap, native } from "./platform.js";
import { state } from "./store.js";

// App-icon shortcuts, Quick capture widget and the Quick Settings tile share these links.
const focusCapture = captureFocus(els.field, native("Keyboard"));
export function runShortcut(url) {
  const taskKeyOfLink = taskOfLink(url); // a row of the Today widget
  if (taskKeyOfLink) {
    const [kind, ...rest] = taskKeyOfLink.split(":");
    const id = rest.join(":");
    if (findTask(state.tasks, taskKeyOfLink)) {
      for (const k of Object.keys(layerEl)) if (!layerEl[k].hidden && k !== "ask") layerEl[k].hidden = true;
      openFocus(kind, id);
    }
    return;
  }
  const action = shortcutOf(url);
  if (!action) return;
  for (const k of Object.keys(layerEl)) if (!layerEl[k].hidden && k !== "ask") layerEl[k].hidden = true;
  if (action === "new") { showView({ status: "open" }); focusCapture(); }
  else showView({ status: action });
}
const PocketShortcuts = native("PocketShortcuts");
const AppPlugin = native("App");

export function initLinks() {
  if (PocketShortcuts && cap.nativeCallback) {
    cap.nativeCallback("PocketShortcuts", "addListener", { eventName: "shortcut" }, (e) => runShortcut(e?.url));
    PocketShortcuts.takeLaunch().then((r) => runShortcut(r?.url)).catch(() => {});
  }
  if (AppPlugin && cap.nativeCallback) {
    cap.nativeCallback("App", "addListener", { eventName: "appUrlOpen" }, (e) => runShortcut(e?.url));
    cap.nativePromise?.("App", "getLaunchUrl", {}).then((r) => runShortcut(r?.url)).catch(() => {});
    // A backButton listener switches off the shell's own Back handling (web history, then quit).
    cap.nativeCallback("App", "addListener", { eventName: "backButton" }, () => {
      if (!closeTop()) AppPlugin.minimizeApp?.();
    });
  } else {
    document.addEventListener("keydown", (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target;
      if (t instanceof Element && (!t.isConnected || t.closest("#fc-text"))) return; // the task text editor handles its own Escape
      if (closeTop()) e.preventDefault();
    });
  }
}
