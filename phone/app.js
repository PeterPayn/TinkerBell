import { setStyle, styleChosen } from "./lists.js";
import { initAttachments1, initAttachments2 } from "./app/attachments.js";
import { initBatchPage } from "./app/batch-page.js";
import { initCapture } from "./app/capture.js";
import { initComposer } from "./app/composer.js";
import { ask } from "./app/feedback.js";
import { initFields } from "./app/fields.js";
import { initFilters } from "./app/filters.js";
import { initFocus1, initFocus2 } from "./app/focus.js";
import { applyWidgetQueue, pushWidgets } from "./app/home-widgets.js";
import { allItems, filter } from "./app/items.js";
import { briefView, initLayers } from "./app/layers.js";
import { initLinks } from "./app/links.js";
import { render } from "./app/list.js";
import { setKofi } from "./app/menu.js";
import { initNotifications } from "./app/notifications.js";
import { initPcActions } from "./app/pc-actions.js";
import { checkNewExe } from "./app/pc-version.js";
import { initReceive } from "./app/receive.js";
import { applyTheme, initSettings1, initSettings2 } from "./app/settings.js";
import { initSettingsLists } from "./app/settings-lists.js";
import { initShareIntake } from "./app/share-intake.js";
import { adoptLateRestore, openStore, persist, restored, restoring, saveIfChanged, state, storageBlocked } from "./app/store.js";
import { initSwipe } from "./app/swipe.js";
import { initTour, peekRow, startTour } from "./app/tour.js";
import { initWifiSync } from "./app/wifi-sync.js";

// TinkerBell Pocket. This file only starts the app, in a fixed order; the code is in app/.
const SHOW_KOFI = true; // false hides the Ko-fi link on About (store build)

await openStore();
filter.status = state.settings.start; // The list filter lives only in memory: every start shows the open entries again.
setKofi(SHOW_KOFI);

// First start: the welcome tour. An install that already has lines skips it (Help replays it).
// Decided only once the app copy is read: a slow copy must not show the tour to a user with lines.
function firstRun() {
  if (storageBlocked) return;
  const touring = !state.settings.toured && !allItems().length;
  if (!state.settings.toured) {
    state.settings.toured = true;
    persist();
  }
  if (touring) setTimeout(async () => {
    if (!styleChosen(state)) {
      // The first-start question (PF5): it only changes which controls show, never the data.
      const standalone = await ask("Standalone: you keep your tags, people and folders on this phone. PC companion: TinkerBell on the PC manages them and this phone shows them. You can switch any time in Settings; it only changes which controls you see, never your data.", "Standalone", "PC companion", "How will you use Pocket?");
      setStyle(state, standalone ? "standalone" : "companion");
      persist();
    }
    startTour();
  }, 400);
  else if (!state.settings.hinted) {
    setTimeout(() => {
      if (peekRow()) {
        state.settings.hinted = true;
        persist();
      }
    }, 900);
  }
}

initPcActions();
initFilters();
initComposer();
initTour();
initCapture();
initSwipe();
initReceive();
initFocus1();
initFields();
initFocus2();
initSettings1();
initSettingsLists();
initSettings2();
initLayers();

persist(); // saves migration only after the recovery copy; waits for a slow native copy
applyTheme();
render();
checkNewExe();
if (!restored) restoring.then(adoptLateRestore);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveIfChanged(); });
addEventListener("pagehide", saveIfChanged);
if (restored) firstRun();
else restoring.then(firstRun);
// Old versions installed a service worker that served stale files. Remove it once.
try {
  navigator.serviceWorker?.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
  caches?.keys().then((ks) => ks.forEach((k) => caches.delete(k)));
} catch {}

initBatchPage();
initAttachments1();
initShareIntake();
initAttachments2();
initNotifications();
initLinks();

// The daily brief prompt waits until storage is hydrated and other work is closed.
restoring.then(() => setTimeout(() => briefView.maybePrompt(), 600));
restoring.then(() => { void applyWidgetQueue().then(pushWidgets); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) void applyWidgetQueue(); });
setInterval(() => briefView.maybePrompt(), 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) briefView.maybePrompt(); });
window.addEventListener("focus", () => briefView.maybePrompt());
initWifiSync();
