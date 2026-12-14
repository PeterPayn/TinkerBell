// Generated from the Rust structs by `cargo test -p tinkerbell-core --test bindings`.
// Do not edit. Regenerate: UPDATE_BINDINGS=1 cargo test -p tinkerbell-core --test bindings

export type Attachment = { uid: string, entry_id: number, name: string, media_type: string, size: number, sha256: string, origin_device: string, added_at: number, deleted_at: number | null, };

export type Status = "open" | "waiting" | "done" | "dropped";

export type Entry = { id: number, text: string, description: string, status: Status, handed_to: string | null, follow_up_at: number | null, private: boolean, inbox: boolean, important: boolean, snooze_until: number | null, snooze_never: boolean, source: string, created_at: number, modified_at: number, closed_at: number | null, deleted_at: number | null,
timing_at: number, };

export type EntryPatch = { text?: string | null, description?: string | null, handed_to?: string | null, follow_up_at?: number | null, private?: boolean | null, inbox?: boolean | null, important?: boolean | null, snooze_until?: number | null, snooze_never?: boolean | null, };

export type HistoryRow = { at: number, field: string, old: string | null, new: string | null, };

export type BatchOperation = { "kind": "status", id: number, status: Status, } | { "kind": "restore_status", id: number, status: Status, closed_at: number | null, celebrated_at: number | null, } | { "kind": "delete", id: number, } | { "kind": "restore", id: number, } | { "kind": "attach_tag", id: number, tag_id: number, } | { "kind": "detach_tag", id: number, tag_id: number, } | { "kind": "attach_person", id: number, person_id: number, } | { "kind": "detach_person", id: number, person_id: number, };

export type List = "inbox" | "open" | "waiting" | "done" | "all" | "deleted" | "brief";

export type Sort = "created" | "modified" | "status" | "tag" | "due";

export type Row = { tags: Array<string>, persons: Array<string>, attachment_count: number, id: number, text: string, description: string, status: Status, handed_to: string | null, follow_up_at: number | null, private: boolean, inbox: boolean, important: boolean, snooze_until: number | null, snooze_never: boolean, source: string, created_at: number, modified_at: number, closed_at: number | null, deleted_at: number | null,
timing_at: number, };

export type BriefWindow = { today_end: number, soon_end: number, keep: number | null, };

export type Reason = "follow_up" | "snooze_ended" | "stale" | "inbox";

export type ReviewRow = { reason: Reason, tags: Array<string>, persons: Array<string>, attachment_count: number, id: number, text: string, description: string, status: Status, handed_to: string | null, follow_up_at: number | null, private: boolean, inbox: boolean, important: boolean, snooze_until: number | null, snooze_never: boolean, source: string, created_at: number, modified_at: number, closed_at: number | null, deleted_at: number | null,
timing_at: number, };

export type Brief = {
due: Array<Row>,
added: Array<Row>,
soon: Array<Row>,
untouched: Array<Row>, };

export type BriefAnswer = "yes" | "not_today" | "snooze";

export type Tag = { id: number, name: string, color: string | null, pinned: boolean, use_count: number,
hidden: boolean,
folder_id: number | null, };

export type TagNode = { count: number, id: number, name: string, color: string | null, pinned: boolean, use_count: number,
hidden: boolean,
folder_id: number | null, };

export type Folder = { id: number, kind: string, name: string,
collapsed: boolean,
hidden: boolean, };

export type FolderNode = { count: number, id: number, kind: string, name: string,
collapsed: boolean,
hidden: boolean, };

export type ViewSpec = { list: List, tag_ids: Array<number>, person_ids: Array<number>, tag_folder_ids: Array<number>, person_folder_ids: Array<number>, };

export type SavedView = { id: number, name: string, list: List, tag_ids: Array<number>, person_ids: Array<number>, tag_folder_ids: Array<number>, person_folder_ids: Array<number>, };

export type Person = { id: number, name: string, use_count: number,
color: string | null,
hidden: boolean,
folder_id: number | null, };

export type PersonCount = { count: number, id: number, name: string, use_count: number,
color: string | null,
hidden: boolean,
folder_id: number | null, };

export type RepeatKind = "daily" | "weekdays" | "weekly" | "monthly";

export type Rule = { kind: RepeatKind,
weekday: number | null,
month_day: number | null, };

export type Schedule = { id: number, rule: Rule, next_date: string, paused: boolean, };

export type PileUp = { schedule_id: number,
entry_id: number, text: string, open: number, };

export type Detail = { tags: Array<Tag>, persons: Array<Person>, schedule: Schedule | null, id: number, text: string, description: string, status: Status, handed_to: string | null, follow_up_at: number | null, private: boolean, inbox: boolean, important: boolean, snooze_until: number | null, snooze_never: boolean, source: string, created_at: number, modified_at: number, closed_at: number | null, deleted_at: number | null,
timing_at: number, };

export type Revealed = { id: number, text: string, description: string, };

export type ImportReport = {
added: number,
skipped: number,
failed: number, };

export type Celebrated = { id: number, text: string, private: boolean, closed_at: number, };

export type OutName = { name: string, color: string | null,
hidden: boolean, };

export type OutEntry = { id: number, text: string, due: number | null, waiting: boolean, important: boolean, snooze: number | null,
modified: number,
timing: number,
note: string, };

export type OutLine = {
phone_id: string,
text: string,
state: string,
modified: number, note: string, };

export type Outbox = { tags: Array<OutName>, persons: Array<OutName>, entries: Array<OutEntry>,
lines: Array<OutLine>,
private_skipped: number,
stamp: string,
db_id: string | null, };

export type PhoneLineImport = { phone_id: string, text: string, tag_ids: Array<number>, person_ids: Array<number>, private: boolean, inbox: boolean, important: boolean, follow_up_at: number | null,
repeat: Rule | null, today: string | null,
created: number,
done_at: number | null,
deleted: boolean,
state: string | null, note: string | null, };

export type BatchEntry = { key: string, text: string, description: string, tag_ids: Array<number>, person_ids: Array<number>, private: boolean, inbox: boolean, important: boolean, follow_up_at: number | null, repeat: Rule | null, };

export type BatchReport = { ids: Array<number>, skipped: number, };

export type LastBatch = { at: number, ids: Array<number>, };

