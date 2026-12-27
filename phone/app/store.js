// The one store: the saved state, and the only code that loads and saves it. Modules read `state`, change it,
// then call persist() (or update()); the safety net saves a missed change when the app goes to the background.
import { usable } from "../compose.js";
import { STYLES } from "../lists.js";
import { REMINDER_DEFAULTS, clockKnown } from "../reminders.js";
import { taskViews } from "../task-views.js";
import { mergeLateTasks, nativeWriter, readDocument, restoreNativeCopy } from "../tasks.js";
import { sortKnown } from "../views.js";
import { els } from "./dom.js";
import { toast } from "./feedback.js";
import { pushWidgets } from "./home-widgets.js";
import { render } from "./list.js";
import { queueReminders } from "./notifications.js";
import { Prefs } from "./platform.js";

// Tasks are structured records in state.tasks (PF1). The old screen and QR
// collections are views onto those records, never separate saved copies.
export const KEY = "pocketspark.v1";
// Start-up never waits more than 1.5 s for the app copy. Until it has been read, nothing is saved:
// an empty start (web storage cleared) must never overwrite the app copy (hydration race).
let nativeRestoreError = null;
export let restoring;
export let restored;
export let storageBlocked = false;
let saveWaiting = false; // a save was asked for before the app copy was read
export let state;
// What the last save wrote (without its time): the background save only writes real changes.
const body = () => JSON.stringify({ ...state, savedAt: 0 });
let lastBody;
let initialDocument;

/** Reads the saved tasks. Must finish before any other module is started. */
export async function openStore() {
  restoring = restoreFromPrefs();
  restored = await Promise.race([restoring.then(() => true), new Promise((r) => setTimeout(r, 1500, false))]);
  try { if (nativeRestoreError) throw nativeRestoreError; state = load(); }
  catch (error) {
    showOpenError(error);
    throw error; // Never replace an unreadable saved document with an empty list.
  }
  lastBody = body();
  initialDocument = JSON.parse(JSON.stringify(state));
}
function showOpenError(error) {
  els.empty.textContent = "Could not open saved tasks. Your saved data has been kept. " + error.message;
  els.empty.hidden = false;
  els.field.disabled = true;
  els.save.disabled = true;
}
/** Replaces the whole state (restoring a backup) and saves it. False when the save failed. */
export function replaceState(data) {
  state = load(data);
  return persist();
}
/** Changes the state and saves it. */
export function update(change) {
  change(state);
  return persist();
}
// Safety net: a change whose own save was missed is still kept when the app goes to the background.
export const saveIfChanged = () => { if (body() !== lastBody) persist(); };

const DEFAULT_SETTINGS = { sort: "default", theme: "dark", celebrate: true, vibrate: true, start: "open", hinted: false, toured: false };
const cleanNames = (a) => (Array.isArray(a) ? [...new Set(a.filter(usable))] : []);

function load(o = readDocument(localStorage)) {
  const l = o.laptop;
  const laptop = { ...l, tags: Array.isArray(l?.tags) ? l.tags : [],
    persons: Array.isArray(l?.persons) ? l.persons : [],
    dbId: typeof l?.dbId === "string" ? l.dbId : null };
  const st = o?.settings ?? {};
  const settings = {
    ...st,
    theme: ["system", "dark", "light"].includes(st.theme) ? st.theme : DEFAULT_SETTINGS.theme,
    celebrate: st.celebrate !== false,
    vibrate: st.vibrate !== false,
    start: ["open", "waiting", "done", "all"].includes(st.start) ? st.start : DEFAULT_SETTINGS.start,
    hinted: st.hinted === true,
    toured: st.toured === true,
    sort: sortKnown(st.sort) ? st.sort : "default",
    reminders: st.reminders !== false,
    workdaysOnly: st.workdaysOnly === true,
    dueAt: clockKnown(st.dueAt) && st.dueAt ? st.dueAt : REMINDER_DEFAULTS.dueAt,
    briefAt: clockKnown(st.briefAt) ? (st.briefAt ?? "") : "",
    remindersAsked: st.remindersAsked === true,
    style: STYLES.includes(st.style) ? st.style : null,
  };
  return taskViews({
    ...o,
    settings,
    sent: Array.isArray(o?.sent) ? o.sent : [],
    sentWhat: typeof o?.sentWhat === "string" ? o.sentWhat : "",
    knownExe: typeof o?.knownExe === "string" ? o.knownExe : "",
    hintedApp: typeof o?.hintedApp === "string" ? o.hintedApp : "",
    sentAt: o?.sentAt && typeof o.sentAt === "object" ? o.sentAt : {},
    sentTasks: Array.isArray(o?.sentTasks) ? o.sentTasks : [],
    wins: o?.wins && typeof o.wins === "object" ? o.wins : {},
    laptop,
    // Tags and people kept on for new lines (also after a restart), and names made on the phone.
    compose: { tags: cleanNames(o?.compose?.tags), persons: cleanNames(o?.compose?.persons), private: o?.compose?.private === true },
    mine: { tags: cleanNames(o?.mine?.tags), persons: cleanNames(o?.mine?.persons) },
    // LLM batch duplicate keys (key -> line id): a second paste of the same answer adds nothing.
    batchKeys: Object.fromEntries(Object.entries(o?.batchKeys ?? {}).filter(([, id]) => typeof id === "string")),
    // The last few batches (newest last), for "Undo last batch" once the toast is gone: [{ at: epoch ms, ids: line ids }].
    batchLog: (Array.isArray(o?.batchLog) ? o.batchLog : []).filter((b) => b && typeof b.at === "number" && Array.isArray(b.ids)).map((b) => ({ at: b.at, ids: b.ids.filter((id) => typeof id === "string") })),
    // Entries sent on with "Reviewed, next" in the brief: "kind:id" -> when (secs).
    briefSeen: o.briefSeen ?? {},
  });
}

// The app copy (Preferences) is the safe one; web storage stays the fast, synchronous copy.
// At start the newer of the two (by savedAt) wins; an old install moves its data over on the first save.
// Returns true when the app copy replaced web storage.
async function restoreFromPrefs() {
  try { return await restoreNativeCopy(Prefs, localStorage); }
  catch (error) { nativeRestoreError = error; return false; }
}

// The app copy came after the start: take it, keep lines typed meanwhile, then save what waited.
export function adoptLateRestore(adopted) {
  restored = true;
  if (adopted || nativeRestoreError) {
    try {
      if (nativeRestoreError) throw nativeRestoreError;
      state = load(mergeLateTasks(initialDocument, JSON.parse(JSON.stringify(state)), readDocument(localStorage)));
    }
    catch (error) {
      storageBlocked = true;
      showOpenError(error);
      return;
    }
    render();
  }
  if (adopted || saveWaiting) persist();
}

const writeNative = nativeWriter(Prefs, localStorage);

export let nativeSave = Promise.resolve();
export function persist(options) {
  if (storageBlocked) return false;
  if (!restored) {
    saveWaiting = true;
    return true;
  }
  try {
    const json = JSON.stringify({ ...state, savedAt: Date.now() });
    localStorage.setItem(KEY, json);
    lastBody = body();
    navigator.storage?.persist?.();
    nativeSave = writeNative(json);
    void nativeSave.catch(() => {}); // recovery first, ordered native saves; web copy is already safe
    if (!options?.quiet) { queueReminders(); pushWidgets(); }
    return true;
  } catch {
    toast("Could not save on this phone. Storage may be full or blocked. What you typed is still on screen.");
    return false;
  }
}
