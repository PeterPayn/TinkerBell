// Reminders.
import { planReminders, tapTarget } from "../reminders.js";
import { findTask } from "../task-edit.js";
import { openFocus } from "./focus.js";
import { allItems } from "./items.js";
import { runShortcut } from "./links.js";
import { LocalNotes, cap } from "./platform.js";
import { persist, state } from "./store.js";

let remindersTimer = 0, remindersBusy = Promise.resolve();

// PF8: reminders are raised by the phone itself. After every save (and at start) the plan is rebuilt:
// cancel what this app raised, schedule the new plan. The plan is pure (reminders.js).
export function queueReminders() {
  if (!LocalNotes) return;
  clearTimeout(remindersTimer);
  remindersTimer = setTimeout(() => { remindersBusy = remindersBusy.then(applyReminders).catch(() => {}); }, 1500);
}
async function applyReminders() {
  const now = Math.floor(Date.now() / 1000);
  const plan = planReminders(state.tasks, state.settings, now, allItems().filter((i) => i.brief && !i.done && !i.dropped).length);
  const pending = await LocalNotes.getPending();
  if (pending?.notifications?.length) await LocalNotes.cancel({ notifications: pending.notifications.map((n) => ({ id: n.id })) });
  if (!plan.length) return;
  let ok = (await LocalNotes.checkPermissions()).display === "granted";
  if (!ok && !state.settings.remindersAsked) {
    state.settings.remindersAsked = true;
    persist();
    ok = (await LocalNotes.requestPermissions()).display === "granted";
  }
  if (!ok) return;
  await LocalNotes.schedule({ notifications: plan.map((r) => ({ id: r.id, title: r.title, body: r.body, schedule: { at: new Date(r.at * 1000), allowWhileIdle: true }, extra: { key: r.key } })) });
}
function tapReminder(extra) {
  const t = tapTarget(extra);
  if (!t) return;
  if (t.brief) { runShortcut("tinkerbell-pocket://brief"); return; }
  if (findTask(state.tasks, t.kind + ":" + t.id)) openFocus(t.kind, t.id);
}

export function initNotifications() {
  if (LocalNotes && cap.nativeCallback) {
    cap.nativeCallback("LocalNotifications", "addListener", { eventName: "localNotificationActionPerformed" }, (e) => tapReminder(e?.notification?.extra));
    queueReminders();
    document.addEventListener("visibilitychange", () => { if (!document.hidden) queueReminders(); });
  }
}
