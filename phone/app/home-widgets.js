// Home-screen widgets.
import { editTask, findTask } from "../task-edit.js";
import { drainWidgetQueue, parseQueue, queueToApply, snapshotBody, widgetSnapshot } from "../widgets.js";
import { allItems } from "./items.js";
import { render } from "./list.js";
import { queueReminders } from "./notifications.js";
import { WidgetBridge } from "./platform.js";
import { nativeSave, persist, restored, state } from "./store.js";
import { toggleLaptop, toggleOwn } from "./task-actions.js";

// WG2: the widgets show a small snapshot (today list, brief count) the page writes after every change.
let lastWidgetBody = "", widgetSave = Promise.resolve(), widgetQueueBusy = false;
export function pushWidgets() {
  if (!WidgetBridge) return;
  try {
    const snap = widgetSnapshot(allItems());
    const body = snapshotBody(snap);
    if (body === lastWidgetBody) return;
    lastWidgetBody = body;
    widgetSave = widgetSave.catch(() => {}).then(() => WidgetBridge.save({ json: JSON.stringify(snap) }));
    void widgetSave.catch(() => { lastWidgetBody = ""; });
  } catch { /* the widgets are optional: never break a save */ }
}
// Ticks made in the Today widget wait in a queue; apply them when the page starts or comes back.
export async function applyWidgetQueue() {
  if (!WidgetBridge || !restored || widgetQueueBusy) return;
  widgetQueueBusy = true;
  try {
    if (WidgetBridge.ackQueue) {
      const count = await drainWidgetQueue(WidgetBridge, (key) => {
        const task = findTask(state.tasks, key);
        if (task && !task.deleted_at && !task.archived_at && task.status !== "done") Object.assign(task, editTask(task, { status: "done" }));
      }, async () => {
        if (!persist({ quiet: true })) throw Error("Save failed");
        await nativeSave;
      });
      if (count) { render(); queueReminders(); pushWidgets(); }
      return;
    }
    const queue = parseQueue((await WidgetBridge.takeQueue())?.json);
    const keys = queueToApply(queue, (key) => allItems().some((it) => it.kind + ":" + it.id === key && !it.done && !it.dropped));
    for (const key of keys) {
      const [kind, ...rest] = key.split(":");
      const id = rest.join(":");
      if (kind === "own") toggleOwn(id); else toggleLaptop(id);
    }
  } catch { /* retain the iOS queue after a failed save */ }
  finally { widgetQueueBusy = false; }
}
