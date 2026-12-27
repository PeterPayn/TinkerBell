import { createBriefView } from "./brief-view.js";
import { taskBrief } from "./brief.js";
import { findTask, taskKey, editTask, titlePatch, dateSeconds, nextDate, advanceRepeats, calendarFile } from "./task-edit.js";
import qrcode from "./qr.js";
import { readDocument, nativeWriter, mergeLateTasks, restoreNativeCopy } from "./tasks.js";
import { taskViews } from "./task-views.js";
import { encodeSync, encodeMessage, FrameCollector } from "./frames.js";
import * as sync from "./sync.js";
import { phoneIconSvg } from "./phone-icon.js";
import { runFile, fileSummary } from "./syncfile.js";
import * as wifi from "./wifi.js";
import { SNOOZE_CHOICES, snoozeUntil, dueLabel, inToday, shownWhen, briefRank } from "./snooze.js";
import { batchPrompt, fixPrompt, readBatch as readPaste, batchLines } from "./batch.js";
import { taskName, usable, isTopic, systemWord, namesIn, withTokens, dueWord, dueOfText, localToday, fallbackColor, completedNames, selectedNames, bareText, retext, planBack } from "./compose.js";

import { moveTiles, captureCard, finishMs } from "./motion.js";
import { topLayer } from "./back.js";
import { STYLES, styleOf, styleChosen, canManage, setStyle, infoStore, infoOf, managedRows, renameName, deleteName, setHidden, setColor, setFolder, addFolder, renameFolder, deleteFolder } from "./lists.js";
import { sharedOf, newTaskOf, appendNotes, summaryOf } from "./share.js";
import { attachmentRecord, addAttachment, removeAttachment, restoreAttachment, kindOf, canPreview, noteOf, isLarge, humanSize, sweepPlan, DIR as ATT_DIR } from "./attach.js";
import { planReminders, tapTarget, clockKnown, REMINDER_DEFAULTS } from "./reminders.js";
import { makeBackup, readBackup, backupName } from "./backup.js";
import { SORTS, sortKnown, sortItems, endOfDayPlan, markCelebrated, dayName, shortcutOf } from "./views.js";
import { captureFocus } from "./shortcuts.js";
import { widgetSnapshot, snapshotBody, taskOfLink, parseQueue, queueToApply, drainWidgetQueue } from "./widgets.js";
import { MODAL_LAYERS, modalPlan, tabTarget, firstFocus, shouldRestore } from "./overlay.js";

const KEY = "pocketspark.v1";
const $ = (id) => document.getElementById(id);
const els = {
  list: $("list"), empty: $("empty"), form: $("form"), field: $("field"), save: $("save"),
  label: $("mode-label"), cancel: $("cancel-edit"), send: $("send"), clearSent: $("clear-sent"),
  toast: $("toast"), sheet: $("sheet"), qr: $("qr"), qrCount: $("qr-count"), qrInfo: $("qr-info"),
  done: $("done"), closeSheet: $("close-sheet"), syncStatus: $("sync-status"), hint: $("sync-hint"), hintText: $("sync-hint-text"), hintClose: $("sync-hint-close"),
  get: $("get"), suggest: $("suggest"),
  fMore: $("f-more"), scope: $("scope"), scopeWrap: $("scope-wrap"), fSheet: $("filter-sheet"),
  fSource: $("f-source"), fTag: $("f-tag"), fDue: $("f-due"), fImp: $("f-imp"), search: $("search"),
  actSheet: $("act-sheet"), actTitle: $("act-title"), actBody: $("act-body"), actClose: $("act-close"), fClear: $("f-clear"), fClose: $("f-close"),
  scan: $("scan"), scanVideo: $("scan-video"), scanCanvas: $("scan-canvas"), scanBar: $("scan-bar").firstElementChild,
  scanInfo: $("scan-info"), scanClose: $("scan-close"),
  ask: $("ask"), askHead: $("ask-head"), askText: $("ask-text"), askYes: $("ask-yes"), askNo: $("ask-no"),
  menuBtn: $("menu-btn"), drawer: $("drawer"), drawerBody: $("drawer-body"),
  help: $("help"), helpClose: $("help-close"), about: $("about"), aboutClose: $("about-close"), aboutVersion: $("about-version"),
  focus: $("focus"), fcBack: $("fc-back"), fcSource: $("fc-source"), fcText: $("fc-text"), fcMeta: $("fc-meta"), fcKeep: $("fc-keep"),
  fcStatus: $("fc-status"), fcEdit: $("fc-edit"), fcImp: $("fc-imp"), fcMore: $("fc-more"), fcDelete: $("fc-delete"), fcNext: $("fc-next"),
  fcRestore: $("fc-restore"), fcAtts: $("fc-atts"), fcAttAdd: $("fc-att-add"), fcAttPhoto: $("fc-att-photo"), fcAttFile: $("fc-att-file"), fcAttCam: $("fc-att-cam"), fcAttNote: $("fc-att-note"), stStyle: $("st-style"), stStyleNote: $("st-style-note"), stListsWrap: $("st-lists-wrap"), stLists: $("st-lists"), stFolderForm: $("st-folderform"), stFolder: $("st-folder"),
  settings: $("settings"), stBack: $("st-back"), stTheme: $("st-theme"), stAbout: $("st-about"), aboutCoffee: $("about-coffee"), stCelebrate: $("st-celebrate"), stVibrate: $("st-vibrate"),
  stBatch: $("st-batch"), batch: $("batch"), bBack: $("b-back"), bWish: $("b-wish"), bCopy: $("b-copy"), bPaste: $("b-paste"),
  bTags: $("b-tags"), bPeople: $("b-people"), bSmart: $("b-smart"), bDue: $("b-due"), bInfo: $("b-info"), bAdd: $("b-add"),
  bProblemsBtn: $("b-problems-btn"), bProblems: $("b-problems"), bProblemsList: $("b-problems-list"), bFix: $("b-fix"), bUndo: $("b-undo"), bClear: $("b-clear"),
  stStart: $("st-start"), stDroppedInfo: $("st-dropped-info"), stClearDropped: $("st-clear-dropped"), stBackup: $("st-backup"), stRemind: $("st-remind"), stWorkdays: $("st-workdays"), stDueAt: $("st-dueat"), stBriefAt: $("st-briefat"), stRemindNote: $("st-remind-note"), stRestore: $("st-restore"), stRestoreFile: $("st-restore-file"), stSyncCode: $("st-synccode"), stSyncFile: $("st-syncfile"), stSyncNew: $("st-syncnew"), stSyncPick: $("st-syncfile-pick"),
  fcRow1: $("fc-row1"), fcRow2: $("fc-row2"), fcTags: $("fc-tags"), fcTagForm: $("fc-tagform"), fcTag: $("fc-tag"), fcNote: $("fc-note"),
};

// Tasks are structured records in state.tasks (PF1). The old screen and QR
// collections below are views onto those records, never separate saved copies.
const SHOW_KOFI = true; // false hides the Ko-fi link on About (store build)
const DEFAULT_SETTINGS = { sort: "default", theme: "dark", celebrate: true, vibrate: true, start: "open", hinted: false, toured: false };
const cleanNames = (a) => (Array.isArray(a) ? [...new Set(a.filter(usable))] : []);
// Native helpers of the app shells (Capacitor). In a plain browser they are null and the web fallback runs.
const cap = window.Capacitor;
// No bundler here, so no @capacitor/core registerPlugin: build the proxy from the headers the shell injects
// (iOS only injects headers; Android also exports Capacitor.Plugins.<name>).
function native(name) {
  if (!cap?.isNativePlatform?.() || !cap.nativePromise) return null;
  const h = cap.PluginHeaders?.find((p) => p.name === name);
  if (!h) return cap.Plugins?.[name] ?? null;
  return Object.fromEntries(h.methods.map((m) => [m.name, (o = {}) => cap.nativePromise(name, m.name, o)]));
}
const Prefs = native("Preferences"); // app storage: iOS may clear web storage when the phone is nearly full
const Files = native("Filesystem"), ShareSheet = native("Share");
const ShareTarget = native("ShareTarget"); // AT2b: what other apps shared to Pocket (Android only)
const WidgetBridge = native("WidgetBridge"); // home-screen widgets; persist() feeds the native snapshot
const LocalNotes = native("LocalNotifications"); // PF8 reminders; declared early because persist() queues them
let remindersTimer = 0, remindersBusy = Promise.resolve();
const Haptics = native("Haptics"); // iPhone has no navigator.vibrate
const StatusBar = native("StatusBar");
// Start-up never waits more than 1.5 s for the app copy. Until it has been read, nothing is saved:
// an empty start (web storage cleared) must never overwrite the app copy (hydration race).
let nativeRestoreError = null;
const restoring = restoreFromPrefs();
let restored = await Promise.race([restoring.then(() => true), new Promise((r) => setTimeout(r, 1500, false))]);
let storageBlocked = false;
let saveWaiting = false; // a save was asked for before the app copy was read
let state;
let briefView;
try { if (nativeRestoreError) throw nativeRestoreError; state = load(); }
catch (error) {
  els.empty.textContent = "Could not open saved tasks. Your saved data has been kept. " + error.message;
  els.empty.hidden = false;
  els.field.disabled = true;
  els.save.disabled = true;
  throw error; // Never replace an unreadable saved document with an empty list.
}
// What the last save wrote (without its time): the background save only writes real changes.
const body = () => JSON.stringify({ ...state, savedAt: 0 });
let lastBody = body();
const initialDocument = JSON.parse(JSON.stringify(state));
let editingId = null;
let editingLap = null; // id (as text) of the laptop entry whose task line is being rewritten
let editFrom = ""; // the text an edit started from: Back cancels only an unchanged edit
// The list filter lives only in memory: every start shows the open entries again.
const filter = { status: state.settings.start, source: "all", tag: "", person: "", due: false, imp: false, q: "" };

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
function adoptLateRestore(adopted) {
  restored = true;
  if (adopted || nativeRestoreError) {
    try {
      if (nativeRestoreError) throw nativeRestoreError;
      state = load(mergeLateTasks(initialDocument, JSON.parse(JSON.stringify(state)), readDocument(localStorage)));
    }
    catch (error) {
      storageBlocked = true;
      els.empty.textContent = "Could not open saved tasks. Your saved data has been kept. " + error.message;
      els.empty.hidden = false;
      els.field.disabled = true;
      els.save.disabled = true;
      return;
    }
    render();
  }
  if (adopted || saveWaiting) persist();
}

const writeNative = nativeWriter(Prefs, localStorage);

let nativeSave = Promise.resolve();
function persist(options) {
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

// WG2: the widgets show a small snapshot (today list, brief count) the page writes after every change.
let lastWidgetBody = "", widgetSave = Promise.resolve(), widgetQueueBusy = false;
function pushWidgets() {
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
async function applyWidgetQueue() {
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

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => (b % 36).toString(36)).join("");
const clean = (t) => t.replace(/[\t\r\n]+/g, " ").trim();
const plural = (n, w, many = w + "s") => `${n} ${n === 1 ? w : many}`;
const brief = taskName; // a short name of a task for feedback toasts

// ---- toast with optional action
// The fade time lives in style.css (--fade); code that waits for a fade reads it from there.
const FADE_MS = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--fade")) || 200;

let toastTimer;
let toastClear;
function toast(message, action) {
  clearTimeout(toastTimer);
  clearTimeout(toastClear);
  els.toast.replaceChildren(document.createTextNode(message));
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "link";
    b.textContent = action.label;
    b.onclick = () => { action.run(); hideToast(); };
    els.toast.append(b);
  }
  els.toast.classList.add("on");
  toastTimer = setTimeout(hideToast, 6000);
}
// The toast fades out first; its content goes only after that.
function hideToast() {
  clearTimeout(toastTimer);
  els.toast.classList.remove("on");
  clearTimeout(toastClear);
  toastClear = setTimeout(() => els.toast.replaceChildren(), FADE_MS + 50);
}

// ---- offline update hint (no network): the build carries the newest PC version known then.
// It is only remembered. When data arrives from the PC, the PC's own version is compared with it (updateHint).
// The sync hands it to the PC, which tells once per PC + app version when its own is older.
let appVersion = "";
function newerVersion(a, b) {
  const p = (v) => String(v || "").split(".").map((x) => Number(x) || 0);
  const x = p(a), y = p(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
function checkNewExe() {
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
function updateHint(pc) {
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

// ---- confirm popup (no browser dialogs)
function ask(text, yesLabel, noLabel = "Cancel", head = "", tone = "") {
  return new Promise((resolve) => {
    els.askHead.textContent = head;
    els.askHead.hidden = !head;
    els.askHead.className = tone || "title";
    els.askYes.classList.toggle("danger-act", tone === "danger"); // a heavier outline and a "!" mark: not colour alone
    els.askText.textContent = text;
    els.askText.style.whiteSpace = "pre-line";
    els.askYes.textContent = yesLabel;
    els.askNo.textContent = noLabel;
    els.askNo.hidden = noLabel === ""; // a plain message has one button
    els.ask.hidden = false;
    const end = (v) => { els.ask.hidden = true; els.askNo.hidden = false; els.askYes.classList.remove("danger-act"); els.askYes.onclick = els.askNo.onclick = null; resolve(v); };
    els.askYes.onclick = () => end(true);
    els.askNo.onclick = () => end(false);
  });
}

// ---- #tag and +person words shown as coloured pills, in the colour the PC sent (same look as TinkerBell: tags filled, people outlined)
function nameColor(mark, name) {
  const key = name.toLowerCase();
  const mine = infoOf(state, mark === "#" ? "tags" : "persons", name).color;
  if (mine) return mine;
  const hit = (mark === "#" ? state.laptop.tags : state.laptop.persons).find((n) => String(n.name ?? n).toLowerCase() === key);
  return hit?.color || fallbackColor(name);
}
// `bang`: Important shows as the big "!" in front of the text (as in TinkerBell), so its #important word is left out.
function richText(text, bang = false, scoped = false) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/(^|\s)([#+])([^\s#+]+)/g)) {
    const start = m.index + m[1].length;
    if (start > last) out.push(text.slice(last, start));
    const [word, mark, name] = [m[2] + m[3], m[2], m[3]];
    if (bang && mark === "#" && /^important$/i.test(name)) {
      last = start + word.length;
      continue;
    }
    // In a tag or person view, that tag or person is not repeated on every row.
    if (scoped && ((mark === "#" && name.toLowerCase() === filter.tag) || (mark === "+" && name.toLowerCase() === filter.person))) {
      last = start + word.length;
      continue;
    }
    const span = document.createElement("span");
    span.textContent = mark === "#" && /^(due:|important$|private$)/i.test(name) ? word : name; // chips show names, not # and +
    const special = mark === "#" && /^(due:|important$|private$)/i.test(name);
    span.className = "tok" + (mark === "+" ? " person" : "") + (special ? " meta" : "");
    const color = special ? null : nameColor(mark, name);
    if (color) span.style.setProperty("--c", color);
    out.push(span);
    last = start + word.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

// ---- list: phone-made lines and entries from the laptop, one list
const lingering = new Set();
function linger(key) {
  lingering.add(key);
  setTimeout(() => { lingering.delete(key); render(); }, 1600);
}

const lineAt = (l) => l.at || l.created;
const lineState = (l) => (l.drop ? "dropped" : l.done ? "done" : l.waiting ? "waiting" : "open");
const lineNote = (l) => state.notes["own:" + l.id] || "";
// Phone lines the laptop has not heard yet, or that changed since it last confirmed them (dropped lines included).
const sendable = () => state.lines.filter((l) => l.synced === undefined || lineAt(l) > l.synced);

// Laptop tasks as the phone has them now, and which of them differ from what the laptop last agreed to.
const lapState = (e) => (e.done ? "done" : e.status);
const lapNote = (e) => state.notes["laptop:" + e.id] || "";
const lapSnap = (e) => ({ text: e.text, state: lapState(e), important: e.important, snooze: e.snooze || null, note: lapNote(e) });
function lapChanged(e) {
  const s = lapSnap(e);
  const b = e.base;
  return s.text !== b.text || s.state !== b.status || s.important !== b.important || s.snooze !== (b.snooze || null) || s.note !== (b.note || "");
}
const lapTasks = () => state.laptop.entries.filter(lapChanged).map((e) => ({ id: e.id, base: e.mod || 0, at: e.at || Date.now(), ...lapSnap(e) }));

const isImportant = (text) => /(^|\s)#important(\s|$)/i.test(text);
function tagsOf(text) {
  const out = [];
  for (const m of text.matchAll(/(^|\s)#([^\s#+]+)/g)) {
    const n = m[2].toLowerCase();
    if (!n.includes(":") && !systemWord(n) && !out.includes(n)) out.push(n);
  }
  return out;
}

function endOfToday() {
  const d = new Date();
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

// The due day of a phone line: the end of that day, so it only turns overdue after the day is over.
function dueWhen(line) {
  const iso = state.tasks.find((t) => t.origin === "phone" && t.id === line.id)?.due_date;
  if (!iso) return null;
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(new Date(y, m - 1, d, 23, 59, 0).getTime() / 1000);
}

function allItems() {
  const now = Math.floor(Date.now() / 1000);
  const todayEnd = Math.floor(endOfToday() / 1000);
  const tasks = new Map(state.tasks.map((t) => [taskKey(t), t]));
  const briefOf = (kind, id, closed) => {
    const key = kind + ":" + id;
    const task = tasks.get(key);
    return closed || !task ? null : taskBrief(task, state.briefSeen, now, focusKey === key);
  };
  return state.tasks.filter((t) => t.archived_at === null).map((t) => {
    const kind = t.origin === 'phone' ? 'own' : 'laptop';
    const parts = {due:t.follow_up_at ?? (t.due_date ? dateSeconds(t.due_date) : null), snooze:t.snooze_until, never:t.snooze_never, timing:t.timing_at};
    const done = t.status === 'done', dropped = t.deleted_at !== null;
    return {created:t.created_at,kind,id:String(t.id),text:kind === 'own' ? t.raw_text : t.text,tags:t.tags,persons:t.persons,done,dropped,waiting:t.status === 'waiting',important:t.important,
      when:shownWhen(parts,now),today:inToday(parts,now,todayEnd),
      brief:briefOf(kind,t.id,done || dropped),private:Boolean(t.private)};
  });
}

function passes(it) {
  // Open shows the open and the waiting entries; Waiting only the waiting ones.
  // A row just finished (done or dropped) stays a moment, so the tick is seen and can be undone.
  const finished = it.done || it.dropped;
  const stay = lingering.has(it.kind + ":" + it.id);
  if (filter.status === "brief" && !(it.brief !== null || (finished && stay))) return false;
  if (filter.status === "today" && !((it.today && !finished) || (finished && stay))) return false;
  if (filter.status === "open" && finished && !stay) return false;
  if (filter.status === "waiting" && !(it.waiting && (!finished || stay))) return false;
  if (filter.status === "done" && !(it.done && !it.dropped)) return false;
  if (filter.status === "dropped" && !it.dropped) return false;
  if (filter.q && !it.text.toLowerCase().includes(filter.q)) return false;
  if (filter.imp && !it.important) return false;
  if (filter.source === "phone" && it.kind !== "own") return false;
  if (filter.source === "laptop" && it.kind !== "laptop") return false;
  if (filter.tag && !it.tags.some((n)=>n.toLowerCase()===filter.tag.toLowerCase())) return false;
  if (filter.person && !it.persons.some((n)=>n.toLowerCase()===filter.person.toLowerCase())) return false;
  if (filter.due && !it.today) return false;
  return true;
}

function personsOf(text) {
  const out = [];
  for (const m of text.matchAll(/(^|\s)\+([^\s#+]+)/g)) { const n = m[2].toLowerCase(); if (!out.includes(n)) out.push(n); }
  return out;
}
// Adding while a tag or person is in view puts the line into that view (it carries the tag or person).
function scopeAdd(kind, names) {
  const k = kind === "tags" ? filter.tag : filter.person;
  if (!k) return names;
  const pool = poolOf(kind, true);
  const canon = pool.find((n) => n.toLowerCase() === k) ?? k;
  return names.some((n) => n.toLowerCase() === k) ? names : [...names, canon];
}
function filterActive() { return filter.source !== "all" || filter.due || filter.imp; } // the tag and person are shown in the scope row

// Updates the list in place: kept rows are patched (so their colours fade), new rows fade in,
// removed rows fade out and then close their space.
let firstRender = true;
let captureTop = []; // transient capture order; view/filter changes restore normal ordering
function patchRow(old, fresh) {
  for (const c of ["done", "dropped", "editing"]) old.classList.toggle(c, fresh.classList.contains(c));
  for (const sel of [".dot", ".imp", ".when"]) {
    const o = old.querySelector(sel);
    const n = fresh.querySelector(sel);
    const changed = o.textContent !== n.textContent;
    o.className = n.className;
    o.textContent = n.textContent;
    if (changed && sel === ".when") { o.classList.remove("flash"); void o.offsetWidth; o.classList.add("flash"); }
  }
  old.querySelector(".box").textContent = fresh.querySelector(".box").textContent;
  const ot = old.querySelector(".text");
  const nt = fresh.querySelector(".text");
  if (ot.innerHTML !== nt.innerHTML) ot.replaceChildren(...nt.childNodes);
}

function leave(li) {
  li.style.height = li.offsetHeight + "px"; // a fixed height lets the space close smoothly
  void li.offsetHeight;
  li.classList.add("leaving");
  setTimeout(() => li.remove(), FADE_MS * 2 + 60);
}

function syncList(rows) {
  const before = new Map([...els.list.children].map((li) => [li, li.getBoundingClientRect()]));
  const prev = new Map();
  for (const li of els.list.children) if (!li.classList.contains("leaving")) prev.set(li.dataset.key, li);
  const keep = new Set();
  const ordered = rows.map((fresh) => {
    const key = fresh.dataset.key;
    keep.add(key);
    const old = prev.get(key);
    if (!old) {
      if (!firstRender) fresh.classList.add("entering");
      return fresh;
    }
    patchRow(old, fresh);
    return old;
  });
  for (const [key, li] of prev) if (!keep.has(key)) leave(li);
  let cur = els.list.firstElementChild;
  for (const li of ordered) {
    while (cur && cur.classList.contains("leaving")) cur = cur.nextElementSibling;
    if (cur === li) cur = cur.nextElementSibling;
    else els.list.insertBefore(li, cur);
  }
  moveTiles(before);
  firstRender = false;
}

function render() {
  if (editingLap && !state.laptop.entries.some((e) => String(e.id) === editingLap)) { editingLap = null; els.field.value = ""; }
  const sent = new Set(state.sent);
  const now = Math.floor(Date.now() / 1000);
  const items = allItems();
  const shown = sortItems(items.filter((it) => captureTop.includes(it.kind + ":" + it.id) || passes(it)), filter.status === "brief" ? "default" : state.settings.sort);
  // Open entries first, ticked ones below (only matters for "All").
  const rank = (x) => Number((x.done || x.dropped) && !lingering.has(x.kind + ":" + x.id)); // a row that just finished keeps its place
  shown.sort((x, y) => {
    const a = captureTop.indexOf(x.kind + ":" + x.id), b = captureTop.indexOf(y.kind + ":" + y.id);
    return a >= 0 || b >= 0 ? (a < 0 ? Infinity : a) - (b < 0 ? Infinity : b) : rank(x) - rank(y);
  });
  // The brief lists what needs you today first, then what is coming up, then what has been sitting untouched.
  if (filter.status === "brief") shown.sort((x, y) => (x.brief === null ? 9 : briefRank(x.brief)) - (y.brief === null ? 9 : briefRank(y.brief)));
  const rows = shown.map((it) => {
      const li = document.createElement("li");
      li.dataset.kind = it.kind;
      li.dataset.id = it.id;
      li.dataset.key = it.kind + ":" + it.id;
      const editingThis = (it.kind === "own" && it.id === editingId) || (it.kind === "laptop" && it.id === editingLap);
      li.className = (it.done ? "done " : "") + (it.dropped ? "dropped " : "") + (editingThis ? "editing" : "");
      // Status dot: none while Open (the slot stays), blue Waiting, green Done, grey Dropped.
      const dot = document.createElement("span");
      dot.className = "dot" + (it.dropped ? " dropped" : it.done ? " done" : it.waiting ? " waiting" : "");
      const box = document.createElement("span");
      box.className = "box";
      box.textContent = it.done ? "✓" : "";
      const text = document.createElement("span");
      text.className = "text";
      // Important: a big "!" between the box and the text, in the gap the row already has (no width of its own).
      const imp = document.createElement("span");
      imp.className = "imp" + (it.important ? " on" : "");
      imp.textContent = it.important ? "!" : "";
      if (it.important) imp.setAttribute("aria-label", "Important");
      text.append(...richText(it.text, true, true));
      if (popId && it.kind === "own" && it.id === popId) {
        for (const t of text.querySelectorAll(".tok")) {
          t.classList.add("pop");
          t.addEventListener("animationend", () => t.classList.remove("pop"), { once: true });
        }
      }
      // A small line under the text only when there is something to say: where a PC task comes from, sent, a note.
      const briefLabel = filter.status === "brief" && it.brief !== null ? ["Needs you today", "Coming up", "Untouched", "Added today"][it.brief] : "";
      const info = [briefLabel, it.kind === "laptop" ? "PC" : sent.has(it.id) ? "sent" : "", state.notes[it.kind + ":" + it.id] ? "description" : ""].filter(Boolean).join(" · ");
      if (info) {
        const meta = document.createElement("span");
        meta.className = "time";
        meta.textContent = info;
        text.append(meta);
      }
      const due = dueLabel(it.when, now);
      const when = document.createElement("span");
      when.className = "when" + (due.late && !it.done ? " late" : "");
      when.textContent = it.done ? "" : due.text;
      const mark = pcPartner() ? markFor(it) : undefined;
      if (mark !== undefined) li.append(dot, box, imp, mark, text, when); else li.append(dot, box, imp, text, when);
      if (it.kind === "laptop") {
        const more = document.createElement("button");
        more.type = "button";
        more.className = "more";
        more.textContent = "⋯";
        more.setAttribute("aria-label", "Waiting, important, snooze");
        li.append(more);
      }
      return li;
  });
  syncList(rows);
  renderScope(items);
  els.fMore.classList.toggle("active", filterActive());
  els.empty.hidden = shown.length > 0;
  els.empty.textContent = items.length === 0
    ? "Nothing here. Type a line below, or tap Get from PC."
    : "Nothing matches this filter.";
  const toSend = sendable().length + lapTasks().length;
  // A PC that speaks the sync message is always worth a Send: every transfer is complete on its own and tells it what we hold.
  els.send.disabled = toSend === 0 && !pcPartner();
  els.send.textContent = toSend && !pcPartner() ? `Send to PC (${toSend})` : "Send to PC";
  const pendingSent = state.lines.filter((l) => sent.has(l.id)).length + state.sentTasks.filter((t) => state.laptop.entries.some((e) => e.id === t.id)).length;
  // One chip above the input line: "Sent: did it work?" while lines wait for confirmation, else "Undo send" while confirmed lines can come back.
  const dropped = state.dropped.length;
  els.clearSent.disabled = pendingSent === 0 && dropped === 0;
  els.clearSent.textContent = pendingSent ? `Sent (${pendingSent}): did it work?` : dropped ? `Undo send (${dropped})` : "Nothing sent";
  const editing = editingId || editingLap;
  els.label.textContent = editingLap ? "Editing a task" : "Editing a line";
  els.label.parentElement.hidden = !editing; // the "New line" caption is gone; the row shows only while editing
  els.cancel.disabled = !editing;
  els.save.textContent = editing ? "Save" : "Add";
  if (focusKey) renderFocus();
}

// Tick or untick. A change after sending means the laptop has to hear it again.
function toggleOwn(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l || l.drop) return;
  l.done = l.done ? null : Date.now();
  l.at = Date.now();
  if (l.done && editingId === id) { editingId = null; els.field.value = ""; }
  state.sent = state.sent.filter((s) => s !== id);
  persist();
  if (l.done) finish("own:" + id, () => toggleOwn(id), doneMessage(l.text));
  render();
  renderSuggest();
  if (l.done) cheer("own:" + id);
}

// A finished row stays visible for a moment (struck through), with an Undo; then it fades out.
function finish(key, undo, message = "Marked done.") {
  linger(key);
  toast(message, { label: "Undo", run: undo });
}

function toggleLaptop(id) {
  const e = state.laptop.entries.find((x) => String(x.id) === id);
  if (!e || e.status === "dropped") return;
  e.done = !e.done;
  e.at = Date.now();
  persist();
  if (e.done) finish("laptop:" + id, () => toggleLaptop(id), doneMessage(e.text));
  render();
  if (e.done) cheer("laptop:" + id);
}

// ---- a little joy: sparks from the box, a glow on the row, a friendly word, a short buzz. Settings can turn it off.
const DONE_WORDS = ["Done. Nice one!", "Crossed off.", "One less to carry.", "Well done!", "Look at you go."];
let lastWord = -1;
function doneMessage(text) {
  if (!state.settings.celebrate) return `Marked done: ${brief(text)}`;
  let i;
  do { i = Math.floor(Math.random() * DONE_WORDS.length); } while (i === lastWord);
  lastWord = i;
  return `${DONE_WORDS[i]} ${brief(text)}`;
}

function buzz(ms) {
  if (!state.settings.vibrate) return;
  if (Haptics) Haptics.impact({ style: ms > 15 ? "MEDIUM" : "LIGHT" }).catch(() => {});
  else navigator.vibrate?.(ms);
}

function cheer(key) {
  buzz(18);
  if (!state.settings.celebrate || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const li = els.list.querySelector(`li[data-key="${key}"]`);
  const box = li?.querySelector(".box");
  if (!li || !box) return;
  li.classList.remove("cheer");
  void li.offsetWidth;
  li.classList.add("cheer");
  setTimeout(() => li.classList.remove("cheer"), 1000);
  const burst = document.createElement("span");
  burst.className = "burst";
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * 2 * Math.PI + Math.random() * 0.5;
    const r = 26 + Math.random() * 22;
    const sp = document.createElement("span");
    sp.className = "spark";
    sp.style.setProperty("--x", `${Math.cos(a) * r}px`);
    sp.style.setProperty("--y", `${Math.sin(a) * r}px`);
    burst.append(sp);
  }
  box.append(burst);
  setTimeout(() => burst.remove(), 800);
}

// ---- drop: "I will not do this". The row goes grey and can be brought back. A phone line never goes to the laptop; a PC task is closed there.
function slideOut(li) {
  li.classList.add("slide-out");
  li.style.transform = "translateX(-110%)";
  // A row that stays in this view (All, Dropped) comes back grey; a row that leaves is removed by render().
  setTimeout(() => { li.classList.remove("slide-out"); li.style.transform = ""; }, FADE_MS * 3);
}

function dropOwn(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l || l.done || l.drop) return;
  l.drop = Date.now();
  l.at = l.drop;
  if (editingId === id) { editingId = null; els.field.value = ""; }
  persist();
  buzz(10);
  render();
  renderSuggest();
  toast(`Deleted: ${brief(l.text)}`, { label: "Undo", run: () => reopenOwn(id) });
}

function reopenOwn(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l) return;
  l.drop = null;
  l.at = Date.now();
  persist();
  render();
}

function dropLaptop(id) {
  const e = state.laptop.entries.find((x) => String(x.id) === id);
  if (!e || e.done || e.status === "dropped") return;
  const was = e.status;
  buzz(10);
  change(e, "status", "dropped");
  toast(`Deleted: ${brief(e.text)}`, { label: "Undo", run: () => change(e, "status", was) });
}

// ---- actions on a laptop entry: Done, Edit text, Waiting, Important, snooze, Drop (the row's ⋯ button)
// `outcome` names what changed and offers Undo (the inverse is the old value); without it the caller gives its own feedback.
function change(e, prop, value, outcome = "") {
  const was = { value: e[prop], timing: e.timing };
  e[prop] = value;
  e.at = Date.now();
  // A snooze change settles a snooze that ran out (same rule as the laptop's timing_at).
  if (prop === "snooze") e.timing = Math.floor(e.at / 1000);
  persist();
  render();
  els.actSheet.hidden = true;
  if (outcome) {
    toast(outcome, { label: "Undo", run: () => {
      e[prop] = was.value;
      if (prop === "snooze") e.timing = was.timing;
      e.at = Date.now();
      persist();
      render();
    } });
  }
}

function openActions(id) {
  const e = state.laptop.entries.find((x) => String(x.id) === id);
  if (!e) return;
  const button = (label, on, run, cls = "") => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.className = cls;
    b.classList.toggle("on", on);
    b.addEventListener("click", run);
    return b;
  };
  const head = document.createElement("h3");
  head.textContent = "Snooze";
  const nowSecs = Math.floor(Date.now() / 1000);
  const dropped = e.status === "dropped";
  els.actTitle.textContent = e.text;
  const doneButton = button(e.done ? "Done (tap to reopen)" : "Mark done", e.done, () => { els.actSheet.hidden = true; toggleLaptop(id); }, e.done ? "" : "primary");
  // A done entry is closed on the laptop, so only reopening makes sense.
  if (e.done) {
    els.actBody.replaceChildren(doneButton);
    els.actSheet.hidden = false;
    return;
  }
  els.actBody.replaceChildren(
    doneButton,
    button("Edit text", false, () => startEditLap(id)),
    ...(dropped ? [button("Deleted (tap to bring back)", true, () => change(e, "status", "open", `Brought back: ${brief(e.text)}`))] : [
      button(e.status === "waiting" ? "Waiting (tap to set back to Open)" : "Set to Waiting", e.status === "waiting", () => change(e, "status", e.status === "waiting" ? "open" : "waiting", `${e.status === "waiting" ? "Back to Open" : "Set to Waiting"}: ${brief(e.text)}`)),
    ]),
    button(e.important ? "Important (tap to remove)" : "Mark important", e.important, () => change(e, "important", !e.important, `${e.important ? "Importance removed" : "Marked important"}: ${brief(e.text)}`)),
    head,
    ...SNOOZE_CHOICES.map(([choice, label]) => button(label, false, () => change(e, "snooze", snoozeUntil(choice, nowSecs), `Snoozed (${label}): ${brief(e.text)}`))),
    ...(e.snooze ? [button("Clear snooze", false, () => change(e, "snooze", null, `Snooze cleared: ${brief(e.text)}`))] : []),
    ...(dropped ? [] : [button("Delete task", false, () => {
      const was = e.status;
      linger("laptop:" + id);
      change(e, "status", "dropped");
      toast(`Deleted: ${brief(e.text)}`, { label: "Undo", run: () => change(e, "status", was) });
    }, "danger")]),
  );
  els.actSheet.hidden = false;
}

function startEditLap(id) {
  const e = state.laptop.entries.find((x) => String(x.id) === id);
  if (!e) return;
  editingId = null;
  editingLap = id;
  els.actSheet.hidden = true;
  els.field.value = editFrom = e.text;
  render();
  els.field.focus();
  renderSuggest();
}
els.actClose.addEventListener("click", () => { els.actSheet.hidden = true; });

// ---- search: matches the text of every row
els.search.addEventListener("input", () => { captureTop = []; filter.q = els.search.value.trim().toLowerCase(); render(); });

// ---- scope row: tap a tag or person to see only its open tasks; tap it again for all. The status views are in the menu.
const STATUS_NAME = { brief: "Brief", today: "Today", waiting: "Waiting", done: "Done", dropped: "Deleted", all: "All tasks" };
const scopeNodes = new Map();
let scopeSig = "";
function renderScope(items) {
  const openOwn = items.filter((it) => !it.done && !it.dropped);
  const count = (names) => {
    const m = new Map(); // lower case -> { name as first typed, n }
    for (const it of openOwn) for (const n of names(it)) {
      const k = n.toLowerCase();
      const e = m.get(k) ?? { name: n, n: 0 };
      e.n++; m.set(k, e);
    }
    return [...m.entries()].sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]));
  };
  const tags = count((t) => t.tags);
  const people = count((t) => t.persons);
  // The tag or person in view keeps its chip when its last open task is ticked off, so the view never has nothing lit.
  if (filter.tag && !tags.some(([k]) => k === filter.tag)) tags.push([filter.tag, { name: filter.tag, n: 0 }]);
  if (filter.person && !people.some(([k]) => k === filter.person)) people.push([filter.person, { name: filter.person, n: 0 }]);
  const scoped = Boolean(filter.tag || filter.person);
  const list = [];
  if (filter.status !== "open") list.push({ key: "status", label: STATUS_NAME[filter.status] ?? filter.status, cls: "status on", on: true, aria: "Back to open tasks", run: () => { filter.status = "open"; } });
  list.push({ key: "all", label: "All", n: openOwn.length, cls: "all" + (scoped ? "" : " on"), on: !scoped, run: () => { filter.tag = ""; filter.person = ""; } });
  for (const [k, e] of tags) list.push({ key: "t:" + k, label: e.name, n: e.n, color: nameColor("#", e.name), on: filter.tag === k, run: () => { filter.tag = filter.tag === k ? "" : k; filter.person = ""; } });
  for (const [k, e] of people) list.push({ key: "p:" + k, label: e.name, n: e.n, color: nameColor("+", e.name), cls: "person", on: filter.person === k, run: () => { filter.person = filter.person === k ? "" : k; filter.tag = ""; } });
  const sig = list.map((i) => [i.key, i.label, i.n ?? "", i.on ? 1 : 0, i.color ?? ""].join("|")).join("~");
  if (sig === scopeSig) return;
  scopeSig = sig;
  const before = new Map([...scopeNodes.values()].map((el) => [el, el.getBoundingClientRect()]));
  const seen = new Set();
  const nodesNow = list.map((it) => {
    let el = scopeNodes.get(it.key);
    if (!el) {
      el = document.createElement("button");
      el.type = "button";
      el.addEventListener("click", () => { captureTop = []; el._run(); render(); });
      scopeNodes.set(it.key, el);
    }
    seen.add(it.key);
    el._run = it.run;
    el.className = "cchip" + (it.on && !/\bon\b/.test(it.cls ?? "") ? " on" : "") + (it.color ? "" : " nocolor") + (it.cls ? " " + it.cls : "");
    if (it.color) el.style.setProperty("--c", it.color); else el.style.removeProperty("--c");
    el.setAttribute("aria-pressed", String(!!it.on));
    el.setAttribute("aria-label", it.aria ?? (it.n !== undefined ? `${it.label}, ${it.n} open` : it.label));
    const same = el.firstChild?.textContent === it.label && (el.querySelector(".n")?.textContent ?? "") === String(it.n ?? "");
    if (!same) {
      el.replaceChildren(document.createTextNode(it.label));
      if (it.n !== undefined) { const b = document.createElement("span"); b.className = "n"; b.textContent = it.n; el.append(b); }
    }
    return el;
  });
  for (const [k, el] of scopeNodes) if (!seen.has(k)) { el.remove(); scopeNodes.delete(k); }
  nodesNow.forEach((el, i) => { if (els.scope.children[i] !== el) els.scope.insertBefore(el, els.scope.children[i] ?? null); });
  while (els.scope.children.length > nodesNow.length) els.scope.lastElementChild.remove();
  moveTiles(before);
  updateScopeInds();
}
function updateScopeInds() {
  const r = els.scope;
  els.scopeWrap.classList.toggle("more-l", r.scrollLeft > 2);
  els.scopeWrap.classList.toggle("more-r", r.scrollLeft + r.clientWidth < r.scrollWidth - 2);
}
els.scope.addEventListener("scroll", updateScopeInds, { passive: true });
addEventListener("resize", updateScopeInds);

function openFilter() {
  const tags = [...new Set(state.lines.flatMap((l) => tagsOf(l.text)))].sort();
  if (filter.tag && !tags.includes(filter.tag)) filter.tag = "";
  els.fTag.replaceChildren(new Option("Any", ""), ...tags.map((t) => new Option("#" + t, t)));
  els.fTag.value = filter.tag;
  els.fSource.value = filter.source;
  els.fDue.value = filter.due ? "due" : "any";
  els.fImp.value = filter.imp ? "important" : "any";
  els.fSheet.hidden = false;
}
function readFilter() {
  captureTop = [];
  filter.source = els.fSource.value;
  filter.tag = els.fTag.value;
  filter.due = els.fDue.value === "due";
  filter.imp = els.fImp.value === "important";
  render();
}
els.fMore.addEventListener("click", openFilter);
for (const el of [els.fSource, els.fTag, els.fDue, els.fImp]) el.addEventListener("change", readFilter);
els.fClear.addEventListener("click", () => {
  captureTop = [];
  Object.assign(filter, { source: "all", tag: "", person: "", due: false, imp: false });
  openFilter();
  render();
});
els.fClose.addEventListener("click", () => { els.fSheet.hidden = true; });

// ---- type-ahead: the laptop's tag and person names
function lastToken() {
  const v = els.field.value;
  const m = /(^|\s)([#+])([^\s#+]*)$/.exec(v);
  return m ? { mark: m[2], part: m[3], start: v.length - m[2].length - m[3].length } : null;
}

function renderSuggest() {
  renderMirror();
  if (composeOpen && canCompose()) renderCompose();
  const t = editingLap ? null : lastToken(); // a PC task line has no tag syntax

  const pool = t ? (t.mark === "#" ? state.laptop.tags : state.laptop.persons) : [];
  const hits = t
    ? pool.filter((n) => !n.hidden && !/\s/.test(n.name) && n.name.toLowerCase().startsWith(t.part.toLowerCase()) && n.name.toLowerCase() !== t.part.toLowerCase()).slice(0, 8)
    : [];
  els.suggest.hidden = hits.length === 0;
  if (!hits.length) return; // the old chips stay while the bar fades and closes
  els.suggest.replaceChildren(
    ...hits.map((n) => {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = t.mark + n.name;
      if (n.color) b.style.borderLeftColor = n.color;
      b.addEventListener("pointerdown", (e) => e.preventDefault()); // keep the keyboard open
      b.addEventListener("click", () => {
        els.field.value = els.field.value.slice(0, t.start) + t.mark + n.name + " ";
        els.field.focus();
        renderSuggest();
      });
      return b;
    }),
  );
}
els.field.addEventListener("input", (e) => { autocase(e); renderSuggest(); });

// ---- entry sheet above the line (P23): tags and people stay on for new lines, due chips, All lists
// The sheet grows up out of the line when it is tapped and folds down when the list is tapped.
// Two lines: what is on for new lines, and one line to scroll through the rest (Important, due days, tags, people).
const cels = {
  compose: $("compose"), active: $("c-active"), scroll: $("c-scroll"), srow: $("c-srow"), duePop: $("c-due-pop"), badge: $("c-badge"), count: $("c-count"), pop: $("c-pop"), popQ: $("c-pop-q"), popList: $("c-pop-list"), popHidden: $("c-pop-hidden"),
};
let composeOpen = false;
let popKind = null; // "tags" | "persons" | null: which All list is open
let popHidden = false; // the open All list also shows names hidden on the PC; off again each time a list opens
let composeDue = ""; // today | tomorrow | mon | YYYY-MM-DD, for the next line only
let composeImportant = false; // for the next line only; Private stays on like a tag
let popId = null; // the line just added: its tags pop once

const lc = (s) => s.toLowerCase();
const has = (arr, n) => arr.some((x) => lc(x) === lc(n));
const markOf = (kind) => (kind === "tags" ? "#" : "+");
const canCompose = () => !editingId && !editingLap;

// Used lately on the phone, newest line first.
function recentOf(kind) {
  const out = [];
  for (const l of [...state.lines].sort((a, b) => (b.created || 0) - (a.created || 0))) {
    for (const n of namesIn(l.text, markOf(kind))) if (!has(out, n)) out.push(n);
  }
  return out;
}
// Every name the phone knows: the PC lists in the PC's order, then names made here, then names in lines.
// Names hidden on the PC are left out unless `withHidden`: typing one still works, it just is not offered.
function poolOf(kind, withHidden = false) {
  const fromPc = (kind === "tags" ? state.laptop.tags : state.laptop.persons).map((n) => String(n.name ?? n)).filter(kind === "tags" ? isTopic : usable);
  const out = [];
  const hid = withHidden ? [] : hiddenOf(kind);
  for (const n of [...fromPc, ...state.mine[kind], ...recentOf(kind)]) if (!has(out, n) && !has(hid, n)) out.push(n);
  return out;
}
function hiddenOf(kind) {
  const here = Object.entries(infoStore(state)[kind]).filter(([, v]) => v.hidden).map(([k]) => k);
  return [...(kind === "tags" ? state.laptop.tags : state.laptop.persons).filter((n) => n.hidden === true).map((n) => String(n.name)), ...here];
}
const canonName = (kind, name) => poolOf(kind, true).find((n) => lc(n) === lc(name)) ?? name;
const typedOf = (kind) => canCompose() ? completedNames(els.field.value, markOf(kind)) : [];
const selectedOf = (kind) => selectedNames(state.compose[kind], typedOf(kind));
function chip(label, { on = false, color = "", cls = "" } = {}) {
  const b = document.createElement("button");
  b.type = "button";
  b.className = "cchip" + (on ? " on" : "") + (color ? "" : " nocolor") + (cls ? " " + cls : "");
  if (color) b.style.setProperty("--c", color);
  b.textContent = label;
  b.addEventListener("pointerdown", (e) => e.preventDefault()); // the keyboard stays open
  return b;
}

const shortDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};
const DUE_CHOICES = [["today", "Today"], ["tomorrow", "Tmrw"], ["mon", "Mon"]];
const chipDue = (v) => DUE_CHOICES.find(([k]) => k === v)?.[1] ?? (/^\d{4}-/.test(v) ? shortDate(v) : v);
const nodes = new Map(); // chip key -> element. Chips live on between renders, so a keystroke changes nothing.
let lastSig = "";
let order = { tags: [], persons: [] }; // the scroll line's order: used lately first, then the PC's order; stays put while open

function refreshOrder() {
  for (const kind of ["tags", "persons"]) {
    const pool = poolOf(kind);
    const keep = order[kind].filter((n) => has(pool, n));
    for (const n of [...recentOf(kind).filter((r) => has(pool, r)), ...pool]) if (!has(keep, n)) keep.push(n);
    order[kind] = keep;
  }
}

// Everything the sheet shows, in order. "active" is the line of what is on; "scroll" is the rest.
function sheetItems() {
  const items = [];
  const add = (row, key, label, o = {}) => items.push({ row, key, label, ...o });
  const selT = selectedOf("tags"), selP = selectedOf("persons");
  const named = (kind, n, row) => add(row, (kind === "tags" ? "t:" : "p:") + lc(n), n, {
    on: row === "active", color: nameColor(markOf(kind), n), click: () => toggleCompose(kind, n),
  });
  if (composeImportant) add("active", "imp", "★", { on: true, cls: "smart", aria: "Important", click: () => { composeImportant = false; } });
  if (composeDue) add("active", "due", "Due " + chipDue(composeDue), { on: true, cls: "pick", click: () => { composeDue = ""; } });
  if (state.compose.private) add("active", "priv", "Private", { on: true, cls: "smart", click: () => { state.compose.private = false; persist(); } });
  for (const n of selT) named("tags", n, "active");
  for (const n of selP) named("persons", n, "active");

  if (!composeImportant) add("scroll", "imp", "★", { cls: "smart", aria: "Important", click: () => { composeImportant = true; } });
  add("scroll", "due:menu", "Due ▾", { cls: "pick c-duebtn", aria: "Due day", click: () => toggleDuePop() });
  add("scroll", "all:tags", "#", { cls: "all c-all", aria: "All tags", click: () => togglePop("tags") });
  for (const n of order.tags) if (!has(selT, n)) named("tags", n, "scroll");
  add("scroll", "all:persons", "+", { cls: "all c-all", aria: "All people", click: () => togglePop("persons") });
  for (const n of order.persons) if (!has(selP, n)) named("persons", n, "scroll");
  if (!state.compose.private) add("scroll", "priv", "Private", { cls: "smart", click: () => { state.compose.private = true; persist(); } });
  return items;
}

function makeNode(it) {
  const el = document.createElement("button");
  el.type = "button";
  el.textContent = it.label;
  el.addEventListener("pointerdown", (e) => e.preventDefault()); // the keyboard stays open
  el.addEventListener("click", () => { el._click?.(); renderCompose(); });
  return el;
}

// Arrows at the left and right end of the scroll row show where there is more.
function updateInds() {
  const row = cels.scroll;
  cels.srow.classList.toggle("more-l", row.scrollLeft > 2);
  cels.srow.classList.toggle("more-r", row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
}
cels.scroll.addEventListener("scroll", updateInds, { passive: true });
addEventListener("resize", updateInds);

// The Due button opens a list of days upward from itself.
function toggleDuePop() {
  if (cels.duePop.classList.contains("open")) { closeDuePop(); return; }
  closePop();
  const pick = (val) => { composeDue = composeDue === val ? "" : val; closeDuePop(); renderCompose(); };
  const items = DUE_CHOICES.map(([val, label]) => {
    const b = chip(val === "tomorrow" ? "Tomorrow" : val === "mon" ? "Monday" : label, { on: composeDue === val, cls: "pick" });
    b.addEventListener("click", () => pick(val));
    return b;
  });
  const custom = /^\d{4}-/.test(composeDue);
  const date = document.createElement("label");
  date.className = "cchip pick" + (custom ? " on" : "");
  const txt = document.createElement("span");
  txt.textContent = custom ? shortDate(composeDue) : "Date";
  const inp = document.createElement("input");
  inp.type = "date";
  inp.value = custom ? composeDue : "";
  inp.setAttribute("aria-label", "Pick a due date");
  inp.addEventListener("change", () => { if (!inp.value) return; composeDue = dueWord(inp.value); closeDuePop(); renderCompose(); els.field.focus(); });
  date.append(txt, inp);
  cels.duePop.replaceChildren(...items, date);
  const btn = cels.scroll.querySelector(".c-duebtn");
  if (btn) {
    // The list sits right on top of the Due chip and grows out of it.
    const host = cels.duePop.offsetParent?.getBoundingClientRect() ?? { left: 0, bottom: innerHeight };
    const b = btn.getBoundingClientRect();
    const left = Math.max(8, b.left - host.left);
    cels.duePop.style.left = left + "px";
    cels.duePop.style.bottom = host.bottom - b.top + 8 + "px";
    cels.duePop.style.setProperty("--ox", b.left + b.width / 2 - host.left - left + "px");
    btn.setAttribute("aria-expanded", "true");
  }
  cels.duePop.classList.add("open");
}
function closeDuePop() {
  const inside = cels.duePop.contains(document.activeElement);
  cels.duePop.classList.remove("open");
  const btn = cels.scroll.querySelector(".c-duebtn");
  btn?.removeAttribute("aria-expanded");
  if (inside) btn?.focus({ preventScroll: true }); // keyboard focus goes back to the Due chip
}

function renderSheet() {
  refreshOrder();
  const items = sheetItems();
  const sig = items.map((i) => [i.row, i.key, i.label, i.on ? 1 : 0, i.color ?? ""].join("|")).join("~");
  if (sig === lastSig) return; // nothing changed: touch nothing, so nothing can flicker
  lastSig = sig;
  const before = new Map([...nodes.values()].map((el) => [el, el.getBoundingClientRect()]));
  const rows = { active: [], scroll: [] };
  const seen = new Set();
  for (const it of items) {
    let el = nodes.get(it.key);
    const fresh = !el;
    if (fresh) { el = makeNode(it); nodes.set(it.key, el); }
    seen.add(it.key);
    el._click = it.click;
    el.className = "cchip" + (it.on ? " on" : "") + (it.color ? "" : " nocolor") + (it.cls ? " " + it.cls : "") + (el.classList.contains("pop") ? " pop" : "");
    if (it.color) el.style.setProperty("--c", it.color);
    else el.style.removeProperty("--c");
    if (el.textContent !== it.label) el.textContent = it.label;
    if (it.aria) el.setAttribute("aria-label", it.aria);
    else el.removeAttribute("aria-label");
    el.setAttribute("aria-pressed", String(!!it.on));
    if (fresh && it.on) {
      el.classList.add("pop");
      el.addEventListener("animationend", () => el.classList.remove("pop"), { once: true });
    }
    rows[it.row].push(el);
  }
  for (const [key, el] of nodes) if (!seen.has(key)) { el.remove(); nodes.delete(key); }
  for (const [row, box] of [["active", cels.active], ["scroll", cels.scroll]]) {
    rows[row].forEach((el, i) => { if (box.children[i] !== el) box.insertBefore(el, box.children[i] ?? null); });
    while (box.children.length > rows[row].length) box.lastElementChild.remove();
  }
  moveTiles(before);
  updateInds();
}

// The small # button next to the line shows how many are on, so a remembered tag is never silent.
function renderBadge() {
  const n = selectedOf("tags").length + selectedOf("persons").length + (state.compose.private ? 1 : 0) + (composeImportant ? 1 : 0) + (composeDue ? 1 : 0);
  cels.count.textContent = n ? "#" + n : "#";
  cels.badge.classList.toggle("has", n > 0);
  cels.badge.setAttribute("aria-label", n ? `${plural(n, "tag or person", "tags and people")} on for new lines` : "Tags for new lines");
}

function renderCompose() {
  renderSheet();
  renderBadge();
  renderPop();
}

function toggleCompose(kind, name) {
  // Turning off a typed chip removes its token too; sticky choices stay independent.
  if (has(typedOf(kind), name)) {
    const mark = markOf(kind);
    els.field.value = els.field.value.replace(/(^|\s)([#+])([^\s#+]+)/g, (word, pre, sign, n) => sign === mark && lc(n) === lc(name) ? pre : word);
    state.compose[kind] = state.compose[kind].filter((n) => lc(n) !== lc(name));
    persist(); renderMirror(); renderCompose(); return;
  }
  const sel = state.compose[kind];
  const i = sel.findIndex((x) => lc(x) === lc(name));
  if (i >= 0) sel.splice(i, 1);
  else {
    sel.push(canonName(kind, name));
  }
  persist();
  renderCompose();
}

function togglePop(kind) {
  if (popKind === kind) { closePop(); return; }
  closeDuePop();
  popKind = kind;
  cels.pop.setAttribute("aria-label", kind === "tags" ? "All tags" : "All people");
  cels.popQ.placeholder = kind === "tags" ? "Filter or add a tag" : "Filter or add a person";
  cels.popQ.value = "";
  popHidden = false;
  renderPop();
  cels.pop.classList.add("open");
}
function closePop() {
  popKind = null;
  popHidden = false;
  cels.pop.classList.remove("open");
  closeDuePop();
}

function renderPop() {
  if (!popKind) return;
  const kind = popKind;
  const q = cels.popQ.value.trim().replace(/^[#+]/, "");
  const pool = poolOf(kind, popHidden);
  const hiddenNames = hiddenOf(kind);
  cels.popHidden.hidden = hiddenNames.length === 0;
  cels.popHidden.textContent = popHidden ? "Hide hidden" : "Show hidden";
  cels.popHidden.setAttribute("aria-pressed", String(popHidden));
  // Tags A-Z (as on the PC); people with the most recently used first.
  const order = kind === "tags"
    ? [...pool].sort((a, b) => lc(a).localeCompare(lc(b)))
    : [...recentOf(kind).filter((r) => has(pool, r)), ...pool.filter((n) => !has(recentOf(kind), n))];
  const rows = order.filter((n) => lc(n).includes(lc(q))).map((name) => {
    const b = chip(name, { on: has(selectedOf(kind), name), color: nameColor(markOf(kind), name) });
    b.dataset.name = lc(name);
    if (has(hiddenNames, name)) b.classList.add("muted");
    b.setAttribute("aria-pressed", String(has(selectedOf(kind), name)));
    b.addEventListener("click", () => toggleCompose(kind, name));
    return b;
  });
  const fits = kind === "tags" ? isTopic(q) : usable(q);
  if (q && fits && !has(poolOf(kind, true), q)) {
    const a = chip(`Add “${q}”`, { cls: "add" });
    a.addEventListener("click", () => {
      if (!has(state.mine[kind], q)) state.mine[kind].push(q);
      cels.popQ.value = "";
      toggleCompose(kind, q);
    });
    rows.unshift(a);
  }
  cels.popList.replaceChildren(...rows);
}
cels.popQ.addEventListener("input", renderPop);
cels.popHidden.addEventListener("click", () => { popHidden = !popHidden; renderPop(); });
cels.popQ.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  cels.popList.querySelector("button")?.click();
});

function openCompose() {
  if (composeOpen || !canCompose()) return;
  composeOpen = true;
  order = { tags: [], persons: [] }; // a fresh order each time the sheet opens
  lastSig = "";
  renderCompose();
  cels.compose.classList.add("open");
  requestAnimationFrame(updateInds);
  setTimeout(updateInds, 300);
}
function closeCompose() {
  if (!composeOpen) return;
  composeOpen = false;
  closePop();
  cels.compose.classList.remove("open");
  if (captureTop.length) { captureTop = []; render(); }
}
// What was applied pops once, so a wrong tag is easy to see.
function popSheet() {
  for (const b of cels.compose.querySelectorAll(".cchip.on")) {
    b.classList.add("pop");
    b.addEventListener("animationend", () => b.classList.remove("pop"), { once: true });
  }
}

els.field.addEventListener("focus", openCompose);
els.field.addEventListener("pointerdown", openCompose);
cels.badge.addEventListener("click", () => { openCompose(); els.field.focus(); });
// A tap anywhere outside the line, the sheet and the lists folds the sheet back to the list.
document.addEventListener("pointerdown", (e) => {
  if (!composeOpen) return;
  if (e.target.closest("footer")) {
    if (popKind && !e.target.closest("#c-pop") && !e.target.closest(".c-all")) closePop();
    if (cels.duePop.classList.contains("open") && !e.target.closest("#c-due-pop") && !e.target.closest(".c-duebtn")) closeDuePop();
    return;
  }
  closeCompose();
  els.field.blur();
}, true);
renderBadge();

// ---- typed words: pills behind finished #tags and +people, and the stored casing (P23)
const mirror = $("mirror");
function renderMirror() {
  const text = editingLap ? "" : els.field.value; // a PC task line has no tag syntax
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(/(^|\s)([#+])([^\s#+]+)(?=\s)/g)) {
    const start = m.index + m[1].length;
    const word = m[2] + m[3];
    if (start > last) parts.push(document.createTextNode(text.slice(last, start)));
    const span = document.createElement("span");
    const special = m[2] === "#" && /^(due:|important$|private$)/i.test(m[3]);
    span.className = "mk" + (m[2] === "+" ? " person" : "") + (special ? " meta" : "");
    span.textContent = word;
    const color = special ? null : nameColor(m[2], m[3]);
    if (color) span.style.setProperty("--c", color);
    parts.push(span);
    last = start + word.length;
  }
  if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
  mirror.replaceChildren(...parts);
  mirror.scrollLeft = els.field.scrollLeft;
}
els.field.addEventListener("scroll", () => { mirror.scrollLeft = els.field.scrollLeft; });
document.addEventListener("selectionchange", () => { if (document.activeElement === els.field) mirror.scrollLeft = els.field.scrollLeft; });

// A finished word takes the casing of the tag or person it names; new names stay as typed.
function storedCase(mark, name, pools) {
  if (mark === "#" && !isTopic(name)) return name;
  const pool = pools[mark === "#" ? "tags" : "persons"] ?? (pools[mark === "#" ? "tags" : "persons"] = poolOf(mark === "#" ? "tags" : "persons", true));
  return pool.find((n) => n.toLowerCase() === name.toLowerCase()) ?? name;
}
function autocase(e) {
  if (e.isComposing || editingLap || e.inputType !== "insertText" || e.data !== " ") return;
  const f = els.field;
  const end = f.selectionStart;
  if (end === null || end !== f.selectionEnd) return;
  const m = /(^|\s)([#+])([^\s#+]+)\s$/.exec(f.value.slice(0, end));
  if (!m) return;
  const stored = storedCase(m[2], m[3], {});
  if (stored !== m[3]) {
    const start = end - 1 - m[3].length;
    f.setRangeText(stored, start, start + m[3].length, "preserve"); // same length: the caret stays
  }
}
// Safety net for keyboards that do not report the space: the same fix for the whole line on Add.
const casing = (text) => {
  const pools = {};
  return text.replace(/(^|\s)([#+])([^\s#+]+)/g, (all, pre, mark, name) => pre + mark + storedCase(mark, name, pools));
};

// ---- swipe hint (P24): one short peek to both sides, once after install, again from Help
function peekRow() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  const li = els.list.querySelector("li:not(.done):not(.dropped)");
  if (!li) return false;
  const show = (cls, px) => {
    li.classList.remove("swipe-right", "swipe-left");
    li.classList.add("peeking", cls);
    li.style.transform = `translateX(${px}px)`;
  };
  show("swipe-right", 64);
  setTimeout(() => show("swipe-left", -64), 700);
  setTimeout(() => { li.classList.remove("swipe-right", "swipe-left"); li.style.transform = ""; }, 1400);
  setTimeout(() => li.classList.remove("peeking"), 1800);
  return true;
}
// ---- welcome tour (P25): coach marks over the real controls, first start and again from Help
els.tour = $("tour");
const TOUR = [
  { title: "Welcome to TinkerBell Pocket", text: "Faster than forgetting. Catch a to-do in seconds, here or on the PC." },
  { at: "#form", title: "Catch a thought", text: "Type a line and tap Add. #tag, +person and #due:fri work like on the PC. Press and hold the app icon for New task, Brief or Today. On Android, New task is also in Quick Settings Edit." },
  { at: "#c-badge", title: "Tags for new lines", text: "Tap the line box to pick tags, people and a due day. A tag you switch on stays on for every new line. This # counts them." },
  { at: "#list li, #empty", title: "Done or deleted", text: "Swipe right for Done, left for Delete. Tap any task to edit all its fields, snooze, repeat, hand off or send to a calendar.", peek: true },
  { at: "#menu-btn", title: "A brief moment", text: "After 5:00, Brief now? offers your daily cards. In the menu, Brief opens them any time. Swipe right for next, left to go back; answer once to plan a task. Keep reviews it for today. Done and Delete have Undo." },
  { at: ".pair", title: "Your PC, no cloud", text: "Send to PC and Get from PC move tasks by QR code. Optional Wi-Fi sync in Settings pairs by QR and exchanges linked tasks and files directly, encrypted. Turn it on on both devices." },
  { at: "#menu-btn", title: "Everything else", text: "Lists, tags, Settings, Help and About are in the menu. Help shows this tour again." },
];
let tourStep = 0;
function showTourStep() {
  const step = TOUR[tourStep];
  const spot = $("tour-spot");
  const card = $("tour-card");
  $("tour-title").textContent = step.title;
  $("tour-text").textContent = step.text;
  $("tour-logo").hidden = !!step.at;
  $("tour-next").textContent = tourStep === TOUR.length - 1 ? "Let's go" : "Next";
  $("tour-skip").hidden = tourStep === TOUR.length - 1;
  $("tour-dots").replaceChildren(...TOUR.map((_, i) => {
    const d = document.createElement("i");
    if (i === tourStep) d.className = "on";
    return d;
  }));
  const vh = window.innerHeight;
  const target = step.at && document.querySelector(step.at);
  if (!target) {
    spot.className = "tour-spot none";
    Object.assign(spot.style, { top: vh / 2 + "px", left: "50%", width: "0px", height: "0px" });
    card.style.top = Math.max(16, (vh - card.offsetHeight) / 2) + "px";
    return;
  }
  const r = target.getBoundingClientRect();
  const pad = 6;
  spot.className = "tour-spot";
  Object.assign(spot.style, { top: r.top - pad + "px", left: r.left - pad + "px", width: r.width + 2 * pad + "px", height: r.height + 2 * pad + "px" });
  const gap = 14;
  const below = r.top + r.height / 2 < vh / 2;
  card.style.top = (below ? Math.min(vh - card.offsetHeight - 16, r.bottom + pad + gap) : Math.max(16, r.top - pad - gap - card.offsetHeight)) + "px";
  if (step.peek) setTimeout(peekRow, 500);
}
function startTour() {
  closeCompose();
  els.field.blur();
  closeDrawer();
  els.help.hidden = true;
  tourStep = 0;
  els.tour.hidden = false;
  showTourStep();
}
function endTour() { els.tour.hidden = true; }
$("tour-next").addEventListener("click", () => {
  if (tourStep >= TOUR.length - 1) return endTour();
  tourStep += 1;
  showTourStep();
});
$("tour-skip").addEventListener("click", endTour);
window.addEventListener("resize", () => { if (!els.tour.hidden) showTourStep(); });
$("help-tour").addEventListener("click", startTour);

$("help-peek").addEventListener("click", () => {
  els.help.hidden = true;
  setTimeout(() => { if (!peekRow()) toast("Add a line first, then swipe it."); }, 350);
});

function startEdit(id) {
  const l = state.lines.find((x) => x.id === id);
  if (!l) return;
  editingId = id;
  closeCompose();
  els.field.value = editFrom = l.text;
  render();
  els.field.focus();
  renderSuggest();
}

function stopEdit() {
  editingId = null;
  editingLap = null;
  els.field.value = "";
  render();
  renderSuggest();
}

// Enter finishes a word being typed the way a space does (owner rule, 2026-11-25): an existing tag, person or system
// word lights its chip and the entry saves a beat later; a brand-new word only finishes (the second Enter saves).
let finishing = false;
els.form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (finishing) return;
  const open = !editingLap && canCompose() ? /(?:^|\s)([#+])([^\s#+]+)$/.exec(els.field.value) : null;
  if (open) {
    const kind = open[1] === "#" ? "tags" : "persons";
    const known = (open[1] === "#" && systemWord(open[2])) || has(poolOf(kind, true), open[2]);
    els.field.value += " ";
    renderMirror(); renderCompose(); renderSuggest();
    if (!known) return;
    finishing = true;
    setTimeout(() => { finishing = false; els.form.requestSubmit(); }, finishMs());
    return;
  }
  const origin = els.field.getBoundingClientRect();
  let addedId = null;
  const typed = clean(els.field.value);
  if (!typed) return;
  const text = editingLap ? typed : casing(typed);
  if (editingLap) {
    const e = state.laptop.entries.find((x) => String(x.id) === editingLap);
    const prev = e ? { text: e.text, at: e.at } : null;
    if (e && e.text !== text) {
      e.text = text;
      e.at = Date.now();
    }
    if (!persist()) { if (e && prev) Object.assign(e, prev); return; } // the text stays in the box, the edit stays open
    editingLap = null;
    els.field.value = "";
    render();
    renderSuggest();
    return;
  }
  let undoSave = null; // takes the change back when the write fails, so the text can stay in the box
  if (editingId) {
    const l = state.lines.find((x) => x.id === editingId);
    if (l) {
      const prev = { text: l.text, at: l.at };
      undoSave = () => Object.assign(l, prev);
      setOwnText(l, text);
    }
  } else {
    // The sheet's tags, people and due day join the typed text; a typed tag counts once.
    const id = newId();
    state.lines.push({ id, text: withTokens(text, { tags: scopeAdd("tags", state.compose.tags), persons: scopeAdd("persons", state.compose.persons), due: composeDue, important: composeImportant, isPrivate: state.compose.private }), created: Date.now(), done: null });
    popId = id;
    addedId = id;
    captureTop.unshift("own:" + id);
    if (filter.status === "done") filter.status = "open"; // the new line has to be visible
    undoSave = () => { state.lines = state.lines.filter((x) => x.id !== id); captureTop.shift(); popId = null; };
  }
  if (!persist()) { undoSave?.(); render(); return; } // a failed write keeps what was typed and says so
  editingId = null;
  els.field.value = "";
  if (addedId) els.list.parentElement.scrollTop = 0;
  render();
  if (addedId) {
    const row = [...els.list.children].find((li) => li.dataset.key === "own:" + addedId);
    if (row) void captureCard(row, origin, [...cels.compose.querySelectorAll(".cchip.on")]);
  }
  if (popId) {
    popId = null;
    popSheet();
    composeDue = ""; // a due day and Important are for one line only
    composeImportant = false;
    setTimeout(() => { order = { tags: [], persons: [] }; lastSig = ""; renderCompose(); }, 450); // what was just used moves to the front
  }
  renderSuggest();
  els.field.focus(); // stay open for the next line
});

els.cancel.addEventListener("click", stopEdit);

// ---- tap opens the task, swipe right = done, swipe left = drop
let drag = null;
els.list.addEventListener("pointerdown", (e) => {
  const li = e.target.closest("li");
  if (!li) return;
  drag = { li, x: e.clientX, y: e.clientY, dx: 0, moved: false, box: !!e.target.closest(".box"), more: !!e.target.closest(".more") };
});
els.list.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x;
  const dy = e.clientY - drag.y;
  if (!drag.moved && Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
  if (Math.abs(dx) > 8) {
    drag.moved = true;
    drag.dx = dx;
    const li = drag.li;
    const closedRow = li.classList.contains("done") || li.classList.contains("dropped");
    li.classList.add("dragging");
    li.classList.toggle("swipe-right", dx > 12 && !closedRow);
    li.classList.toggle("swipe-left", dx < -12 && !closedRow);
    li.classList.toggle("swipe-ready", dx > 90 && !closedRow);
    li.classList.toggle("drop-ready", dx < -90 && !closedRow);
    li.style.transform = `translateX(${drag.dx}px)`;
  }
});
function endDrag(cancelled) {
  if (!drag) return;
  const { li, dx, moved, box, more } = drag;
  drag = null;
  li.classList.remove("dragging", "swipe-ready", "drop-ready", "swipe-right", "swipe-left");
  li.style.transform = "";
  if (cancelled) return;
  const own = li.dataset.kind === "own";
  const closedRow = li.classList.contains("done") || li.classList.contains("dropped");
  if (!moved) {
    // The box ticks; any other tap opens the task (focus view).
    if (more) openActions(li.dataset.id);
    else if (box && !li.classList.contains("dropped")) (own ? toggleOwn : toggleLaptop)(li.dataset.id);
    else openFocus(li.dataset.kind, li.dataset.id);
  } else if (dx < -90 && !closedRow) {
    // Swipe left drops: the row slides away, Undo is offered.
    li.style.transform = `translateX(${dx}px)`;
    void li.offsetWidth;
    slideOut(li);
    if (own) dropOwn(li.dataset.id);
    else dropLaptop(li.dataset.id);
  } else if (dx > 90 && !closedRow) {
    if (own) toggleOwn(li.dataset.id);
    else toggleLaptop(li.dataset.id);
  }
}
els.list.addEventListener("pointerup", () => endDrag(false));
els.list.addEventListener("pointercancel", () => endDrag(true));

function removeLine(id) {
  const i = state.lines.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [gone] = state.lines.splice(i, 1);
  if (editingId === id) { editingId = null; els.field.value = ""; }
  persist();
  render();
  toast(`Deleted: ${brief(gone.text)}`, {
    label: "Undo",
    run: () => { state.lines.splice(Math.min(i, state.lines.length), 0, gone); persist(); render(); },
  });
}

// ---- send to laptop
let cycle = null;
let wake = null;

// ---- the sync message (PF3): one complete, one-way transfer each way; no receipt, no question afterwards
function nowSecs() { return Math.floor(Date.now() / 1000); }
function syncDocument() { return sync.appDoc(state); }
/** The PC that announced it speaks the sync message ({ id, name }), or null: then the older formats are used. */
function pcPartner() { return state.syncEngine?.pc ?? null; }
function me() { const e = sync.engine(syncDocument()); return { id: e.device, name: e.name }; }
function notePc(peer) {
  if (!peer?.id || peer.id === me().id) return;
  state.syncEngine.pc = { id: peer.id, name: peer.name || "PC" };
  persist();
  render();
}
let sheetMode = "";

function statusFor(pc) {
  const p = state.syncEngine?.partners?.[pc.id];
  return sync.statusLine(pc.name, p?.lastSent ? Math.floor(p.lastSent) : null, p?.lastReceived ? Math.floor(p.lastReceived) : null, nowSecs());
}

async function openSyncSheet(pc) {
  const msg = sync.makeMessage(syncDocument(), pc.id, nowSecs());
  persist();
  const { frames } = await encodeMessage(msg);
  const n = msg.entries.length;
  const what = n ? plural(n, "task") : "Nothing new";
  sheetMode = "sync";
  els.done.textContent = "Close";
  els.syncStatus.textContent = statusFor(pc);
  els.syncStatus.hidden = false;
  render();
  let i = 0;
  const show = () => {
    const q = qrcode(0, "M");
    q.addData(frames[i], "Byte");
    q.make();
    els.qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    els.qrCount.textContent = what;
    els.qrInfo.textContent = (frames.length > 1 ? `code ${i + 1} of ${frames.length}, cycling` : "one code") + (n ? "" : ". The codes still tell the PC what this phone holds");
    i = (i + 1) % frames.length;
  };
  show();
  els.sheet.hidden = false;
  if (frames.length > 1) cycle = setInterval(show, 250);
  try { wake = await navigator.wakeLock?.request("screen"); } catch { /* optional */ }
}

function showHint(text) {
  els.hintText.textContent = text;
  els.hint.hidden = !text;
}

// Differences that changed on both sides wait here; the phone asks once whether to decide now.
async function decideConflicts(pc) {
  const doc = syncDocument();
  const open = sync.openConflicts(doc, pc.id);
  if (!open.length) return;
  if (!(await ask(`${plural(open.length, "difference")} to decide: ${plural(new Set(open.map((c) => c.uid)).size, "task")} changed on both sides.`, "Decide now", "Later", "Decide"))) return;
  let decided = 0;
  for (const c of open) {
    const task = state.tasks.find((t) => t.uid === c.uid);
    if (!task) continue;
    const mine = c.field === "deleted" ? (task.deleted_at != null ? "deleted" : "changed") : sync.show(sync.taskFields(doc, task), c.field);
    const keep = await ask(`${sync.fieldLabel(c.field)}\nMine: ${sync.valueText(c.field, mine)}\n${pc.name}: ${sync.valueText(c.field, c.remote)}`, "Keep mine", `Take ${pc.name}'s`, task.text);
    if (sync.resolveConflict(doc, pc.id, c.uid, c.field, !keep, nowSecs())) decided += 1;
  }
  persist();
  render();
  if (decided) toast(`Decided ${plural(decided, "difference")}.`);
}

async function applyMessage(msg) {
  try {
    const report = sync.receiveMessage(syncDocument(), msg, nowSecs());
    notePc({ id: msg.device, name: msg.name });
    persist();
    render();
    const pc = pcPartner();
    const n = msg.entries.length;
    toast(`Got ${plural(n, "task")} from ${pc.name}: ${report.created} new, ${report.updated} changed, ${report.deleted} deleted.`);
    showHint(sync.hintText(report, "the phone", "the PC"));
    await decideConflicts(pc);
  } catch (error) {
    toast(error.message);
  }
}

async function openSheet() {
  const pc = pcPartner();
  if (pc) return openSyncSheet(pc);
  els.done.textContent = "Done, did it work?";
  els.syncStatus.hidden = true;
  const lines = sendable();
  const tasks = lapTasks();
  if (!lines.length && !tasks.length) return;
  const { frames } = await encodeSync(
    lines.map((l) => ({ id: l.id, text: l.text, created: l.created, state: lineState(l), at: lineAt(l), note: lineNote(l) })),
    tasks,
    undefined,
    { stamp: state.laptop.stamp, dbId: state.laptop.dbId || null, held: state.laptop.entries.map((e) => ({ id: e.id, mod: e.mod })), wins: Object.entries(state.wins).filter(([id]) => lines.some((l) => l.id === id)).map(([id, seen]) => ({ id, seen })) },
    { exe: state.knownExe, app: appVersion },
    me(),
  );
  const what = [lines.length ? plural(lines.length, "line") : "", tasks.length ? plural(tasks.length, "PC task") : ""].filter(Boolean).join(", ");
  state.sentWhat = what; // the PC answers Received with the same counts
  state.sent = lines.map((l) => l.id);
  state.sentAt = Object.fromEntries(lines.map((l) => [l.id, lineAt(l)]));
  state.sentTasks = tasks.map(({ id, text, state: st, important, snooze, note }) => ({ id, snap: { text, state: st, important, snooze, note } }));
  persist();
  render();
  let i = 0;
  const show = () => {
    const q = qrcode(0, "M");
    q.addData(frames[i], "Byte");
    q.make();
    els.qr.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    els.qrCount.textContent = what;
    els.qrInfo.textContent = frames.length > 1 ? `code ${i + 1} of ${frames.length}, cycling` : "one code";
    i = (i + 1) % frames.length;
  };
  show();
  els.sheet.hidden = false;
  if (frames.length > 1) cycle = setInterval(show, 250);
  try { wake = await navigator.wakeLock?.request("screen"); } catch { /* optional */ }
}

function closeSheet() {
  sheetMode = "";
  clearInterval(cycle);
  cycle = null;
  els.sheet.hidden = true;
  setTimeout(() => { if (els.sheet.hidden) els.qr.replaceChildren(); }, FADE_MS + 50); // after the fade
  wake?.release?.().catch(() => {});
  wake = null;
}

async function dropSent() {
  const sent = new Set(state.sent);
  const gone = state.lines.filter((l) => sent.has(l.id));
  const tasks = state.sentTasks.filter((t) => state.laptop.entries.some((e) => e.id === t.id));
  if (!gone.length && !tasks.length) return;
  const what = [gone.length ? plural(gone.length, "line") : "", tasks.length ? plural(tasks.length, "PC task") : ""].filter(Boolean).join(", ");
  if (!(await ask("Did the PC say Received with these counts?\nIf it said Incomplete or asked you to decide, answer Not yet.", "Yes, it did", "Not yet", `Sent: ${state.sentWhat || what}`))) return;
  // The laptop has them now. A line stays on the phone: a later change on either side syncs again.
  for (const l of gone) { l.synced = state.sentAt[l.id] ?? lineAt(l); delete state.wins[l.id]; }
  const stamp = Math.floor(Date.now() / 1000);
  for (const t of tasks) {
    const e = state.laptop.entries.find((x) => x.id === t.id);
    if (!e) continue;
    // Done and dropped tasks are closed on the laptop now: they leave the phone unless changed again since.
    if ((t.snap.state === "done" || t.snap.state === "dropped") && lapState(e) === t.snap.state) {
      state.laptop.entries = state.laptop.entries.filter((x) => x !== e);
      delete state.notes["laptop:" + e.id];
      continue;
    }
    e.base = { status: t.snap.state, important: t.snap.important, snooze: t.snap.snooze, text: t.snap.text, note: t.snap.note };
    e.mod = stamp; // the laptop's change time is now at or before this
  }
  state.sent = [];
  state.sentWhat = "";
  state.sentAt = {};
  state.sentTasks = [];
  persist();
  render();
  toast(`${what} synced.`);
}

// Brings back the most recently dropped batch. They stay marked unsent, so a new scan sends them again
// (the laptop skips ids it already has).
function undoDrop() {
  if (!state.dropped.length) return;
  const at = Math.max(...state.dropped.map((l) => l.droppedAt));
  const back = state.dropped.filter((l) => l.droppedAt === at);
  state.dropped = state.dropped.filter((l) => l.droppedAt !== at);
  for (const l of back) l.droppedAt = null;
  state.lines.push(...back);
  state.lines.sort((a, b) => a.created - b.created);
  persist();
  render();
  toast(`${plural(back.length, "line")} back on the list.`);
}

function chipAction() {
  const pending = state.sentTasks.some((t) => state.laptop.entries.some((e) => e.id === t.id));
  if (pending || state.sent.some((id) => state.lines.some((l) => l.id === id))) dropSent();
  else undoDrop();
}

// ---- get from laptop: the camera reads the codes the laptop shows
let scanStream = null;
let scanTimer = null;
let scanBusy = false;
const collector = new FrameCollector(["L1", "L2", "L3", "v7"]);

async function openScan() {
  collector.reset();
  els.scanBar.style.width = "0";
  els.scanInfo.textContent = "Starting the camera…";
  els.scan.hidden = false;
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
  } catch {
    els.scanInfo.textContent = "No camera access. Allow the camera for this page, then try again.";
    return;
  }
  if (els.scan.hidden) { stopScan(); return; }
  els.scanVideo.srcObject = scanStream;
  await els.scanVideo.play().catch(() => {});
  els.scanInfo.textContent = "In TinkerBell: Phone, Send to phone. Hold steady.";
  scanTimer = setInterval(scanTick, 120);
}

function stopScan() {
  clearInterval(scanTimer);
  scanTimer = null;
  scanStream?.getTracks().forEach((t) => t.stop());
  scanStream = null;
  els.scanVideo.srcObject = null;
}

function closeScan() { stopScan(); els.scan.hidden = true; }

async function scanTick() {
  const v = els.scanVideo;
  if (scanBusy || !v.videoWidth) return;
  scanBusy = true;
  try {
    const c = els.scanCanvas;
    c.width = v.videoWidth;
    c.height = v.videoHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(v, 0, 0);
    const code = globalThis.jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: "dontInvert" });
    if (!code) return;
    if (code.data.startsWith('{') && code.data.includes('"tinkerbell_pair"')) {
      closeScan(); await pairWifi(code.data); return;
    }
    const r = await collector.add(code.data);
    if (r.status === "progress") {
      els.scanBar.style.width = `${(r.got / r.count) * 100}%`;
      els.scanInfo.textContent = `${r.got} of ${r.count} codes.`;
    } else if (r.status === "error") {
      els.scanBar.style.width = "0";
      els.scanInfo.textContent =
        r.reason === "version"
          ? "This code uses a format this app does not know. Check that the app and TinkerBell for PC are both up to date."
          : "That code was damaged or not from the PC. Keep pointing, it tries again.";
    } else if (r.status === "done") {
      closeScan();
      if (r.sync) await applyMessage(r.sync);
      else {
        // An older-format transfer from a PC that speaks the sync message: from now on Send to PC uses it.
        if (r.outbox.peer) notePc(r.outbox.peer);
        applyOutbox(r.outbox);
      }
    }
  } finally {
    scanBusy = false;
  }
}

// The laptop's lists replace the phone's. Entries stay on the phone until ticked and confirmed,
// so one the laptop no longer lists (confirmed there) is kept; ticks are kept too.
function applyOutbox(o) {
  const old = new Map(state.laptop.entries.map((e) => [e.id, e]));
  // The laptop's values replace the phone's, except what the phone changed and has not sent yet.
  const incoming = o.entries.map((e) => {
    const was = old.get(e.id);
    // A copy that is not newer than the phone's own is refused: the laptop sends its entries every time.
    if (was && e.modified && e.modified <= (was.mod || 0)) return was;
    const base = { status: e.waiting ? "waiting" : "open", important: !!e.important, snooze: e.snooze || null, text: e.text, note: e.note || "" };
    const cur = { ...base };
    delete cur.note;
    if (was) for (const k of Object.keys(cur)) if (was[k] !== was.base[k]) cur[k] = was[k];
    // The note lives in state.notes: the laptop's wins unless the phone changed it and has not sent it yet.
    if (!was || lapNote(was) === (was.base.note || "")) {
      if (base.note) state.notes["laptop:" + e.id] = base.note;
      else delete state.notes["laptop:" + e.id];
    }
    const timing = Math.max(e.timing ?? e.modified ?? 0, was?.timing || 0);
    if (was) {
      const done = was.done;
      Object.assign(was, { due: e.due, ...cur, base, mod: e.modified || 0, timing });
      if (done) was.done = true;
      return was;
    }
    return { id: e.id, due: e.due, done: false, ...cur, base, mod: e.modified || 0, at: 0, timing };
  });
  const fresh = incoming.filter((e) => !old.has(e.id)).length;
  const ids = new Set(incoming.map((e) => e.id));
  state.laptop.stamp = o.stamp || null;
  state.laptop.dbId = o.dbId || null;
  state.laptop.tags = o.tags;
  state.laptop.persons = o.persons;
  state.laptop.entries = [...incoming, ...state.laptop.entries.filter((e) => !ids.has(e.id))];
  persist();
  if (incoming.length && filter.status === "done") filter.status = "open";
  render();
  renderSuggest();
  // A big green Received with the entry count the PC showed before, then a short summary.
  const newOnes = incoming.filter((e) => !old.has(e.id)).map((e) => `• ${e.text.length > 40 ? e.text.slice(0, 39) + "…" : e.text}`);
  const more = fresh > 5 ? [`… and ${fresh - 5} more`] : [];
  const hint = updateHint(o.pc);
  persist();
  ask(
    [`${plural(o.tags.length, "tag")}, ${plural(o.persons.length, "person", "people")}, ${plural(fresh, "new entry", "new entries")}.`, ...newOnes.slice(0, 5), ...more, ...(hint ? ["", hint] : [])].join("\n"),
    "Got it",
    "",
    `Received: ${plural(o.entries.length, "entry", "entries")}`,
    "ok",
  ).then(() => offerBack(o.lines || []));
}

// Phone lines the PC changed since the last agreement (tagged FromPhone there): one sheet, the newer change wins.
// Both sides changed: the newer stamp is pre-selected; a phone win is sent back marked, so the PC does not ask again.
async function offerBack(pcLines) {
  const plan = planBack(pcLines, state.lines, lineNote, lineState);
  if (!plan.length) return;
  const lineOf = (x) => state.lines.find((l) => l.id === x.id);
  const rows = plan.slice(0, 5).map((x) => `• ${brief(lineOf(x).text)}${x.conflict ? (x.newest === "pc" ? " (PC is newer)" : " (phone is newer)") : ""}`);
  const more = plan.length > 5 ? [`… and ${plan.length - 5} more`] : [];
  const text = ["Update these lines from the PC? Where both changed, the newer change wins.", ...rows, ...more].join("\n");
  if (!(await ask(text, "Update", "Not now", `${plural(plan.length, "line")} changed on the PC`))) return;
  let n = 0;
  for (const x of plan) {
    const l = lineOf(x);
    if (x.newest === "phone") { state.wins[l.id] = x.pc.modified; continue; }
    const p = x.pc;
    const at = p.modified * 1000;
    if (bareText(l.text) !== p.text) l.text = retext(l.text, p.text);
    l.drop = p.state === "dropped" ? at : null;
    l.done = p.state === "done" ? at : null;
    l.waiting = p.state === "waiting";
    if (p.note) state.notes["own:" + l.id] = p.note;
    else delete state.notes["own:" + l.id];
    l.at = Date.now(); // sent back with the next Send to PC, so the PC knows the phone agrees
    state.sent = state.sent.filter((id) => id !== l.id);
    delete state.wins[l.id];
    n += 1;
  }
  persist();
  render();
  renderSuggest();
  toast(n ? `${plural(n, "line")} updated from the PC.` : "Kept your phone version.");
}

els.get.addEventListener("click", openScan);
els.scanClose.addEventListener("click", closeScan);

els.send.addEventListener("click", openSheet);
els.closeSheet.addEventListener("click", async () => { const sync7 = sheetMode === "sync"; closeSheet(); if (!sync7) await dropSent(); });
els.done.addEventListener("click", async () => { const sync7 = sheetMode === "sync"; closeSheet(); if (!sync7) await dropSent(); });
els.hintClose.addEventListener("click", () => showHint(""));
els.clearSent.addEventListener("click", chipAction);

// ---- own line text: an edited line keeps its id; the laptop sees the newer change by its time stamp
function setOwnText(l, text) {
  l.text = text;
  l.at = Date.now();
}

// ---- focus view: one task, big, with its actions, tags and notes
let focusKey = null; // "own:<id>" or "laptop:<id>"

function focusItem() {
  return focusKey ? allItems().find((it) => it.kind + ":" + it.id === focusKey) || null : null;
}

function openFocus(kind, id) {
  focusKey = kind + ":" + id;
  els.fcNote.value = state.notes[focusKey] || "";
  els.fcTag.value = "";
  const t=findTask(state.tasks,focusKey);
  const next=new Date(); do {next.setDate(next.getDate()+1);} while([0,6].includes(next.getDay()));
  $('fc-calendar-date').value=t?.due_date ?? (t?.follow_up_at ? localToday(new Date(t.follow_up_at*1000)) : localToday(next));
  renderFocus();
  if (!focusKey) return;
  els.focus.querySelector(".card").scrollTop = 0;
  els.focus.hidden = false;
}

function closeFocus() {
  focusKey = null;
  els.focus.hidden = true;
  els.fcNote.blur();
}

function renderFocus() {
  const it = focusItem();
  if (!it) { closeFocus(); return; }
  const own = it.kind === "own";
  const closed = it.dropped; // deleted tasks must be restored before editing
  const now = Math.floor(Date.now() / 1000);
  els.fcSource.textContent = own ? "Made on this phone" : "From the PC";
  const bang = document.createElement("span");
  bang.className = "imp on";
  bang.textContent = "!";
  bang.setAttribute("aria-label", "Important");
  if (!els.fcText.querySelector("textarea")) els.fcText.replaceChildren(...(it.important ? [bang] : []), ...richText(it.text, true));
  const due = dueLabel(it.when, now);
  els.fcMeta.textContent = [it.dropped ? "Deleted" : it.done ? "Done" : it.waiting ? "Waiting" : "Open", !it.done && it.when ? due.text : ""].filter(Boolean).join(" · ");
  const cur = it.dropped ? "dropped" : it.done ? "done" : it.waiting ? "waiting" : "open";
  for (const b of els.fcStatus.querySelectorAll("button")) b.classList.toggle("on", b.dataset.st === cur);
  els.fcRestore.hidden = !(it.done || it.dropped);
  els.fcRow1.hidden = closed;
  els.fcRow2.hidden = own || closed;
  els.fcDelete.hidden = !own;
  els.fcNext.hidden = !(filter.status === "brief" && it.brief !== null);
  els.fcImp.textContent = "Important";
  els.fcImp.setAttribute("aria-pressed", String(it.important));
  els.fcImp.classList.toggle("on", it.important);
  const task = findTask(state.tasks, focusKey);
  if (!task) return;
  renderKeepMine(task);
  els.fcTags.replaceChildren(...task.tags.map((name) => editChip(name, () => saveTaskPatch({ tags: task.tags.filter((n) => n !== name) }, 'Tag removed'))));
  if (document.activeElement !== els.fcNote) els.fcNote.value = task.description;
  renderAttachments(task, it);
  renderTaskFields(task);
}

// "Keep my changes on this phone" (owner rule, 2026-12-21): the task stays one task, the PC's changes still arrive,
// the phone's own never go to the PC. Shown for tasks the PC knows or will know; off when there is no PC yet.
function renderKeepMine(task) {
  const pc = pcPartner();
  const link = pc ? state.syncEngine?.partners?.[pc.id]?.links?.[task.uid] : null;
  const shown = !!pc && (!!link || task.origin === "phone");
  els.fcKeep.hidden = !shown;
  if (!shown) return;
  const on = !!link?.mine;
  els.fcKeep.classList.toggle("on", on);
  els.fcKeep.setAttribute("aria-pressed", String(on));
  els.fcKeep.innerHTML = phoneIconSvg(on ? "to_phone" : link ? "both" : "pending", 1.4);
}
els.fcKeep.addEventListener("click", () => {
  const pc = pcPartner();
  const task = findTask(state.tasks, focusKey);
  if (!pc || !task) return;
  const link = state.syncEngine?.partners?.[pc.id]?.links?.[task.uid];
  sync.setKeepMine(syncDocument(), pc.id, task, !link?.mine);
  persist();
  renderFocus();
});

// The phone mark of a list row: a fixed slot between the box and the text once a PC is known (empty for tasks that are
// not on the PC), so every row's text starts at the same place. Laptop entries are the PC's own list: no mark.
function markFor(it) {
  const slot = document.createElement("span");
  slot.className = "phone-slot";
  const task = it.kind === "own" ? findTask(state.tasks, it.kind + ":" + it.id) : null;
  const st = task ? sync.phoneMark(syncDocument(), pcPartner().id, task) : null;
  if (st) {
    slot.classList.add(st);
    slot.innerHTML = phoneIconSvg(st);
  }
  return slot;
}

function editChip(name, run) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'chip-tag secondary';
  b.textContent = name + ' ✕'; b.setAttribute('aria-label', 'Remove ' + name); b.onclick = run; return b;
}
function saveTaskPatch(patch, message = 'Task changed') {
  const task = findTask(state.tasks, focusKey);
  if (!task) return false;
  const before = JSON.parse(JSON.stringify(task));
  const related = state.tasks.filter((t) => t !== task && t.schedule?.id && t.schedule.id === task.schedule?.id);
  const schedules = related.map((t) => [t, JSON.parse(JSON.stringify({repeat:t.repeat, schedule:t.schedule}))]);
  try { Object.assign(task, editTask(task, patch)); } catch (e) { toast(e.message); return false; }
  if ('repeat' in patch) for (const t of related) { t.repeat = task.repeat; t.schedule = task.schedule; t.modified_at = task.modified_at; t.sync.phone_changed = task.sync.phone_changed; }
  if (!persist()) { Object.assign(task, before); for (const [t, old] of schedules) Object.assign(t, old); return false; }
  render();
  toast(`${message}: ${brief(task.text)}`, { label: 'Undo', run: () => {
    const stamp = Date.now(); Object.assign(task, before); task.modified_at = stamp / 1000; task.sync.phone_changed = stamp;
    for (const [t, old] of schedules) { Object.assign(t, old); t.modified_at = stamp / 1000; t.sync.phone_changed = stamp; }
    persist(); render();
  }});
  return true;
}
els.fcTagForm.addEventListener('submit', (e) => {
  e.preventDefault(); const t = findTask(state.tasks, focusKey); const tag = els.fcTag.value.trim().replace(/^#/, '');
  if (t && tag && saveTaskPatch({tags:[...t.tags, tag]}, 'Tag added')) { if (!state.mine.tags.includes(tag)) state.mine.tags.push(tag); els.fcTag.value = ''; persist(); }
});
els.fcNote.addEventListener('input', () => {
  const t = findTask(state.tasks, focusKey); if (!t) return;
  t.description = els.fcNote.value; t.modified_at = Date.now()/1000; t.sync.phone_changed = Date.now(); persist();
});
const fieldDate = (seconds) => seconds ? `${localToday(new Date(seconds*1000))}T${String(new Date(seconds*1000).getHours()).padStart(2,'0')}:${String(new Date(seconds*1000).getMinutes()).padStart(2,'0')}` : '';
function renderTaskFields(t) {
  const set = (id, value) => { if (document.activeElement !== $(id)) $(id).value = value ?? ''; };
  $('fc-private').checked = t.private; $('fc-review').checked = t.inbox;
  set('fc-due', t.due_date ?? (t.follow_up_at ? localToday(new Date(t.follow_up_at*1000)) : ''));
  set('fc-snooze', fieldDate(t.snooze_until)); set('fc-handed', t.handed_to); set('fc-followup', fieldDate(t.follow_up_at));
  $('fc-snooze-info').textContent = t.snooze_never ? "Don't remind me" : t.snooze_until ? dueLabel(t.snooze_until, Date.now()/1000).text : 'Not snoozed';
  $('fc-people').replaceChildren(...t.persons.map((n) => editChip(n, () => saveTaskPatch({persons:t.persons.filter((v) => v !== n)}, 'Person removed'))));
  set('fc-repeat', t.repeat?.kind); set('fc-weekday', t.repeat?.weekday ?? 1); set('fc-monthday', t.repeat?.month_day ?? new Date().getDate());
  $('fc-weekday-label').hidden = t.repeat?.kind !== 'weekly'; $('fc-monthday-label').hidden = t.repeat?.kind !== 'monthly';
  $('fc-repeat-pause').hidden = !t.schedule; $('fc-repeat-pause').textContent = t.schedule?.paused ? 'Resume repeat' : 'Pause repeat';
  $('fc-repeat-info').textContent = t.schedule ? (t.schedule.paused ? 'Paused' : 'Next copy: ' + t.schedule.next_date) : 'Fixed schedule; short months use their last day.';
  $('fc-calendar-private').hidden = !t.private; $('fc-calendar-fields').hidden = t.private;
  $('fc-fields').querySelectorAll('input,select,button').forEach((el) => { el.disabled = !!t.deleted_at; });
}
for (const [id, prop] of [['fc-private','private'],['fc-review','inbox']]) $(id).onchange = () => saveTaskPatch({[prop]:$(id).checked});
$('fc-due').onchange = () => { if ($('fc-due').value) saveTaskPatch({due_date:$('fc-due').value}, 'Due date changed'); };
$('fc-due-clear').onclick = () => saveTaskPatch({due_date:null}, 'Due date cleared');
for (const [choice,label] of [...SNOOZE_CHOICES, ['never', "Don't remind me"], ['clear', 'Clear snooze']]) {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'secondary'; b.textContent = label;
  b.onclick = () => saveTaskPatch({snooze_until:snoozeUntil(choice, Math.floor(Date.now()/1000)), snooze_never:choice === 'never'}, 'Snooze changed'); $('fc-snooze-choices').append(b);
}
for (const [id, prop] of [['fc-snooze','snooze_until'],['fc-followup','follow_up_at']]) $(id).onchange = () => {
  if (!$(id).value) return;
  try { const [day,time] = $(id).value.split('T'); saveTaskPatch({[prop]:dateSeconds(day,time), ...(prop === 'snooze_until' ? {snooze_never:false} : {due_date:day})}); } catch (e) { toast(e.message); }
};
$('fc-followup-clear').onclick = () => saveTaskPatch({follow_up_at:null,due_date:null}, 'Follow-up cleared');
$('fc-handed').onchange = () => saveTaskPatch({handed_to:$('fc-handed').value.trim() || null}, 'Hand-off changed');
$('fc-personform').onsubmit = (e) => { e.preventDefault(); const t = findTask(state.tasks,focusKey); const n = $('fc-person').value.trim();
  if (t && n && saveTaskPatch({persons:[...t.persons,n]}, 'Person added')) { if (!state.mine.persons.includes(n)) state.mine.persons.push(n); $('fc-person').value=''; persist(); }
};
for (const id of ['fc-repeat','fc-weekday','fc-monthday']) $(id).onchange = () => {
  const kind=$('fc-repeat').value;
  saveTaskPatch({repeat:kind ? {kind,weekday:kind === 'weekly' ? +$('fc-weekday').value : null,month_day:kind === 'monthly' ? +$('fc-monthday').value : null} : null}, 'Repeat changed');
};
$('fc-repeat-pause').onclick = () => {
  const t=findTask(state.tasks,focusKey); if (!t?.schedule) return;
  const paused=!t.schedule.paused; const before=JSON.parse(JSON.stringify(t.schedule));
  const rows=state.tasks.filter((v) => v.schedule?.id === t.schedule.id);
  for (const v of rows) { v.schedule={...v.schedule,paused,asked:false,next_date:paused ? v.schedule.next_date : nextDate(v.schedule.rule,localToday())}; v.modified_at=Date.now()/1000; v.sync.phone_changed=Date.now(); }
  if (persist()) { render(); toast(paused ? 'Repeat paused' : 'Repeat resumed', {label:'Undo',run:() => {for(const v of rows) {v.schedule=before; v.modified_at=Date.now()/1000;v.sync.phone_changed=Date.now();} persist();render();}}); }
};
$('fc-calendar').onclick = async () => {
  try {
    const t=findTask(state.tasks,focusKey); if(!t) return;
    const data=calendarFile(t,$('fc-calendar-date').value,$('fc-calendar-time').value,+$('fc-calendar-minutes').value);
    const fs=native('Filesystem'), share=native('Share');
    if(cap?.isNativePlatform?.()) {
      if(!fs || !share) throw Error('Calendar sharing is unavailable in this app build.');
      const path='calendar/task.ics';
      const file=await fs.writeFile({path,data,directory:'CACHE',encoding:'utf8',recursive:true});
      await share.share({title:'Add to calendar',files:[file.uri],dialogTitle:'Open with your calendar'});
    } else {
      const url=URL.createObjectURL(new Blob([data],{type:'text/calendar;charset=utf-8'}));
      const a=document.createElement('a');a.href=url;a.download='task.ics';a.click();setTimeout(() => URL.revokeObjectURL(url),60000);
    }
  } catch(e) { toast('Could not open calendar: ' + e.message); }
};
let repeatQuestionOpen=false;
function tickRepeats() {
  if(repeatQuestionOpen) return;
  const before=JSON.stringify(state.tasks);
  const {copies,questions}=advanceRepeats(state.tasks,Math.floor(Date.now()/1000),newId);
  // Push through the existing collections so views keep wrapping canonical records.
  for(const t of copies) state.lines.push(taskViews({tasks:[t],laptop:{}}).lines[0]);
  if(JSON.stringify(state.tasks)!==before) {persist();render();}
  if(!questions.length || topLayer(openLayers())) return;
  const q=questions[0]; repeatQuestionOpen=true;
  ask(`${brief(q.task.text)} has ${q.count} open copies.`, 'Pause', 'Keep going', 'Pause this schedule?').then(finish);
  function finish(paused) {for(const t of state.tasks.filter((t)=>t.schedule?.id===q.id)) {t.schedule.paused=paused;t.schedule.asked=true;t.modified_at=Date.now()/1000;t.sync.phone_changed=Date.now();}repeatQuestionOpen=false;persist();render();}
}
setTimeout(tickRepeats, 600); setInterval(tickRepeats,60000);
document.addEventListener('visibilitychange',()=> {if(!document.hidden) tickRepeats();});

// One status row for every task: Open, Waiting, Done, Dropped. The lit one is the current status.
function setStatusOf(it, st) {
  const cur = it.dropped ? "dropped" : it.done ? "done" : it.waiting ? "waiting" : "open";
  if (st === cur) return;
  if (st === 'dropped') {
    if (it.kind === 'own') { closeFocus(); dropOwn(it.id); }
    else { const e=state.laptop.entries.find((v)=>String(v.id)===it.id); change(e,'status','dropped',`Deleted: ${brief(it.text)}`); }
    return;
  }
  const t=findTask(state.tasks,focusKey); if(!t) return;
  if(!saveTaskPatch({status:st}, 'Status changed')) return;
  if(st==='done') closeFocus();

}

els.fcRestore.addEventListener("click", () => { const it = focusItem(); if (it) setStatusOf(it, "open"); });
els.fcStatus.addEventListener("click", (ev) => {
  const b = ev.target.closest("button[data-st]");
  const it = focusItem();
  if (b && it) setStatusOf(it, b.dataset.st);
});

// The title edits in place: tap it (or Edit text), type, Enter or tap away to keep, Escape to cancel.
function editTitle() {
  const it = focusItem();
  if (!it || it.dropped || els.fcText.querySelector("textarea")) return;
  const raw = findTask(state.tasks, focusKey)?.text;
  if (raw === undefined) return;
  const box = document.createElement("textarea");
  box.className = "fc-title-edit";
  box.value = raw;
  box.rows = 2;
  box.enterKeyHint = "done";
  box.setAttribute("aria-label", "Task title");
  let finished = false;
  const finish = (keep) => {
    if (finished) return;
    finished = true;
    const text = clean(box.value);
    if (keep && text && text !== raw) {
      if (!saveTaskPatch(titlePatch(text, localToday(), findTask(state.tasks, focusKey)), 'Title changed')) { finished=false; box.focus(); return; }
    }
    if (finished) { box.remove(); renderFocus(); }
  };
  box.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
    else if (ev.key === "Escape") finish(false);
  });
  box.addEventListener("blur", () => finish(true));
  els.fcText.replaceChildren(box);
  box.focus();
  box.setSelectionRange(box.value.length, box.value.length);
}
els.fcText.addEventListener("click", editTitle);
els.fcEdit.addEventListener("click", editTitle);

els.fcImp.addEventListener('click', () => {const t=findTask(state.tasks,focusKey);if(t) saveTaskPatch({important:!t.important}, t.important ? 'Importance removed' : 'Marked important');});

els.fcMore.addEventListener("click", () => {
  const it = focusItem();
  if (it?.kind === "laptop") openActions(it.id);
});

// Brief triage: "Reviewed, next" takes the entry out of today's brief and opens the next one (same as the PC's Next).
els.fcNext.addEventListener("click", () => {
  const key = focusKey;
  if (!key) return;
  const order = allItems().filter((it) => it.brief !== null).sort((x, y) => briefRank(x.brief) - briefRank(y.brief)).map((it) => it.kind + ":" + it.id);
  const i = order.indexOf(key);
  const others = order.filter((k) => k !== key);
  const nextKey = others[i] ?? others[i - 1] ?? null;
  (state.briefSeen ??= {})[key] = Math.floor(Date.now() / 1000);
  persist();
  if (nextKey) {
    const [kind, ...id] = nextKey.split(":");
    openFocus(kind, id.join(":"));
  } else {
    closeFocus();
    toast("Brief done. Nothing left for today.");
  }
  render();
});
els.fcDelete.addEventListener("click", () => {
  const it = focusItem();
  if (it?.kind !== "own") return;
  closeFocus();
  removeLine(it.id);
});

els.fcBack.addEventListener("click", closeFocus);

// ---- hamburger menu: task list views, tags, sync, help, about
function openDrawer() {
  closeCompose();
  els.field.blur();
  renderDrawer();
  els.drawer.hidden = false;
}
function closeDrawer() { els.drawer.hidden = true; }

function showView(next) {
  if (next.status === "brief") { closeDrawer(); closeCompose(); els.field.blur(); briefView.open(); return; }
  captureTop = [];
  Object.assign(filter, { status: "open", source: "all", tag: "", person: "", due: false, imp: false, q: "" }, next);
  els.search.value = "";
  render();
  closeDrawer();
}

// End of day: every Done task not celebrated since it was closed, grouped by the day it was done (same rule as the PC).
async function endOfDay() {
  const plan = endOfDayPlan(state.tasks);
  const today = localToday();
  if (!plan.length) { await ask("Nothing finished since the last End of day.", "Close", "", "End of day"); return; }
  const n = plan.reduce((k, d) => k + d.items.length, 0);
  const text = plan.map((d) => dayName(d.day, today) + "\n" + d.items.map((i) => "• " + brief(i.label)).join("\n")).join("\n\n");
  if (!(await ask(text, "Celebrate", "Close", `End of day: ${plural(n, "task")} finished`))) return;
  markCelebrated(state.tasks, plan, Date.now() / 1000);
  persist();
  showView({ status: "done" });
  plan.flatMap((d) => d.items).slice(0, 12).forEach((i, k) => setTimeout(() => cheer(i.key.startsWith("phone:") ? "own:" + i.key.slice(6) : "laptop:" + i.key.slice(3)), 120 * k));
}

function renderDrawer() {
  const items = allItems();
  const open = (it) => !it.done && !it.dropped;
  const pure = filter.source === "all" && !filter.tag && !filter.due && !filter.imp && !filter.q;
  const item = (label, count, on, run, disabled = false) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "item" + (on ? " on" : "");
    b.disabled = disabled;
    const name = document.createElement("span");
    name.textContent = label;
    b.append(name);
    if (count !== null) {
      const n = document.createElement("span");
      n.className = "count";
      n.textContent = String(count);
      b.append(n);
    }
    b.addEventListener("click", run);
    return b;
  };
  const head = (text) => {
    const h = document.createElement("h3");
    h.textContent = text;
    return h;
  };
  const top = document.createElement("div");
  top.className = "drawer-head";
  const logo = document.createElement("img");
  logo.className = "logo";
  logo.src = "logo.png";
  logo.alt = "";
  const title = document.createElement("h1");
  title.textContent = "TinkerBell Pocket";
  top.append(logo, title);

  const views = [
    ["brief", "Brief", items.filter((it) => it.brief !== null).length],
    ["today", "Today", items.filter((it) => it.today && !it.done && !it.dropped).length],
    ["open", "Open", items.filter(open).length],
    ["waiting", "Waiting", items.filter((it) => open(it) && it.waiting).length],
    ["done", "Done", items.filter((it) => it.done && !it.dropped).length],
    ["dropped", "Deleted", items.filter((it) => it.dropped).length],
    ["all", "All", items.length],
  ];
  const tagCount = new Map();
  for (const l of state.lines) for (const t of tagsOf(l.text)) tagCount.set(t, (tagCount.get(t) || 0) + 1);
  const tags = [...tagCount].sort((a, b) => a[0].localeCompare(b[0]));
  const toSend = Number(/\((\d+)\)/.exec(els.send.textContent)?.[1] || 0);

  // The task list is a compact grid; the App section stays pinned at the bottom, so Settings, Help and About never scroll away.
  const grid = document.createElement("div");
  grid.className = "grid";
  grid.append(
    ...views.map(([v, label, n]) => item(label, n, pure && !filter.imp && filter.status === v, () => showView({ status: v }))),
    item("Important", items.filter((it) => open(it) && it.important).length, filter.imp && !filter.tag && filter.source === "all" && !filter.due && !filter.q, () => showView({ imp: true })),
  );
  const scroll = document.createElement("div");
  scroll.className = "drawer-scroll";
  scroll.append(
    head("Task list"),
    grid,
    head("Sort"),
    ...SORTS.map(([key, label]) => item(label, null, state.settings.sort === key, () => { state.settings.sort = key; persist(); render(); renderDrawer(); })),
    head("Done"),
    item("End of day", endOfDayPlan(state.tasks).reduce((n, d) => n + d.items.length, 0) || null, false, () => { closeDrawer(); endOfDay(); }),
    head("Tags"),
    ...(tags.length
      ? tags.map(([t, n]) => item("#" + t, n, filter.tag === t, () => showView({ status: "all", tag: t })))
      : [Object.assign(document.createElement("p"), { className: "none", textContent: "No tags yet. Type #tag in a line." })]),
    head("PC"),
    item("Send to PC", toSend || null, false, () => { closeDrawer(); openSheet(); }, els.send.disabled),
    item("Get from PC", null, false, () => { closeDrawer(); openScan(); }),
  );
  const foot = document.createElement("div");
  foot.className = "drawer-foot";
  foot.append(
    item("Settings", null, false, () => { closeDrawer(); openSettings(); }),
    item("Help", null, false, () => { closeDrawer(); els.help.hidden = false; }),
    item("About", null, false, () => { closeDrawer(); openAbout(); }),
  );
  els.drawerBody.replaceChildren(top, scroll, foot);
}

function openAbout() {
  els.aboutCoffee.hidden = !SHOW_KOFI;
  // The release build writes version.json; the web preview has none and shows the commit of the offline cache.
  fetch("version.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((j) => {
    els.aboutVersion.textContent = j.version;
  }).catch(() => {
    globalThis.caches?.keys().then((keys) => {
      const k = keys.find((x) => x.startsWith("pocket-spark-"));
      if (k) els.aboutVersion.textContent = k.slice("pocket-spark-".length).slice(0, 7);
    }).catch(() => {});
  });
  els.about.hidden = false;
}

// ---- settings: look, feel, start list, housekeeping
function applyTheme() {
  const t = state.settings.theme;
  const dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#17181a" : "#fcfaf4");
  StatusBar?.setStyle({ style: dark ? "DARK" : "LIGHT" }).catch(() => {}); // DARK = light clock for a dark page
}
matchMedia("(prefers-color-scheme: dark)").addEventListener?.("change", applyTheme);

function renderSettings() {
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

// ---- tags, people and folders (PF5): the controls show only in Standalone style
let renaming = null; // { kind, name } or { folder: id }
function renderLists() {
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

function openSettings() {
  renderSettings();
  els.settings.hidden = false;
}

els.stAbout.addEventListener("click", openAbout);
els.stTheme.addEventListener("click", (e) => {
  const t = e.target.closest("button")?.dataset.theme;
  if (!t) return;
  state.settings.theme = t;
  persist();
  applyTheme();
  renderSettings();
});
els.stCelebrate.addEventListener("change", () => { state.settings.celebrate = els.stCelebrate.checked; persist(); });
els.stRemind.addEventListener("change", () => { state.settings.reminders = els.stRemind.checked; persist(); });
els.stWorkdays.addEventListener("change", () => { state.settings.workdaysOnly = els.stWorkdays.checked; persist(); });
els.stDueAt.addEventListener("change", () => { if (els.stDueAt.value) { state.settings.dueAt = els.stDueAt.value; persist(); } else els.stDueAt.value = state.settings.dueAt; });
els.stBriefAt.addEventListener("change", () => { state.settings.briefAt = els.stBriefAt.value; persist(); });
els.stVibrate.addEventListener("change", () => {
  state.settings.vibrate = els.stVibrate.checked;
  persist();
  buzz(20); // a sample, so the switch can be felt
});
els.stStart.addEventListener("change", () => { state.settings.start = els.stStart.value; persist(); });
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
    state = load(r.data);
    if (!persist()) throw Error("the phone could not save it");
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

// ---- overlay lifecycle (UX2): one place for inert, first focus, Tab containment, focus restoration and cleanup.
// It watches the layers' hidden state, so every open and close path (Back, Escape, buttons) behaves the same.
// The order of layers is the Back stack in back.js; no second stack.
briefView = createBriefView({ state: () => state, persist, refresh: render, toast, buzz,
  idle: () => restored && !storageBlocked && !Object.values(openLayers()).some(Boolean) && !els.field.value.trim() });
const fullPages = [els.sheet, els.scan, els.focus, els.help, els.about, els.settings, els.batch];
const layerEl = { briefPrompt: briefView.prompt, briefDeck: briefView.page, ask: els.ask, drawer: els.drawer, actions: els.actSheet, filter: els.fSheet, batch: els.batch, settings: els.settings, about: els.about, help: els.help, focus: els.focus, scan: els.scan, sheet: els.sheet };
const pageBehind = ["header", "nav#filters", "#searchbar", "main", "footer"].map((q) => document.querySelector(q)).filter(Boolean);
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])';
const LAYER_CLOSED = { scan: stopScan }; // work a layer must always undo, whichever way it was closed
const openers = new Map(); // layer -> the element that opened it
let wasOpen = {};
let focusNow = null, focusBefore = null; // the last two focused elements: the opener when a layer moves focus itself
document.addEventListener("focusin", (e) => { if (e.target !== focusNow) { focusBefore = focusNow; focusNow = e.target; } });
const isLive = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
const focusables = (root) => [...root.querySelectorAll(FOCUSABLE)].filter((el) => el.getClientRects().length > 0); // not isLive: a layer fading in is still visibility:hidden for a frame
function firstTarget(key) {
  const el = layerEl[key];
  if (key === "ask") return firstFocus([!els.askNo.hidden && els.askNo, els.askYes]); // Cancel is the safe first target
  return firstFocus([el.querySelector(".page-head button"), focusables(el)[0]]);
}
// A layer that is fading in can still be visibility:hidden for a frame or two, and a hidden element cannot take focus: try now, then once per frame.
function takeFocus(el, layer, tries = 12) {
  if (!el) return;
  el.focus({ preventScroll: true });
  if (document.activeElement === el || tries <= 0) return;
  requestAnimationFrame(() => {
    if (layerEl[layer].hidden || layerEl[layer].contains(document.activeElement) || el.closest("[inert]")) return;
    takeFocus(el, layer, tries - 1);
  });
}
function syncLayers(shown) {
  const open = openLayers();
  const plan = modalPlan(open, topLayer(open));
  for (const k of MODAL_LAYERS) layerEl[k].inert = Boolean(open[k]) && k !== plan.top;
  for (const el of pageBehind) el.inert = plan.pageInert;
  for (const k of MODAL_LAYERS) {
    const now = Boolean(open[k]);
    if (now === Boolean(wasOpen[k])) continue;
    const el = layerEl[k];
    if (now) {
      const a = document.activeElement;
      openers.set(k, a && a !== document.body && !el.contains(a) ? a : focusBefore);
      if (plan.top === k && !el.contains(document.activeElement)) takeFocus(firstTarget(k), k);
    } else {
      LAYER_CLOSED[k]?.();
      const a = document.activeElement;
      const held = !a || a === document.body || el.contains(a);
      if (el.contains(a)) a.blur(); // drops the keyboard of a text field that was open in the layer
      const op = openers.get(k);
      openers.delete(k);
      if (held && op && shouldRestore({
        connected: op.isConnected, inert: Boolean(op.closest("[inert]")), visible: isLive(op),
        textField: op.matches("input:not([type=date]), textarea"), touch: matchMedia("(pointer: coarse)").matches,
      })) op.focus({ preventScroll: true });
      else if (held && plan.top) takeFocus(firstTarget(plan.top), plan.top); // the opener is gone: stay inside the layer that is live now
    }
  }
  wasOpen = open;
  for (const p of shown ?? []) if (fullPages.includes(p) && !p.hidden) p.querySelector(".card").scrollTop = 0;
}
new MutationObserver((muts) => syncLayers(muts.map((m) => m.target)))
  .observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden"], attributeOldValue: false });
document.addEventListener("keydown", (e) => {
  if (e.key !== "Tab") return;
  const open = openLayers();
  const top = modalPlan(open, topLayer(open)).top;
  if (!top) return;
  const to = tabTarget(focusables(layerEl[top]), document.activeElement, e.shiftKey);
  if (to) { e.preventDefault(); to.focus(); }
});

els.menuBtn.addEventListener("click", openDrawer);
els.drawer.addEventListener("click", (e) => { if (e.target === els.drawer) closeDrawer(); });
els.helpClose.addEventListener("click", () => { els.help.hidden = true; });
els.aboutClose.addEventListener("click", () => { els.about.hidden = true; });

persist(); // saves migration only after the recovery copy; waits for a slow native copy
applyTheme();
render();
checkNewExe();
if (!restored) restoring.then(adoptLateRestore);
// Safety net: a change whose own save was missed is still kept when the app goes to the background.
const saveIfChanged = () => { if (body() !== lastBody) persist(); };
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") saveIfChanged(); });
addEventListener("pagehide", saveIfChanged);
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
if (restored) firstRun();
else restoring.then(firstRun);
// Old versions installed a service worker that served stale files. Remove it once.
try {
  navigator.serviceWorker?.getRegistrations().then((rs) => rs.forEach((r) => r.unregister()));
  caches?.keys().then((ks) => ks.forEach((k) => caches.delete(k)));
} catch {}

// ---- LLM batch (LB3): paste an LLM's answer, many lines at once. Off the main screen: Settings -> LLM batch.
// The reader and the prompts are phone/batch.js, shared with the PC. Nothing from the app goes into the prompt.
// The chips are for this paste only. Lines are plain phone lines with fresh ids, so the QR sync treats them like typed
// ones; the duplicate keys (state.batchKeys) never leave the phone.
const bchips = { tags: [], persons: [], due: "", important: false, private: false };
let bRead = { items: [], problems: [], fresh: 0, seen: 0 };

async function copyText(text, done) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const t = document.createElement("textarea"); // a plain page without clipboard access
    t.value = text;
    t.style.cssText = "position:fixed;opacity:0";
    document.body.append(t);
    t.select();
    try { document.execCommand("copy"); } catch {}
    t.remove();
  }
  toast(done);
}

function renderBatchChips() {
  const grid = (el, kind) => {
    const mark = markOf(kind);
    const names = poolOf(kind);
    el.replaceChildren(...names.map((n) => {
      const on = has(bchips[kind], n);
      const b = chip(n, { on, color: nameColor(mark, n) });
      b.setAttribute("aria-pressed", String(on));
      b.addEventListener("click", () => {
        const i = bchips[kind].findIndex((x) => lc(x) === lc(n));
        if (i >= 0) bchips[kind].splice(i, 1); else bchips[kind].push(n);
        renderBatchChips();
      });
      return b;
    }));
  };
  grid(els.bTags, "tags");
  grid(els.bPeople, "persons");
  const flag = (label, on, flip) => { const b = chip(label, { on, cls: "smart" }); b.addEventListener("click", () => { flip(); renderBatchChips(); }); return b; };
  els.bSmart.replaceChildren(
    flag("★ Important", bchips.important, () => { bchips.important = !bchips.important; }),
    flag("Private", bchips.private, () => { bchips.private = !bchips.private; }),
  );
  const pick = (label, val) => { const b = chip(label, { on: bchips.due === val, cls: "pick" }); b.addEventListener("click", () => { bchips.due = bchips.due === val ? "" : val; renderBatchChips(); }); return b; };
  const custom = /^\d{4}-/.test(bchips.due);
  const date = document.createElement("label");
  date.className = "cchip pick" + (custom ? " on" : "");
  const txt = document.createElement("span");
  txt.textContent = custom ? shortDate(bchips.due) : "Date";
  const inp = document.createElement("input");
  inp.type = "date";
  inp.value = custom ? bchips.due : "";
  inp.setAttribute("aria-label", "Pick a due date for every entry");
  inp.addEventListener("change", () => { bchips.due = inp.value ? dueWord(inp.value) : ""; renderBatchChips(); });
  date.append(txt, inp);
  els.bDue.replaceChildren(pick("Today", "today"), pick("Tomorrow", "tomorrow"), pick("Monday", "mon"), date);
}

// Read the box without writing anything: entries, lines that failed, and how many are on the phone already.
// bKept: the failed lines of the batch just added; they stay (with a message) until the next paste.
let bKept = [];
let bDone = "";
function readBatch() {
  const text = els.bPaste.value;
  const parsed = readPaste(text, localToday()); // same reader as the PC, with the due and repeat words checked
  const known = new Set(Object.keys(state.batchKeys));
  const made = batchLines(parsed.items, {}, known, poolOf("tags", true));
  const problems = text.trim() ? parsed.problems : bKept;
  bRead = { items: parsed.items, problems, fresh: made.lines.length, seen: made.skipped };
  const bits = [];
  if (!text.trim()) bits.push(bDone || "Paste the answer above.");
  else {
    bits.push(plural(bRead.fresh, "new entry", "new entries"));
    if (bRead.seen) bits.push(`${bRead.seen} already here`);
    if (bRead.problems.length) bits.push(bRead.problems.length + " not understood");
  }
  els.bInfo.textContent = bits.join(", ") + (bits.length > 1 || bRead.fresh ? "." : "");
  els.bAdd.disabled = bRead.fresh === 0;
  els.bAdd.textContent = bRead.fresh ? `Add ${plural(bRead.fresh, "entry", "entries")}` : "Add entries";
  const last = lastBatch();
  els.bUndo.hidden = !last;
  if (last) els.bUndo.textContent = `Undo last batch (${last.ids.length}, ${new Date(last.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })})`;
  els.bProblemsBtn.hidden = bRead.problems.length === 0;
  if (!bRead.problems.length) els.bProblems.hidden = true;
  els.bProblemsList.replaceChildren(...bRead.problems.map((p) => {
    const li = document.createElement("li");
    li.textContent = p.raw;
    const why = document.createElement("small");
    why.textContent = p.reason;
    li.append(why);
    return li;
  }));
}
function openBatch() {
  bchips.tags = []; bchips.persons = []; bchips.due = ""; bchips.important = false; bchips.private = false;
  els.bPaste.value = "";
  els.bWish.value = "";
  els.bProblems.hidden = true; // the failed lines (bKept) stay until the next paste or Clear list
  renderBatchChips();
  readBatch();
  els.batch.hidden = false;
}
async function addBatch() {
  const chips = { tags: bchips.tags, persons: bchips.persons, due: bchips.due, important: bchips.important, isPrivate: bchips.private, today: localToday() };
  const { lines, skipped } = batchLines(bRead.items, chips, new Set(Object.keys(state.batchKeys)), poolOf("tags", true));
  if (!lines.length) { readBatch(); return; }
  if (!(await ask(`Add ${plural(lines.length, "entry", "entries")} to this phone?`, `Add ${plural(lines.length, "entry", "entries")}`, "Cancel", "Add to this phone"))) return;
  const now = Date.now();
  const ids = [];
  lines.forEach((l, i) => {
    const id = newId();
    ids.push(id);
    state.lines.push({ id, text: l.text, created: now - i, done: null }); // the first entry of the paste is on top
    if (l.description) state.notes["own:" + id] = l.description; // the stored name for descriptions is "notes"
    state.batchKeys[l.key] = id;
  });
  if (filter.status === "done") filter.status = "open"; // the new lines have to be visible
  state.batchLog = [...state.batchLog, { at: now, ids }].slice(-5);
  persist();
  render();
  // The screen stays: the lines that made no entry can still be shown and fixed (Copy fix prompt).
  bKept = bRead.problems;
  const failed = bKept.length;
  bDone = `Added ${plural(lines.length, "entry", "entries")}${skipped ? `, ${skipped} already here` : ""}${failed ? `, ${plural(failed, "line")} not read` : ""}.`;
  els.bPaste.value = "";
  readBatch();
  toast(`Added ${plural(lines.length, "entry", "entries")}${skipped ? `, ${skipped} already here` : ""}.`, { label: "Undo", run: () => undoBatch(ids) });
}
// Undo takes the whole batch back: the lines (never sent yet), their descriptions and their duplicate keys.
function undoBatch(ids) {
  const gone = new Set(ids);
  state.lines = state.lines.filter((l) => !gone.has(l.id));
  for (const id of ids) delete state.notes["own:" + id];
  for (const [k, id] of Object.entries(state.batchKeys)) if (gone.has(id)) delete state.batchKeys[k];
  state.batchLog = state.batchLog.map((b) => ({ at: b.at, ids: b.ids.filter((id) => !gone.has(id)) })).filter((b) => b.ids.length);
  persist();
  render();
  if (!els.batch.hidden) { bDone = ""; readBatch(); }
}
// The newest batch that still has lines here, or null: shown as "Undo last batch" on this screen.
function lastBatch() {
  const here = new Set(state.lines.map((l) => l.id));
  for (let i = state.batchLog.length - 1; i >= 0; i--) {
    const ids = state.batchLog[i].ids.filter((id) => here.has(id));
    if (ids.length) return { at: state.batchLog[i].at, ids };
  }
  return null;
}
async function undoLastBatch() {
  const last = lastBatch();
  if (!last) return;
  if (!(await ask(`Remove the ${plural(last.ids.length, "entry", "entries")} of the batch from ${new Date(last.at).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}? Lines you already deleted stay as they are.`, `Remove ${plural(last.ids.length, "entry", "entries")}`, "Cancel", "Remove the last batch?", "danger"))) return;
  undoBatch(last.ids);
  toast(`Removed ${plural(last.ids.length, "entry", "entries")}.`);
}
els.stBatch.addEventListener("click", openBatch);
// The pasted answer is the form's work: leaving with it unadded asks first. (The wishes only feed the prompt that Copy prompt already took.)
async function leaveBatch() {
  if (els.batch.hidden) return;
  if (els.bPaste.value.trim() && !(await ask("What you pasted here has not been added.", "Leave without adding", "Keep editing", "Leave this page?", "danger"))) return;
  els.batch.hidden = true;
}
els.bBack.addEventListener("click", leaveBatch);
els.bCopy.addEventListener("click", () => copyText(batchPrompt(els.bWish.value), "Prompt copied. Give it to the LLM with your material."));
els.bPaste.addEventListener("input", () => { bKept = []; bDone = ""; readBatch(); });
els.bAdd.addEventListener("click", addBatch);
els.bUndo.addEventListener("click", undoLastBatch);
els.bClear.addEventListener("click", () => { bKept = []; bDone = ""; els.bProblems.hidden = true; readBatch(); });
els.bProblemsBtn.addEventListener("click", () => { els.bProblems.hidden = !els.bProblems.hidden; });
els.bFix.addEventListener("click", () => copyText(fixPrompt(bRead.problems), "Fix prompt copied. Give it to the LLM."));

// ---- Back: the phone's Back button or gesture closes the topmost layer; on the plain list it puts the app away
// (minimize, as Android does since 12: a half-typed line survives). In a plain browser Escape does the same, for tests.
const BACK_CLOSE = {
  briefPrompt: () => briefView.dismiss(),
  briefDeck: () => briefView.close(),
  ask: () => (els.askNo.hidden ? els.askYes : els.askNo).click(),
  drawer: closeDrawer,
  actions: () => { els.actSheet.hidden = true; },
  filter: () => { els.fSheet.hidden = true; },
  batch: leaveBatch,
  settings: () => { els.settings.hidden = true; },
  about: () => { els.about.hidden = true; },
  help: () => { els.help.hidden = true; },
  focus: closeFocus,
  scan: closeScan,
  sheet: () => els.closeSheet.click(), // the same path as Close: it asks whether the PC took the lines
  tour: endTour,
  pop: closePop,
  compose: closeCompose,
  edit: async () => {
    if (clean(els.field.value) === clean(editFrom)) { stopEdit(); return; }
    if (await ask("Your change has not been saved.", "Discard change", "Keep editing", "Discard your change?", "danger")) stopEdit();
    else els.field.focus(); // Keep editing: straight back into the line
  },
};
function openLayers() {
  return {
    briefPrompt: Boolean(briefView && !briefView.prompt.hidden), briefDeck: Boolean(briefView && !briefView.page.hidden),
    ask: !els.ask.hidden, drawer: !els.drawer.hidden, actions: !els.actSheet.hidden, filter: !els.fSheet.hidden,
    batch: !els.batch.hidden, settings: !els.settings.hidden, about: !els.about.hidden, help: !els.help.hidden, focus: !els.focus.hidden,
    scan: !els.scan.hidden, sheet: !els.sheet.hidden, tour: !els.tour.hidden,
    pop: cels.pop.classList.contains("open") || cels.duePop.classList.contains("open"), compose: composeOpen, edit: Boolean(editingId || editingLap),
  };
}
/** Closes the topmost layer. Returns false when only the plain list was showing. */
function closeTop() {
  const top = topLayer(openLayers());
  if (!top) return false;
  BACK_CLOSE[top]();
  return true;
}
// App-icon shortcuts, Quick capture widget and the Quick Settings tile share these links.
const focusCapture = captureFocus(els.field, native("Keyboard"));
function runShortcut(url) {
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
// AT2: files on a task. The file sits in the app's data folder; the task keeps a small record (attach.js).
const attachUrls = new Map(); // path -> data URL of a preview already made this session
function renderAttachments(task, it) {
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
async function addFiles(files, task = findTask(state.tasks, focusKey)) {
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
els.fcAttAdd.addEventListener("click", () => { els.fcAttFile.value = ""; els.fcAttFile.click(); });
els.fcAttPhoto.addEventListener("click", () => { els.fcAttCam.value = ""; els.fcAttCam.click(); });
for (const input of [els.fcAttFile, els.fcAttCam]) input.addEventListener("change", () => { const f = [...(input.files ?? [])]; if (f.length) addFiles(f); });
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
      captureTop.unshift("own:" + id);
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
if (ShareTarget) {
  takeShare();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) takeShare(); });
  window.addEventListener("focus", () => takeShare());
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
setTimeout(sweepAttachments, 5000);

// PF8: reminders are raised by the phone itself. After every save (and at start) the plan is rebuilt:
// cancel what this app raised, schedule the new plan. The plan is pure (reminders.js).
function queueReminders() {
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
if (LocalNotes && cap.nativeCallback) {
  cap.nativeCallback("LocalNotifications", "addListener", { eventName: "localNotificationActionPerformed" }, (e) => tapReminder(e?.notification?.extra));
  queueReminders();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) queueReminders(); });
}
const PocketShortcuts = native("PocketShortcuts");
if (PocketShortcuts && cap.nativeCallback) {
  cap.nativeCallback("PocketShortcuts", "addListener", { eventName: "shortcut" }, (e) => runShortcut(e?.url));
  PocketShortcuts.takeLaunch().then((r) => runShortcut(r?.url)).catch(() => {});
}
const AppPlugin = native("App");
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

// The daily brief prompt waits until storage is hydrated and other work is closed.
restoring.then(() => setTimeout(() => briefView.maybePrompt(), 600));
restoring.then(() => { void applyWidgetQueue().then(pushWidgets); });
document.addEventListener("visibilitychange", () => { if (!document.hidden) void applyWidgetQueue(); });
setInterval(() => briefView.maybePrompt(), 60000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) briefView.maybePrompt(); });
window.addEventListener("focus", () => briefView.maybePrompt());

// SY1: optional local sync. Native HTTP keeps cleartext local transport out of the WebView;
// every body is authenticated encryption. QR is still available when a network isolates clients.
const WifiHttp = native("CapacitorHttp"), WifiDiscovery = native("WifiDiscovery");
var wifiBusy = false; let wifiLastPoll = 0;
function wifiPeers() {return Object.values(state.syncEngine?.wifi?.peers ?? {});}
function wifiOn() {return !!state.syncEngine?.wifi?.enabled;}
function renderWifi() {
  const on = wifiOn();
  $("st-wifi-on").checked = on;
  $("st-wifi-pair").disabled = !on || wifiBusy;
  $("st-wifi-sync").disabled = !on || wifiBusy || !wifiPeers().length;
  $("st-wifi-status").textContent = !on ? "Off. QR sync is always available." : !native("CapacitorHttp") ? "Wi-Fi sync needs the Android or iPhone app." : !wifiPeers().length ? "On. Show the pairing QR in PC Settings, Wi-Fi sync, then scan it here." : wifiPeers().map(p => `${p.name}: ${p.last ? "last synced " + new Date(p.last * 1000).toLocaleString() : "paired"}`).join(" · ");
}
async function wifiSave() {
  if (!persist({ quiet: true })) throw Error("Could not save Wi-Fi state. Check phone storage.");
  await nativeSave;
}
const wifiFiles = Files ? {
  read: async (path, offset, length) => {if (!WifiDiscovery) throw Error("Update Pocket to sync attachments."); const r = await WifiDiscovery.readChunk({ path, offset, length }); const binary = atob(r.data); return Uint8Array.from(binary, c => c.charCodeAt(0));},
  write: async (path, bytes, append) => {let binary = ""; for (const b of bytes) binary += String.fromCharCode(b); await Files[append ? "appendFile" : "writeFile"]({ path, data: btoa(binary), directory: "DATA", recursive: true });},
  publish: async (from, to) => {try {await Files.stat({ path: to, directory: "DATA" }); await Files.deleteFile({ path: from, directory: "DATA" });} catch {await Files.rename({ from, to, directory: "DATA", toDirectory: "DATA" });}},
  remove: (path) => Files.deleteFile({ path, directory: "DATA" }),
} : null;
function wifiSession(peer) {
  return wifi.client(syncDocument(), peer, { save: wifiSave, files: wifiFiles,
    request: (url, frame) => {
      if (!WifiHttp) throw Error("Wi-Fi sync needs the app. Use QR.");
      return WifiHttp.request({ url, method: "POST", headers: { "Content-Type": "application/json" }, data: frame, responseType: "json", connectTimeout: 4000, readTimeout: 20000, disableRedirects: true });
    },
  });
}
async function wifiLocate(peer) {
  if (!WifiDiscovery) return;
  const r = await WifiDiscovery.discover({ device: peer.device }).catch(() => null);
  if (r?.addresses?.length) {peer.addresses = [...new Set([...r.addresses.filter(wifi.localAddress), ...peer.addresses])]; peer.address = null;}
}
async function pairWifi(text) {
  if (!wifiOn()) { toast("Turn on Wi-Fi sync in Settings first."); return; }
  let peer;
  try { peer = wifi.parsePair(text); } catch (e) {toast(e.message); return;}
  if (peer.device === me().id || wifiBusy) return;
  if (!(await ask(`Pair with ${peer.name}? Linked tasks, including private ones, and their files travel directly on your Wi-Fi. No internet or server.`, "Pair", "Cancel", "Wi-Fi pairing"))) return;
  wifiBusy = true; renderWifi();
  const e = sync.engine(syncDocument()); e.wifi ??= { enabled: true, peers: {} };
  // Keep the new key and counters even when a response is lost. A retry or a fresh pairing QR recovers it.
  e.wifi.peers[peer.device] = peer;
  try {
    await wifiSave(); await wifiLocate(peer);
    await wifiSession(peer).call({ op: "pair", name: e.name });
    notePc({ id: peer.device, name: peer.name });
    await wifiSession(peer).round();
    queueReminders(); pushWidgets();
    render(); toast("Paired and synced with " + peer.name);
    await decideConflicts({ id: peer.device, name: peer.name });
  } catch (error) {toast("Wi-Fi: " + error.message + " Use QR if not reachable.");}
  finally {wifiBusy = false; renderWifi();}
}
async function wifiSync(manual = false, poll = false) {
  if (!wifiOn() || !WifiHttp || wifiBusy || document.hidden || !restored) return;
  wifiBusy = true; renderWifi();
  try {
    for (const peer of wifiPeers()) {
      try {
        if (!poll) await wifiLocate(peer);
        const session = wifiSession(peer);
        if (poll) { const r = await session.call({ op: "ping" }); if (r.request === peer.request) continue; peer.request = r.request; }
        const r = await session.round();
        await wifiSave(); queueReminders(); pushWidgets(); render();
        if (manual) toast(`Synced with ${peer.name}${r.conflicts ? "; some tasks changed on both sides" : ""}.`);
        if (r.conflicts) await decideConflicts({ id: peer.device, name: peer.name });
      } catch (error) {
        if (error.revoked) {delete state.syncEngine.wifi.peers[peer.device]; await wifiSave();}
        if (manual || error.revoked) toast("Wi-Fi: " + error.message + " Use QR if not reachable.");
      }
    }
  } finally {wifiBusy = false; renderWifi();}
}
$("st-wifi-on").addEventListener("change", async (event) => {
  const on = event.target.checked;
  const e = sync.engine(syncDocument());
  if (!on) {
    if (wifiBusy) {event.target.checked = true; toast("Wait for this sync to finish, then turn it off."); return;}
    wifiBusy = true;
    for (const peer of wifiPeers()) await wifiSession(peer).call({ op: "forget" }).catch(() => {});
    wifiBusy = false;
    e.wifi = { enabled: false, peers: {} };
  } else e.wifi = { enabled: true, peers: e.wifi?.peers ?? {} };
  await wifiSave().catch(e => toast(e.message)); renderWifi();
});
$("st-wifi-pair").addEventListener("click", async () => {
  if (!wifiOn()) return;
  await openScan();
  if (!els.scan.hidden) els.scanInfo.textContent = "In PC Settings: Wi-Fi sync, Show pairing QR. Hold steady.";
});
$("st-wifi-sync").addEventListener("click", () => wifiSync(true));
// Only visible apps poll for a PC's Sync request. No background service and no internet requests.
setTimeout(() => wifiSync(), 1000);
document.addEventListener("visibilitychange", () => {if (!document.hidden) wifiSync();});
setInterval(() => {if (Date.now() - wifiLastPoll > 5000) {wifiLastPoll = Date.now(); wifiSync(false, true);}}, 5000);
