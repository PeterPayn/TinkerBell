// One way for the UI to call the core, over two transports (ports and adapters):
//  - inside the Tauri exe: the generic `api` command, plus the shell commands
//  - in a browser (tests, screenshots): POST /api/<name> to tinkerbell-devserver
// No logic lives here. Command names and shapes are defined in
// crates/tinkerbell-core/src/api.rs.

/** What `importPhoneLine` stores; times in epoch seconds. */
export type PhoneLineImport = {
  phone_id: string;
  text: string;
  tag_ids: number[];
  person_ids: number[];
  private: boolean;
  inbox: boolean;
  important: boolean;
  follow_up_at: number | null;
  repeat: Rule | null;
  today: string | null;
  created: number;
  done_at: number | null;
  deleted: boolean;
  state: string | null;
  note: string | null;
};
export type Status = "open" | "waiting" | "done";
export type BatchOperation =
  | { kind: "status"; id: number; status: Status }
  | { kind: "restore_status"; id: number; status: Status; closed_at: number | null; celebrated_at: number | null }
  | { kind: "delete" | "restore"; id: number }
  | { kind: "attach_tag" | "detach_tag"; id: number; tag_id: number }
  | { kind: "attach_person" | "detach_person"; id: number; person_id: number };

export interface Entry {
  id: number;
  text: string;
  description: string;
  status: Status;
  handed_to: string | null;
  follow_up_at: number | null;
  private: boolean;
  inbox: boolean;
  important: boolean;
  snooze_until: number | null;
  snooze_never: boolean;
  source: string;
  created_at: number;
  modified_at: number;
  /** When the follow-up or snooze last changed (settles a run-out snooze). */
  timing_at: number;
  closed_at: number | null;
  deleted_at: number | null;
}

export type List = "inbox" | "open" | "waiting" | "done" | "all" | "deleted" | "brief";

/** The local day for the brief list (Unix seconds); `keep` is the entry being edited. */
export interface BriefWindow {
  today_end: number;
  soon_end: number;
  keep: number | null;
}
export type Sort = "created" | "modified" | "status" | "tag";

/** A list row: the entry plus its tag names. Private text is withheld by the core. */
export interface Row extends Entry {
  tags: string[];
  /** Person names. Empty on private rows: the name stays hidden. */
  persons: string[];
}

export type Reason = "follow_up" | "snooze_ended" | "stale" | "inbox";

export interface ReviewRow extends Row {
  reason: Reason;
}

export interface Brief {
  due: Row[];
  soon: Row[];
  untouched: Row[];
}

export type BriefAnswer = "yes" | "not_today" | "snooze";

export interface Tag {
  id: number;
  name: string;
  color: string | null;
  pinned: boolean;
  use_count: number;
  /** Out of the sidebar list and Spark's chips; typing it still works. */
  hidden: boolean;
  /** The folder the tag sits in; null = top level. */
  folder_id: number | null;
}

/** A folder groups tags, or people (never both). Entries are not attached to it. */
export interface Folder {
  id: number;
  kind: "tag" | "person";
  name: string;
  /** Closed: its members are folded away in the sidebar. */
  collapsed: boolean;
  /** Hidden: gone from the sidebar unless the eye in the section header lists it. */
  hidden: boolean;
}

/** A folder with the entries (selected status, each once) that carry one of its members. */
export interface FolderNode extends Folder {
  count: number;
}

/** What a saved view remembers: the status list and the four filter sets. */
export interface ViewSpec {
  list: List;
  tag_ids: number[];
  person_ids: number[];
  tag_folder_ids: number[];
  person_folder_ids: number[];
}

/** A named filter listed in the sidebar. Gone tags, people and folders are already dropped. */
export interface SavedView extends ViewSpec {
  id: number;
  name: string;
}

/** A person (`+Name`): a flat list, no tree. */
export interface Person {
  id: number;
  name: string;
  use_count: number;
  color: string | null;
  hidden: boolean;
  folder_id: number | null;
}

/** A person in the sidebar: how many live entries carry the person. */
export interface PersonCount extends Person {
  count: number;
}

/** A tag in the sidebar: how many live entries (of the selected status) carry it. */
export interface TagNode extends Tag {
  count: number;
}

/** An entry for the detail panel: private text is withheld by the core. */
export type RepeatKind = "daily" | "weekdays" | "weekly" | "monthly";

/** A repeat rule. `weekday`: 0 = Sunday .. 6 = Saturday (weekly). `month_day`: 1..31 (monthly). */
export interface Rule {
  kind: RepeatKind;
  weekday?: number | null;
  month_day?: number | null;
}

export interface Schedule {
  id: number;
  rule: Rule;
  next_date: string;
  paused: boolean;
}

/** A schedule with two or more open copies: asks whether to pause. */
export interface PileUp {
  schedule_id: number;
  entry_id: number;
  text: string;
  open: number;
}

export interface Detail extends Entry {
  tags: Tag[];
  persons: Person[];
  schedule: Schedule | null;
}

/** The real text of a private entry, sent only on reveal. */
export interface Revealed {
  id: number;
  text: string;
  description: string;
}

export interface HistoryRow {
  at: number;
  field: string;
  old: string | null;
  new: string | null;
}

/** Fields to change. A missing key leaves a field alone; null clears an optional one. */
export interface EntryPatch {
  text?: string;
  description?: string;
  private?: boolean;
  inbox?: boolean;
  important?: boolean;
  follow_up_at?: number | null;
  snooze_until?: number | null;
  snooze_never?: boolean;
}

/** What an import did: new entries, ones seen before, rows that could not be read. */
export interface ImportReport {
  added: number;
  skipped: number;
  failed: number;
}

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

export interface Celebrated {
  id: number;
  text: string;
  private: boolean;
  closed_at: number;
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
}

export interface Outbox {
  tags: { name: string; color: string | null }[];
  persons: { name: string; color: string | null }[];
  entries: { id: number; text: string; due: number | null; waiting: boolean; important: boolean; snooze: number | null; modified: number; note: string }[];
  private_skipped: number;
  stamp: string;
  /** The database these entries come from; the phone sends it back (a transfer only applies to its own database). */
  db_id: string | null;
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
const SHELL_COMMANDS = new Set(["status", "open_url", "release_focus", "open_main", "hand_over", "minimize_window", "set_spark_pinned", "toggle_maximize", "close_window", "set_spark_height", "spark_first_width", "list_show", "list_place", "list_pick", "list_close", "list_keep_open", "export_csv", "set_autostart", "set_theme", "set_hotkey", "last_backup", "set_hide_from_capture", "database_info", "database_show_folder", "database_open", "database_create", "database_move", "close_welcome", "log_page_error", "show_welcome", "welcome_fly", "unlock_start", "protection_info", "protect_database", "change_protection", "unprotect_database", "remove_plain_backups"]);

type TauriCore = { invoke: (cmd: string, args?: unknown) => Promise<unknown> };

function tauri(): TauriCore | null {
  const t = (window as unknown as { __TAURI__?: { core?: TauriCore } }).__TAURI__;
  return t?.core ?? null;
}

export async function call<T = unknown>(name: string, args: object = {}): Promise<T> {
  const core = tauri();
  if (core) {
    const result = SHELL_COMMANDS.has(name)
      ? await core.invoke(name, args)
      : await core.invoke("api", { name, args });
    return result as T;
  }
  const response = await fetch(`/api/${name}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error ?? response.statusText);
  return body as T;
}

export const api = {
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
  logPageError: (window: string, message: string) => call<null>("log_page_error", { window, message }),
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
  listPlace: (height: number, fullWidth = false) => call<null>("list_place", { height, full_width: fullWidth }),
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
  /** ID of the open database (null for a read-only file). */
  databaseId: () => call<string | null>("database_id"),
  /** One phone line as one entry, all in one transaction (entry, tags, people, repeat, status, note, phone mapping). */
  importPhoneLine: (line: PhoneLineImport) => call<Entry>("import_phone_line", line),
  /** Which of these phone line ids were imported before. */
  phoneSeen: (ids: string[]) => call<string[]>("phone_seen", { ids }),
  /** What Send to phone shows: tag and person names and the open entries tagged ToPhone. */
  phoneOutbox: () => call<Outbox>("phone_outbox"),
  /** The phone got these entries: the ToPhone tag comes off, and with `remove` they are deleted here too. An entry changed here since the code was made (`modified`) is left alone. */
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

function listen<T>(name: string, cb: (payload: T) => void): () => void {
  const t = (window as unknown as {
    __TAURI__?: { event?: { listen: (n: string, f: (e: { payload: T }) => void) => Promise<() => void> } };
  }).__TAURI__;
  const off = t?.event?.listen(name, (e) => cb(e.payload));
  return () => void off?.then((f) => f());
}
/** The list window: Spark sent the items to show. */
export const onListItems = (cb: (p: { kind: ListKind; items: ListItem[] }) => void) => listen("tinkerbell-list-items", cb);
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
