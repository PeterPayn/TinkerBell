import { uploadAttachment } from "./attachmentUpload";
// One way for the UI to call the core, over two transports (ports and adapters):
//  - inside the Tauri exe: the generic `api` command, plus the shell commands
//  - in a browser (tests, screenshots): POST /api/<name> to tinkerbell-devserver
// No logic lives here. Command names and shapes are defined in
// crates/tinkerbell-core/src/api.rs.

import type {
  BatchEntry,
  BatchOperation,
  BatchReport,
  LastBatch,
  Brief,
  BriefAnswer,
  BriefWindow,
  Celebrated,
  Detail,
  Entry,
  EntryPatch,
  Folder,
  FolderNode,
  HistoryRow,
  ImportReport,
  List,
  OutEntry,
  OutName,
  Person,
  PersonCount,
  PhoneLineImport,
  PileUp,
  Reason,
  RepeatKind,
  Revealed,
  ReviewRow,
  Row,
  Rule,
  SavedView,
  Schedule,
  Sort,
  Status,
  Tag,
  TagNode,
  ViewSpec,
} from "./api.gen";
import type { Outbox as CoreOutbox } from "./api.gen";
export type {
  BatchOperation,
  Brief,
  BriefAnswer,
  BriefWindow,
  Celebrated,
  Detail,
  Entry,
  EntryPatch,
  Folder,
  FolderNode,
  HistoryRow,
  ImportReport,
  List,
  OutEntry,
  OutName,
  Person,
  PersonCount,
  BatchEntry,
  BatchReport,
  LastBatch,
  PhoneLineImport,
  PileUp,
  Reason,
  RepeatKind,
  Revealed,
  ReviewRow,
  Row,
  Rule,
  SavedView,
  Schedule,
  Sort,
  Status,
  Tag,
  TagNode,
  ViewSpec,
} from "./api.gen";

/** The core's outbox plus this PC's own version, which the app shell adds. */
export type Outbox = CoreOutbox & { version?: string };



























export interface ShellStatus {
  hotkey: string;
  hotkey_ok: boolean;
  hide_spark: boolean;
  hide_main: boolean;
  spark_pinned: boolean;
  capture_supported: boolean;
  theme: "dark" | "light" | "system";
  autostart: boolean;
  note: string | null;
}


/** The settings the Settings view edits (database path and window state are not here). */
export interface SettingValues {
  theme: "dark" | "light" | "system";
  hotkey: string;
  autostart: boolean;
  hide_spark: boolean;
  hide_main: boolean;
  review_open_days: number;
  review_waiting_days: number;
  closed_hide_days: number;
  brief_hour: number;
  brief_snooze_minutes: number;
  holiday_state: string;
  /** Private entries tagged ToPhone go to the phone too. */
  phone_private: boolean;
  /** Done/Reinstate on the right, Delete on the left. */
  swap_row_buttons: boolean;
  /** X quits the app from either window. Off: X closes only its own window. */
  x_quits_all: boolean;
}


/** A task as the phone and the laptop each see it (two-way sync, P16). `state`: open | waiting | done, or dropped from an old phone (means deleted). */
export interface PhoneVersion {
  text: string;
  state: string;
  important: boolean;
  snooze: number | null;
  note: string;
}
/** One task the phone sent. `key` is `e:<entry id>` or `l:<phone line id>`; `base` the laptop change time the phone last agreed with. */
export interface PhoneSyncItem {
  key: string;
  entry_id?: number;
  phone_id?: string;
  base: number;
  at: number;
  phone: PhoneVersion;
  /** The laptop change time the user saw when deciding; a changed task asks again. */
  pc_seen?: number;
}
/** Changed on both sides and different: the user decides. Times in epoch seconds. */
export interface PhoneConflict {
  key: string;
  entry_id: number;
  pc: PhoneVersion;
  phone: PhoneVersion;
  pc_at: number;
  phone_at: number;
}
export interface PhoneSyncOutcome {
  applied: number;
  same: number;
  gone: number;
  kept_pc: number;
  skipped: number;
  conflicts: PhoneConflict[];
}

export interface SettingsView {
  values: SettingValues;
  defaults: SettingValues;
  /** Two-letter state codes for the holiday list. */
  states: string[];
}

export interface DbInfo {
  path: string;
  /** The standard file next to the exe. */
  default: boolean;
  read_only: boolean;
  stand_in?: string | null;
  /** Sync service name when the file sits in a synced folder. */
  synced?: string | null;
}

/** Offline update nudge: `show` once the expected release cycle has passed since `built`. */
export interface UpdateNudge {
  show: boolean;
  version: string;
  built: string | null;
}

/** Answer of open, create and move. `changed` is false when the user cancelled. */
export interface DbChange {
  changed: boolean;
  info: DbInfo;
}

// Commands that only the real shell knows (window and hotkey state).
const SHELL_COMMANDS = new Set(["wifi_status", "wifi_enable", "wifi_pair", "wifi_pair_cancel", "wifi_sync", "attachment_files", "attachment_upload_start", "attachment_upload_chunk", "attachment_upload_finish", "attachment_upload_cancel", "attachment_preview", "attachment_open", "attachment_close", "status", "open_url", "release_focus", "open_main", "hand_over", "minimize_window", "set_spark_pinned", "toggle_maximize", "close_window", "set_spark_height", "spark_first_width", "list_show", "list_place", "list_pick", "list_close", "list_keep_open", "export_csv", "set_autostart", "set_theme", "set_hotkey", "last_backup", "set_hide_from_capture", "database_info", "database_show_folder", "database_open", "database_create", "database_move", "close_welcome", "show_welcome", "welcome_fly", "unlock_start", "protection_info", "protect_database", "change_protection", "unprotect_database", "remove_plain_backups"]);

type TauriCore = { invoke: (cmd: string, args?: unknown) => Promise<unknown> };

function tauri(): TauriCore | null {
  const t = (window as unknown as { __TAURI__?: { core?: TauriCore } }).__TAURI__;
  return t?.core ?? null;
}

import { ApiFailure, failureFrom } from "./errors";

function track<T>(p: Promise<T>): Promise<T> {
  pending.add(p);
  const done = () => void pending.delete(p);
  p.then(done, done);
  return p;
}

// Data calls still running, so that quitting can wait for them.
const pending = new Set<Promise<unknown>>();
export const settled = () => Promise.allSettled([...pending]);

export async function call<T = unknown>(name: string, args: object = {}): Promise<T> {
  const core = tauri();
  if (core) {
    try {
      const result = SHELL_COMMANDS.has(name)
        ? await core.invoke(name, args)
        : await track(core.invoke("api", { name, args }));
      return result as T;
    } catch (e) {
      throw failureFrom(e);
    }
  }
  const response = await fetch(`/api/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const body = await response.json();
  if (!response.ok) throw new ApiFailure(body.code ?? "other", body.error ?? response.statusText);
  return body as T;
}

export type WifiStatus = { enabled: boolean; addresses: string[]; paired: SyncPeer[] };
export const api = {
  wifiStatus: () => call<WifiStatus>("wifi_status"),
  wifiEnable: (on: boolean) => call<WifiStatus>("wifi_enable", { on }),
  wifiPair: () => call<string>("wifi_pair"),
  wifiPairCancel: () => call<void>("wifi_pair_cancel"),
  wifiSync: () => call<void>("wifi_sync"),
  status: () => call<ShellStatus>("status"),
  releaseFocus: () => call<null>("release_focus"),
  openMain: () => call<null>("open_main"),
  welcomePending: () => call<boolean>("welcome_pending"),
  /** The entry panel's width as last dragged (CSS px); null = the skin's default. */
  detailWidth: () => call<number | null>("detail_width"),
  setDetailWidth: (width: number | null) => call<null>("set_detail_width", { width }),
  /** Remembered screen state: every key starts with `ui.`; an empty value forgets the key. */
  uiState: () => call<Record<string, string>>("ui_state"),
  setUiState: (key: string, value: string) => call<null>("set_ui_state", { key, value }),
  welcomeDone: () => call<null>("welcome_done"),
  closeWelcome: () => call<null>("close_welcome"),
  showWelcome: () => call<null>("show_welcome"),
  /** Goodbye animation: the window (now only the fairy at `cx`,`cy`) flutters to the tray, then Spark opens. */
  welcomeFly: (cx: number, cy: number) => call<null>("welcome_fly", { cx, cy }),
  handOver: (from: "spark" | "main") => call<null>("hand_over", { from }),
  minimizeWindow: (which: "spark" | "main") => call<null>("minimize_window", { which }),
  toggleMaximize: () => call<null>("toggle_maximize"),
  closeWindow: (which: "spark" | "main") => call<null>("close_window", { which }),
  /** Sets Spark's height (the shell clamps it) and returns the height it now has, in logical pixels. */
  setSparkHeight: (height: number) => call<number>("set_spark_height", { height }),
  sparkFirstWidth: (width: number) => call<null>("spark_first_width", { width }),
  /** Spark's full tag or person list lives in its own small window; these four drive it. */
  listShow: (kind: ListKind, items: ListItem[], left?: number) => call<null>("list_show", { kind, items, left: left ?? null }),
  listPlace: (height: number, fullWidth = false) => call<null>("list_place", { height, fullWidth }),
  listPick: (kind: ListKind, id: number) => call<null>("list_pick", { kind, id }),
  listClose: () => call<null>("list_close"),
  listKeepOpen: () => call<boolean>("list_keep_open"),
  browse: (list: List, query = "", sort: Sort = "created", tagIds: number[] = [], personIds: number[] = [], tagFolderIds: number[] = [], personFolderIds: number[] = [], brief?: BriefWindow) =>
    call<Row[]>("browse", { list, query, sort, tag_ids: tagIds, person_ids: personIds, tag_folder_ids: tagFolderIds, person_folder_ids: personFolderIds, brief }),
  listCounts: (tagIds: number[] = [], personIds: number[] = [], tagFolderIds: number[] = [], personFolderIds: number[] = []) =>
    call<Record<"all" | "inbox" | "open" | "waiting" | "done" | "deleted", number>>("list_counts",
      { tag_ids: tagIds, person_ids: personIds, tag_folder_ids: tagFolderIds, person_folder_ids: personFolderIds }),
  sidebarTags: (list: List) => call<{ items: TagNode[]; folders: FolderNode[] }>("sidebar_tags", { list }),
  sidebarPeople: (list: List) => call<{ items: PersonCount[]; folders: FolderNode[] }>("sidebar_people", { list }),
  now: () => call<number>("now"),
  importFile: (name: string, content: string) =>
    call<ImportReport>("import_file", { name, content, offset_secs: -new Date().getTimezoneOffset() * 60 }),
  /** Writes the CSV export next to the exe. Returns the file path. */
  setSparkPinned: (pinned: boolean) => call<boolean>("set_spark_pinned", { pinned }),
  setHideFromCapture: (which: "spark" | "main", hidden: boolean) => call<boolean>("set_hide_from_capture", { which, hidden }),
  settingsView: () => call<SettingsView>("settings_view"),
  setSetting: (key: keyof SettingValues, value: string) => call<SettingsView>("set_setting", { key, value }),
  setTheme: (theme: string) => call<string>("set_theme", { theme }),
  setHotkey: (hotkey: string) => call<string>("set_hotkey", { hotkey }),
  lastBackup: () => call<string | null>("last_backup"),
  setAutostart: (enabled: boolean) => call<boolean>("set_autostart", { enabled }),
  exportCsv: () => call<string>("export_csv"),
  databaseInfo: () => call<DbInfo>("database_info"),
  databaseShowFolder: () => call<null>("database_show_folder"),
  databaseOpen: () => call<DbChange>("database_open"),
  databaseCreate: () => call<DbChange>("database_create"),
  databaseMove: () => call<DbChange>("database_move"),
  unlockStart: (kind: "password" | "recovery" | "windows", secret: string) => call<null>("unlock_start", { kind, secret }),
  protectionInfo: () => call<ProtectionInfo>("protection_info"),
  /** Encrypts the database. Returns the recovery key, shown once. */
  protectDatabase: (mode: ProtectMode, password: string | null) => call<string>("protect_database", { mode, password }),
  changeProtection: (mode: ProtectMode, password: string | null) => call<null>("change_protection", { mode, password }),
  unprotectDatabase: () => call<null>("unprotect_database"),
  removePlainBackups: () => call<number>("remove_plain_backups"),
  /** The repeat rule a typed `#every:<spec>` means, or null. `today` is the local date. */
  parseRepeat: (spec: string, today: string) => call<Rule | null>("parse_repeat", { spec, today }),
  /** Sets, changes or (rule null) ends the repeat of an entry. */
  setRecurrence: (id: number, rule: Rule | null, today: string) => call<Schedule | null>("set_recurrence", { id, rule, today }),
  /** Makes the copies due today or earlier. Safe to call often. Returns how many were made. */
  runRecurrences: (today: string) => call<number>("run_recurrences", { today }),
  pileUps: () => call<PileUp[]>("pile_ups"),
  setSchedulePaused: (scheduleId: number, paused: boolean) => call<null>("set_schedule_paused", { schedule_id: scheduleId, paused }),
  /** Writes an .ics next to the exe and opens it in the default calendar app. */
  addToCalendar: (id: number, date: string, time: string, minutes: number) => call<null>("add_to_calendar", { id, date, time, minutes }),
  /** Done entries not celebrated yet, newest first. Marks them celebrated. */
  endOfDay: () => call<{ items: Celebrated[] }>("end_of_day"),
  reviewCount: () => call<number>("review_count"),
  /** The number beside Morning brief: entries in the brief now, minus what was sent on with Next. */
  briefCount: (todayEnd: number, soonEnd: number) =>
    call<number>("brief_count", { today_end: todayEnd, soon_end: soonEnd }),
  /** The number beside End of day: done entries not celebrated yet. */
  endOfDayCount: () => call<number>("end_of_day_count"),
  updateNudge: () => call<UpdateNudge>("update_nudge"),
  dismissUpdateNudge: () => call<null>("update_nudge_dismiss"),
  phoneExeHint: (exe: string, app: string) => call<{ tell: boolean; exe: string }>("phone_exe_hint", { exe, app }),
  brief: (todayEnd: number, soonEnd: number) =>
    call<Brief>("brief", { today_end: todayEnd, soon_end: soonEnd }),
  /** Next in the brief: out of today's brief, Inbox flag off. */
  briefNext: (id: number) => call<null>("brief_next", { id }),
  briefDue: (today: string, hour: number) => call<boolean>("brief_due", { today, hour }),
  briefAnswer: (today: string, answer: BriefAnswer) =>
    call<null>("brief_answer", { today, answer }),
  gotoSet: (target: string) => call<null>("goto_set", { target }),
  gotoTake: () => call<string | null>("goto_take"),
  listEntries: (status?: Status) => call<Entry[]>("list_entries", { status }),
  /** `phone`: a line from TinkerBell Pocket (its id for the duplicate check, and the second it was typed). */
  createEntry: (text: string, tagIds: number[] = [], priv = false, inbox = false, followUpAt: number | null = null, personIds: number[] = [], important = false, phone: { id: string; created: number; doneAt?: number | null } | null = null) =>
    call<Entry>("create_entry", { text, source: phone ? "phone" : "spark", tag_ids: tagIds, person_ids: personIds, private: priv, inbox, important, follow_up_at: followUpAt, phone_id: phone?.id ?? null, phone_created: phone?.created ?? null, phone_done_at: phone?.doneAt ?? null }),
  /** Spark and New entry: the entry with its repeat and description in one write; it lands whole or not at all. */
  captureEntry: (o: { text: string; tagIds: number[]; personIds: number[]; private: boolean; inbox: boolean; important: boolean; followUpAt: number | null; repeat: Rule | null; today: string; description?: string }) =>
    call<Entry>("create_entry", { text: o.text, source: "spark", tag_ids: o.tagIds, person_ids: o.personIds, private: o.private, inbox: o.inbox, important: o.important, follow_up_at: o.followUpAt, repeat: o.repeat, today: o.today, description: o.description ?? null }),
  /** ID of the open database (null for a read-only file). */
  databaseId: () => call<string | null>("database_id"),
  /** One phone line as one entry, all in one transaction (entry, tags, people, repeat, status, note, phone mapping). */
  importPhoneLine: (line: PhoneLineImport) => call<Entry>("import_phone_line", line),
  batchSeen: (keys: string[]) => call<string[]>("batch_seen", { keys }),
  createBatch: (entries: BatchEntry[], today: string) => call<BatchReport>("create_batch", { entries, today }),
  lastBatch: () => call<LastBatch>("last_batch"),
  undoBatch: (ids: number[]) => call<number>("undo_batch", { ids }),
  /** Which of these phone line ids were imported before. */
  phoneSeen: (ids: string[]) => call<string[]>("phone_seen", { ids }),
  /** What Send to phone shows: tag and person names and the open entries tagged ToPhone. */
  phoneOutbox: () => call<Outbox>("phone_outbox"),
  // ----- the sync engine (PF2, PF3): the same message both ways, one-way transfers -----
  /** This device's id and name (the "Y" row tells the phone which device it is talking to). */
  syncDevice: () => call<{ id: string; name: string }>("sync_device"),
  /** The device the last message came from: Send goes to it. Null before any message or announcement arrived. */
  syncPeer: () => call<SyncPeer | null>("sync_peer"),
  /** A phone announced that it speaks the sync message (the "Y" row of an older-format batch). */
  syncNotePeer: (device: string, name: string) => call<void>("sync_note_peer", { device, name }),
  /** Links every open ToPhone entry to the partner and makes the one-way message for it. */
  syncSend: (partner: string) => call<{ message: SyncMessage; linked: number }>("sync_send", { partner }),
  /** Takes a message in. The report says what changed and whether to show "A transfer back would help". */
  syncReceive: (message: SyncMessage) => call<SyncReport>("sync_receive", { message }),
  /** Open conflicts with a partner (the Decide popup). */
  syncConflicts: (partner: string) => call<SyncConflict[]>("sync_conflicts", { partner }),
  /** One answer in the Decide popup: take the partner's value here, or keep ours (the partner is told to take it). */
  syncResolve: (partner: string, uid: string, field: string, takeTheirs: boolean) =>
    call<void>("sync_resolve", { partner, uid, field, take_theirs: takeTheirs }),
  // ----- the sync file (SY2): opt-in, one file in a folder you pick -----
  syncFileGet: () => call<SyncFileSetting>("sync_file_get"),
  /** An empty path turns the sync file off and forgets the code. */
  syncFileSet: (path: string, code: string) => call<void>("sync_file_set", { path, code }),
  /** Reads what the other devices wrote, then writes this device's part. */
  syncFileRun: () => call<FileReport>("sync_file_run"),
  /** Entry ids linked to any partner: the phone mark and the On phone filter. */
  syncLinked: () => call<number[]>("sync_linked"),
  /** Every linked entry with its phone state: both, pending or to_phone. */
  syncStates: () => call<{ id: number; state: string }[]>("sync_states"),
  /** What the next Send to the phone carries, and how many phone tasks are not linked yet. */
  syncPending: (partner: string) => call<SyncPending>("sync_pending", { partner }),
  /** Ends the link of an entry and takes the ToPhone tag off. The phone keeps its copy. */
  /** Puts an entry on the phone: it travels with the next Send to phone. */
  syncLink: (partner: string, entryId: number) => call<void>("sync_link", { partner, entry_id: entryId }),
  syncRemoveFromPhone: (id: number) => call<void>("sync_remove_from_phone", { id }),
  /** The phone got these entries: the ToPhone tag stays, and with `remove` they are deleted here too. An entry changed here since the code was made (`modified`) is left alone. */
  phoneConfirm: (items: { id: number; modified: number }[], remove: boolean) =>
    call<{ confirmed: number; changed_since: number }>("phone_confirm", { items, delete: remove }),
  /** A phone line imported before and ticked off since: closes the imported entry. `doneAt` in epoch seconds. */
  phoneCloseSeen: (phoneId: string, doneAt: number) => call<boolean>("phone_close_seen", { phone_id: phoneId, done_at: doneAt }),
  /** Entries ticked off on the phone: marked done here. Returns how many changed. */
  phoneDone: (ids: number[]) => call<number>("phone_done", { ids }),
  /** Two-way sync: what the phone sent, checked against this side. `decisions` maps a conflict key to phone, pc or skip. A dry run writes nothing. */
  phoneSync: (items: PhoneSyncItem[], decisions: Record<string, string> = {}, dryRun = false) =>
    call<PhoneSyncOutcome>("phone_sync", { items, decisions, dry_run: dryRun }),
  /** True when the phone's copy of the tag and person lists or of the ToPhone entries is out of date. `stamp` null: an older phone page. `held`: [entry id, modified] the phone holds. */
  phoneStale: (stamp: string | null, held: [number, number][]) => call<boolean>("phone_stale", { stamp, held }),
  /** The phone and this side agree on this imported line now (after the import's last change to it). */
  phoneBaseline: (phoneId: string) => call<void>("phone_baseline", { phone_id: phoneId }),
  /** Changes made on the phone to laptop entries (Waiting, Important, snooze). Returns how many marks were read. */
  phoneApply: (marks: { id: number; field: string; value: string }[]) => call<number>("phone_apply", { marks }),
  /** "YYYY-MM-DD" for a due word (today, tomorrow, fri, a date), or null. `today` is the local date. */
  holidayHint: (date: string) => call<{ name: string; before: string; after: string } | null>("holiday_hint", { date }),
  parseDue: (spec: string, today: string) => call<string | null>("parse_due", { spec, today }),
  updateEntryText: (id: number, text: string) =>
    call<Entry>("update_entry", { id, patch: { text } }),
  detail: (id: number) => call<Detail>("detail", { id }),
  reveal: (id: number) => call<Revealed>("reveal", { id }),
  history: (id: number) => call<HistoryRow[]>("history", { id }),
  /** One entry as a list row, from any list (deleted too). */
  row: (id: number) => call<Row>("row", { id }),
  updateEntry: (id: number, patch: EntryPatch) => call<Entry>("update_entry", { id, patch }),
  setStatus: (id: number, status: Status) => call<Entry>("set_status", { id, status }),
  applyMany: (operations: BatchOperation[]) => call<BatchOperation[]>("apply_many", { operations }),
  moveTagsMany: (ids: number[], target: number, viewing: number[]) =>
    call<BatchOperation[]>("move_tags_many", { ids, target, viewing }),
  handOff: (id: number, to: string, followUpAt: number | null) =>
    call<Entry>("hand_off", { id, to, follow_up_at: followUpAt }),
  takeBack: (id: number) => call<Entry>("take_back", { id }),
  deleteEntry: (id: number) => call<null>("delete_entry", { id }),
  restoreEntry: (id: number) => call<null>("restore_entry", { id }),
  restoreEntrySnapshot: (id: number, snapshot: import("./undo").EntrySnapshot, expected: import("./undo").EntrySnapshot) =>
    call<null>("restore_entry", { id, snapshot, expected }),
  attachTag: (entryId: number, tagId: number) =>
    call<null>("attach_tag", { entry_id: entryId, tag_id: tagId }),
  detachTag: (entryId: number, tagId: number) =>
    call<null>("detach_tag", { entry_id: entryId, tag_id: tagId }),
  recentEntries: (limit = 20) => call<Entry[]>("recent_entries", { limit }),
  tagCounts: (list: List = "all") => call<TagNode[]>("tag_counts", { list }),
  createTag: (name: string) => call<Tag>("create_tag", { name }),
  renameTag: (id: number, name: string) => call<Tag>("rename_tag", { id, name }),
  reorderTag: (id: number, targetId: number, after: boolean) => call<null>("reorder_tag", { id, target_id: targetId, after }),
  setTagColor: (id: number, color: string | null) => call<Tag>("set_tag_color", { id, color }),
  setTagPinned: (id: number, pinned: boolean) => call<Tag>("set_tag_pinned", { id, pinned }),
  setTagHidden: (id: number, hidden: boolean) => call<Tag>("set_tag_hidden", { id, hidden }),
  deleteTag: (id: number) => call<null>("delete_tag", { id }),
  restoreTag: (id: number) => call<Tag>("restore_tag", { id }),
  listTags: () => call<Tag[]>("list_tags"),
  chipTags: (limit = 8) => call<Tag[]>("chip_tags", { limit }),
  findTags: (text: string, limit = 6) => call<Tag[]>("find_tags", { text, limit }),
  findOrCreateTag: (name: string) => call<Tag>("find_or_create_tag", { name }),
  listViews: () => call<SavedView[]>("list_views"),
  createView: (name: string, spec: ViewSpec) => call<SavedView>("create_view", { name, ...spec }),
  renameView: (id: number, name: string) => call<SavedView>("rename_view", { id, name }),
  updateView: (id: number, spec: ViewSpec) => call<SavedView>("update_view", { id, ...spec }),
  deleteView: (id: number) => call<null>("delete_view", { id }),
  restoreView: (id: number) => call<SavedView>("restore_view", { id }),
  folderNodes: (kind: "tag" | "person", list: List = "all") => call<FolderNode[]>("folder_nodes", { kind, list }),
  createFolder: (kind: "tag" | "person", name: string) => call<Folder>("create_folder", { kind, name }),
  renameFolder: (id: number, name: string) => call<Folder>("rename_folder", { id, name }),
  setFolderCollapsed: (id: number, collapsed: boolean) => call<Folder>("set_folder_collapsed", { id, collapsed }),
  setFolderHidden: (id: number, hidden: boolean) => call<Folder>("set_folder_hidden", { id, hidden }),
  deleteFolder: (id: number) => call<null>("delete_folder", { id }),
  restoreFolder: (id: number) => call<Folder>("restore_folder", { id }),
  reorderFolder: (id: number, targetId: number, after: boolean) => call<null>("reorder_folder", { id, target_id: targetId, after }),
  setTagFolder: (id: number, folderId: number | null) => call<Tag>("set_tag_folder", { id, folder_id: folderId }),
  setPersonFolder: (id: number, folderId: number | null) => call<Person>("set_person_folder", { id, folder_id: folderId }),
  reorderPerson: (id: number, targetId: number, after: boolean) => call<null>("reorder_person", { id, target_id: targetId, after }),
  setPersonHidden: (id: number, hidden: boolean) => call<Person>("set_person_hidden", { id, hidden }),
  listPersons: () => call<Person[]>("list_persons"),
  personCounts: (list: List = "all") => call<PersonCount[]>("person_counts", { list }),
  chipPersons: (limit = 8) => call<Person[]>("chip_persons", { limit }),
  findPersons: (text: string, limit = 6) => call<Person[]>("find_persons", { text, limit }),
  findOrCreatePerson: (name: string) => call<Person>("find_or_create_person", { name }),
  renamePerson: (id: number, name: string) => call<Person>("rename_person", { id, name }),
  deletePerson: (id: number) => call<null>("delete_person", { id }),
  restorePerson: (id: number) => call<Person>("restore_person", { id }),
  attachPerson: (entryId: number, personId: number) =>
    call<null>("attach_person", { entry_id: entryId, person_id: personId }),
  detachPerson: (entryId: number, personId: number) =>
    call<null>("detach_person", { entry_id: entryId, person_id: personId }),
};

export type ProtectMode = "password" | "windows";
export type ProtectionInfo = { protection: "off" | ProtectMode; windows_ok: boolean };

/** "brief": the morning brief above Spark. "close": the brief plays its exit and hides the window.
 *  "close-list": the tag, person or ▾ list fades out and hides the window. */
export type ListKind = "tags" | "persons" | "extras" | "brief" | "close" | "close-list";
export type ListItem = { id: number; name: string; color: string | null; on: boolean };

/** The sync message (docs/phone-capture.md, Sync engine): built and read by the core, carried as it is. */
export type SyncMessage = { v: number; device: string; name: string; sent_at: number; entries: { uid: string; deleted: boolean; fields: { text: string } & Record<string, unknown> }[] } & Record<string, unknown>;
import type { SyncReport } from "../../../phone/sync.js";
export type { SyncReport };
import type { FileReport } from "../../../phone/syncfile.js";
export type { FileReport };
export type SyncFileSetting = { path: string; code: string; last: number | null };
export type SyncPending = { items: { text: string; deleted: boolean }[]; unlinked_from_phone: number };
export type SyncPeer = { id: string; name: string; last_sent: number | null; last_received: number | null };
export type SyncConflict = { uid: string; field: string; remote: string; text: string; mine: string; private: boolean };

function listen<T>(name: string, cb: (payload: T) => void): () => void {
  const t = (window as unknown as {
    __TAURI__?: { event?: { listen: (n: string, f: (e: { payload: T }) => void) => Promise<() => void> } };
  }).__TAURI__;
  const off = t?.event?.listen(name, (e) => cb(e.payload));
  return () => void off?.then((f) => f());
}
/** The list window: Spark sent the items to show. */
export const onListItems = (cb: (p: { kind: ListKind; items: ListItem[] }) => void) => listen("tinkerbell-list-items", cb);
/** Any window wrote to the database, or the minute job made copies or imported files (real shell only). */
export const onEntriesChanged = (cb: () => void) => listen("tinkerbell-entries-changed", cb);
/** Once a minute from the backend (real shell only). */
export const onMinute = (cb: () => void) => listen("tinkerbell-minute", cb);
/** True in the real app: the backend sends the events above. */
export const hasShell = () => !!(window as unknown as { __TAURI__?: unknown }).__TAURI__;
/** Spark: an item of the list window was clicked. */
export const onListPick = (cb: (p: { kind: ListKind; id: number }) => void) => listen("tinkerbell-list-pick", cb);

/** Calls back when the drop folder imported something (real shell only). */
export function onFolderImport(cb: (r: ImportReport & { files: number }) => void): () => void {
  const t = (window as unknown as {
    __TAURI__?: { event?: { listen: (n: string, f: (e: { payload: never }) => void) => Promise<() => void> } };
  }).__TAURI__;
  const off = t?.event?.listen("tinkerbell-imported", (e) => cb(e.payload));
  return () => void off?.then((f) => f());
}

/** Calls back after the app switched to another database file (real shell only). */
export function onDatabaseChanged(cb: () => void): () => void {
  const t = (window as unknown as {
    __TAURI__?: { event?: { listen: (n: string, f: () => void) => Promise<() => void> } };
  }).__TAURI__;
  const off = t?.event?.listen("tinkerbell-database-changed", cb);
  return () => void off?.then((f) => f());
}

/** Opens a web link in the default browser (the real app) or a new tab (dev server). */
export async function openUrl(url: string): Promise<void> {
  if (tauri()) await call("open_url", { url });
  else window.open(url, "_blank", "noopener,noreferrer");
}

export type Attachment = import("./api.gen").Attachment;
export const attachments = {
  list: (id: number) => call<Attachment[]>("attachments", { id }),
  pick: (id: number) => call<Attachment[]>("attachment_files", { id }),
  add: (id: number, file: File) => uploadAttachment<Attachment>(call, id, file),
  preview: (uid: string) => call<number[]>("attachment_preview", { uid }),
  open: (uid: string, action: "open" | "open_with" | "share") => call<string>("attachment_open", { uid, action }),
  close: (token: string) => call<void>("attachment_close", { token }),
  remove: (uid: string) => call<void>("remove_attachment", { uid }),
  restore: (uid: string) => call<void>("restore_attachment", { uid }),
};
