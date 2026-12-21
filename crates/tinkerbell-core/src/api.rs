//! The one command layer between the UI and the core.
//!
//! Every UI call is `dispatch(db, name, args) -> JSON`. The Tauri exe and the
//! dev server both call this one function, so no logic lives in a transport
//! and tests can call it directly.

use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::{Value, json};
use thiserror::Error;

use crate::browse::{List, Sort};
use crate::db::{Db, DbError};
use crate::entry::{EntryPatch, Status};
use crate::folder::FolderKind;
use crate::review::BriefAnswer;
use crate::tag::{Tag, TagNode};

/// ToPhone and FromPhone are system records of the phone link (owner rule, 2026-12-21): the user never sees them as
/// tags. The phone mark and the "Put on phone" button are how they are read and set.
fn is_system_tag(name: &str) -> bool {
    name.eq_ignore_ascii_case("ToPhone") || name.eq_ignore_ascii_case("FromPhone")
}

fn user_tags(tags: Vec<Tag>) -> Vec<Tag> {
    tags.into_iter()
        .filter(|t| !is_system_tag(&t.name))
        .collect()
}

fn user_tag_nodes(nodes: Vec<TagNode>) -> Vec<TagNode> {
    nodes
        .into_iter()
        .filter(|n| !is_system_tag(&n.tag.name))
        .collect()
}

#[derive(Debug, Error)]
pub enum ApiError {
    #[error("unknown command: {0}")]
    UnknownCommand(String),
    #[error("bad arguments for {name}: {reason}")]
    BadArgs { name: String, reason: String },
    #[error(transparent)]
    Db(#[from] DbError),
}

impl ApiError {
    /// A short stable code for the UI (RF3): `unknown_command`, `bad_args`, or the database error's code.
    pub fn code(&self) -> &'static str {
        match self {
            ApiError::UnknownCommand(_) => "unknown_command",
            ApiError::BadArgs { .. } => "bad_args",
            ApiError::Db(e) => e.code(),
        }
    }

    /// What both transports send to the UI: `{"code": …, "message": …}`. The message is the
    /// technical text, kept for the log and as a fallback; the UI shows a sentence for the code.
    pub fn to_json(&self) -> Value {
        json!({ "code": self.code(), "message": self.to_string() })
    }
}

pub type Result<T> = std::result::Result<T, ApiError>;

fn args<T: DeserializeOwned>(name: &str, value: Value) -> Result<T> {
    serde_json::from_value(value).map_err(|e| ApiError::BadArgs {
        name: name.to_string(),
        reason: e.to_string(),
    })
}

/// The selected status list for the sidebar counts; no argument means All open.
fn list_arg(name: &str, value: Value) -> Result<List> {
    #[derive(Deserialize, Default)]
    struct ListArg {
        #[serde(default)]
        list: List,
    }
    if value.is_null() {
        return Ok(List::All);
    }
    Ok(args::<ListArg>(name, value)?.list)
}

fn out<T: serde::Serialize>(value: T) -> Result<Value> {
    // Plain data types always serialize; the fallback only keeps this total.
    Ok(serde_json::to_value(value).unwrap_or(Value::Null))
}

#[derive(Deserialize)]
struct SetRecurrence {
    id: i64,
    rule: Option<crate::recurrence::Rule>,
    today: String,
}

#[derive(Deserialize)]
struct ParseRepeat {
    spec: String,
    today: String,
}

#[derive(Deserialize)]
struct SetSetting {
    key: String,
    value: String,
}

#[derive(Deserialize)]
struct Today {
    today: String,
}

#[derive(Deserialize)]
struct PauseSchedule {
    schedule_id: i64,
    paused: bool,
}

#[derive(Deserialize)]
struct Id {
    id: i64,
}

#[derive(Deserialize)]
struct BriefRange {
    today_end: i64,
    soon_end: i64,
}

#[derive(Deserialize)]
struct BriefDay {
    today: String,
    #[serde(default)]
    hour: u32,
    #[serde(default)]
    answer: Option<BriefAnswer>,
}

#[derive(Deserialize)]
struct Target {
    target: String,
}

#[derive(Deserialize)]
struct EntryId {
    entry_id: i64,
}

#[derive(Deserialize)]
struct CreateEntry {
    text: String,
    #[serde(default = "spark")]
    source: String,
    #[serde(default)]
    tag_ids: Vec<i64>,
    #[serde(default)]
    person_ids: Vec<i64>,
    #[serde(default)]
    private: bool,
    #[serde(default)]
    inbox: bool,
    #[serde(default)]
    important: bool,
    #[serde(default)]
    follow_up_at: Option<i64>,
    /// A line from the phone: its id (for the duplicate check) and the second it was typed.
    #[serde(default)]
    phone_id: Option<String>,
    #[serde(default)]
    phone_created: Option<i64>,
    /// The second the line was ticked off on the phone: it arrives done.
    #[serde(default)]
    phone_done_at: Option<i64>,
    /// Spark's capture: repeat and description land in the same write as the entry (AP4).
    #[serde(default)]
    repeat: Option<crate::recurrence::Rule>,
    #[serde(default)]
    today: Option<String>,
    #[serde(default)]
    description: Option<String>,
}

#[derive(Deserialize)]
struct ParseDue {
    spec: String,
    today: String,
}

#[derive(Deserialize)]
struct Recent {
    #[serde(default = "recent_default")]
    limit: u32,
}

fn recent_default() -> u32 {
    20
}

fn spark() -> String {
    "spark".to_string()
}

#[derive(Deserialize)]
struct UpdateEntry {
    id: i64,
    patch: EntryPatch,
}

#[derive(Deserialize)]
struct HandOff {
    id: i64,
    to: String,
    #[serde(default)]
    follow_up_at: Option<i64>,
}

#[derive(Deserialize)]
struct SetStatus {
    id: i64,
    status: Status,
}

#[derive(Deserialize, Default)]
struct ListEntries {
    status: Option<Status>,
}

#[derive(Deserialize, Default)]
struct Browse {
    #[serde(default)]
    list: List,
    /// Needed for the brief list: the local day.
    #[serde(default)]
    brief: Option<crate::review::BriefWindow>,
    #[serde(default)]
    query: String,
    #[serde(default)]
    sort: Sort,
    #[serde(default)]
    tag_ids: Vec<i64>,
    #[serde(default)]
    person_ids: Vec<i64>,
    /// Folder filters: any tag (or person) inside the folder matches.
    #[serde(default)]
    tag_folder_ids: Vec<i64>,
    #[serde(default)]
    person_folder_ids: Vec<i64>,
}

#[derive(Deserialize, Default)]
struct CountFilters {
    #[serde(default)]
    tag_ids: Vec<i64>,
    #[serde(default)]
    person_ids: Vec<i64>,
    #[serde(default)]
    tag_folder_ids: Vec<i64>,
    #[serde(default)]
    person_folder_ids: Vec<i64>,
}

#[derive(Deserialize)]
struct TagColor {
    id: i64,
    #[serde(default)]
    color: Option<String>,
}

#[derive(Deserialize)]
struct ImportFile {
    name: String,
    content: String,
    /// Local time zone of the caller, seconds east of UTC (the UI owns local time).
    #[serde(default)]
    offset_secs: Option<i32>,
}

#[derive(Deserialize)]
struct FindTags {
    #[serde(default)]
    text: String,
    #[serde(default = "find_default")]
    limit: u32,
}

fn find_default() -> u32 {
    8
}

#[derive(Deserialize)]
struct PhoneIds {
    ids: Vec<String>,
}

#[derive(Deserialize)]
struct SyncFileSet {
    path: String,
    code: String,
}

#[derive(Deserialize)]
struct SyncPartner {
    partner: String,
}

#[derive(Deserialize)]
struct SyncNotePeer {
    device: String,
    name: String,
}

#[derive(Deserialize)]
struct SyncResolve {
    partner: String,
    uid: String,
    field: String,
    take_theirs: bool,
}

#[derive(Deserialize)]
struct SyncMessageArgs {
    message: crate::sync::SyncMessage,
}

#[derive(Deserialize)]
struct SyncLink {
    partner: String,
    entry_id: i64,
}

#[derive(Deserialize)]
struct EntryIds {
    ids: Vec<i64>,
}

#[derive(Deserialize)]
struct BatchArgs {
    operations: Vec<crate::batch::BatchOperation>,
}

#[derive(Deserialize)]
struct MoveTags {
    ids: Vec<i64>,
    target: i64,
    viewing: Vec<i64>,
}

#[derive(Deserialize)]
struct PhoneCloseSeen {
    phone_id: String,
    done_at: i64,
}

#[derive(Deserialize)]
struct PhoneSyncArgs {
    items: Vec<crate::phone_sync::SyncItem>,
    #[serde(default)]
    decisions: std::collections::HashMap<String, String>,
    #[serde(default)]
    dry_run: bool,
}

#[derive(Deserialize)]
struct PhoneStale {
    stamp: Option<String>,
    #[serde(default)]
    held: Vec<(i64, i64)>,
}

#[derive(Deserialize)]
struct PhoneBaseline {
    phone_id: String,
}

#[derive(Deserialize)]
struct PhoneApply {
    marks: Vec<crate::phone::PhoneMark>,
}

#[derive(Deserialize)]
struct CreateBatch {
    entries: Vec<crate::llm_batch::BatchEntry>,
    today: String,
}

#[derive(Deserialize)]
struct BatchKeys {
    keys: Vec<String>,
}

#[derive(Deserialize)]
struct BatchIds {
    ids: Vec<i64>,
}

#[derive(Deserialize)]
struct PhoneConfirm {
    items: Vec<ConfirmItem>,
    delete: bool,
}

#[derive(Deserialize)]
struct ConfirmItem {
    id: i64,
    /// The `modified_at` the code carried; a newer one means the entry changed since.
    #[serde(default)]
    modified: Option<i64>,
}

#[derive(Deserialize)]
struct Name {
    name: String,
}

#[derive(Deserialize)]
struct CreateTag {
    name: String,
}

#[derive(Deserialize)]
struct RenameTag {
    id: i64,
    name: String,
}

#[derive(Deserialize)]
struct Reorder {
    id: i64,
    target_id: i64,
    after: bool,
}

#[derive(Deserialize)]
struct FolderNodes {
    kind: FolderKind,
    #[serde(default)]
    list: List,
}

#[derive(Deserialize)]
struct NewFolder {
    kind: FolderKind,
    name: String,
}

#[derive(Deserialize)]
struct NewView {
    name: String,
    #[serde(flatten)]
    spec: crate::view::ViewSpec,
}

#[derive(Deserialize)]
struct UpdateView {
    id: i64,
    #[serde(flatten)]
    spec: crate::view::ViewSpec,
}

#[derive(Deserialize)]
struct RenameFolder {
    id: i64,
    name: String,
}

#[derive(Deserialize)]
struct CollapseFolder {
    id: i64,
    collapsed: bool,
}

/// Files a tag or person in a folder; no `folder_id` means the top level.
#[derive(Deserialize)]
struct FileItem {
    id: i64,
    #[serde(default)]
    folder_id: Option<i64>,
}

#[derive(Deserialize)]
struct HideItem {
    id: i64,
    hidden: bool,
}

#[derive(Deserialize)]
struct PinTag {
    id: i64,
    pinned: bool,
}

#[derive(Deserialize)]
struct Attach {
    entry_id: i64,
    tag_id: i64,
}

#[derive(Deserialize)]
struct AttachPerson {
    entry_id: i64,
    person_id: i64,
}

#[derive(Deserialize)]
struct WithTag {
    tag_id: i64,
}

#[derive(Deserialize)]
struct UiState {
    key: String,
    value: String,
}

#[derive(Deserialize)]
struct DetailWidth {
    width: Option<i64>,
}

#[derive(Deserialize)]
struct PhoneExe {
    exe: String,
    #[serde(default)]
    app: String,
}

#[derive(Deserialize)]
struct HolidayArgs {
    date: String,
}

/// Run one command. `args` is a JSON object (or `null` when a command takes none).
pub fn dispatch(db: &Db, name: &str, value: Value) -> Result<Value> {
    // A missing body means "no arguments".
    let value = if value.is_null() { json!({}) } else { value };
    match name {
        "now" => out(db.now()),
        "parse_repeat" => {
            let a: ParseRepeat = args(name, value)?;
            out(crate::recurrence::Rule::parse(&a.spec, &a.today))
        }
        "parse_due" => {
            let a: ParseDue = args(name, value)?;
            out(crate::smart::parse_due(&a.spec, &a.today))
        }
        "holiday_hint" => {
            let a: HolidayArgs = args(name, value)?;
            out(crate::holidays::hint(
                &db.settings()?.holiday_state,
                &a.date,
            ))
        }
        "schema_version" => out(db.schema_version()?),
        "settings_view" => out(db.settings_view()?),
        "welcome_pending" => out(db.welcome_pending()?),
        "detail_width" => out(db.detail_width()?),
        "set_detail_width" => {
            let a: DetailWidth = args(name, value)?;
            out(db.set_detail_width(a.width)?)
        }
        "ui_state" => out(db.ui_state()?),
        "set_ui_state" => {
            let a: UiState = args(name, value)?;
            out(db.set_ui_state(&a.key, &a.value)?)
        }
        "welcome_done" => out(db.finish_welcome()?),
        "set_setting" => {
            let a: SetSetting = args(name, value)?;
            db.apply_setting(&a.key, &a.value)?;
            out(db.settings_view()?)
        }

        "create_entry" => {
            let a: CreateEntry = args(name, value)?;
            // A phone line that came in before writes nothing.
            if let Some(phone_id) = &a.phone_id
                && !db.phone_seen(std::slice::from_ref(phone_id))?.is_empty()
            {
                return Err(DbError::AlreadyImported.into());
            }
            // Fail on a bad person before anything is written.
            for person_id in &a.person_ids {
                db.get_person(*person_id)?;
            }
            // Every step below lands, or none does.
            let whole = db.atomic().map_err(DbError::from)?;
            let id = db.create_entry_tagged(
                &a.text,
                &a.source,
                &a.tag_ids,
                a.private,
                a.inbox,
                a.follow_up_at,
            )?;
            if let Some(phone_id) = &a.phone_id {
                db.phone_mark(phone_id, id, a.phone_created.unwrap_or(0))?;
                if let Some(done_at) = a.phone_done_at {
                    db.phone_close(id, done_at)?;
                }
            }
            for person_id in &a.person_ids {
                db.attach_person(id, *person_id)?;
            }
            if a.important {
                db.update_entry(
                    id,
                    &EntryPatch {
                        important: Some(true),
                        ..EntryPatch::default()
                    },
                )?;
            }
            if let Some(rule) = a.repeat {
                let today = a.today.ok_or(DbError::BadSchedule)?;
                db.set_recurrence(id, Some(rule), &today)?;
            }
            if let Some(description) = a.description.filter(|d| !d.trim().is_empty()) {
                db.update_entry(
                    id,
                    &EntryPatch {
                        description: Some(description),
                        ..EntryPatch::default()
                    },
                )?;
            }
            whole.commit().map_err(DbError::from)?;
            out(db.get_entry(id)?)
        }
        "import_phone_line" => {
            let a: crate::phone::PhoneLineImport = args(name, value)?;
            let id = db.import_phone_line(&a)?;
            out(db.get_entry(id)?)
        }
        "batch_seen" => out(db.batch_seen(&args::<BatchKeys>(name, value)?.keys)?),
        "create_batch" => {
            let a: CreateBatch = args(name, value)?;
            out(db.create_batch(&a.entries, &a.today)?)
        }
        "last_batch" => out(db.last_batch()?),
        "undo_batch" => out(db.undo_batch(&args::<BatchIds>(name, value)?.ids)?),
        "database_id" => out(db.database_id()?),
        "phone_outbox" => {
            // The PC version rides along, so the phone can compare it with the one its build knows.
            let mut v = out(db.phone_outbox()?)?;
            v["version"] = json!(crate::update::VERSION);
            Ok(v)
        }
        "phone_confirm" => {
            let a = args::<PhoneConfirm>(name, value)?;
            let items: Vec<(i64, Option<i64>)> =
                a.items.iter().map(|i| (i.id, i.modified)).collect();
            let (confirmed, changed_since) = db.phone_confirm(&items, a.delete)?;
            out(serde_json::json!({ "confirmed": confirmed, "changed_since": changed_since }))
        }
        "phone_sync" => {
            let a: PhoneSyncArgs = args(name, value)?;
            out(db.phone_sync(&a.items, &a.decisions, a.dry_run)?)
        }
        "phone_stale" => {
            let a: PhoneStale = args(name, value)?;
            out(db.phone_stale(a.stamp.as_deref(), &a.held)?)
        }
        "phone_baseline" => {
            let a: PhoneBaseline = args(name, value)?;
            out(db.phone_baseline(&a.phone_id)?)
        }
        "phone_apply" => out(db.phone_apply(&args::<PhoneApply>(name, value)?.marks)?),
        "sync_device" => out(json!({ "id": db.sync_device_id()?, "name": db.sync_device_name()? })),
        "sync_make" => out(db.sync_make(&args::<SyncPartner>(name, value)?.partner)?),
        "sync_receive" => out(db.sync_receive(&args::<SyncMessageArgs>(name, value)?.message)?),
        "sync_link" => {
            let a = args::<SyncLink>(name, value)?;
            out(db.sync_link(&a.partner, a.entry_id)?)
        }
        "sync_unlink" => {
            let a = args::<SyncLink>(name, value)?;
            out(db.sync_unlink(&a.partner, a.entry_id)?)
        }
        "sync_stamps" => {
            let (partner_name, sent, received) =
                db.sync_stamps(&args::<SyncPartner>(name, value)?.partner)?;
            out(json!({ "name": partner_name, "last_sent": sent, "last_received": received }))
        }
        "sync_conflicts" => out(db.sync_conflicts(&args::<SyncPartner>(name, value)?.partner)?),
        "sync_peer" => out(db.sync_peer()?),
        "sync_linked" => out(db.sync_linked_ids()?),
        "sync_states" => out(db.sync_states()?),
        "sync_pending" => out(db.sync_pending(&args::<SyncPartner>(name, value)?.partner)?),
        "sync_note_peer" => {
            let a = args::<SyncNotePeer>(name, value)?;
            out(db.sync_note_peer(&a.device, &a.name)?)
        }
        "sync_send" => {
            // Links the ToPhone entries, then makes the one-way message for the partner.
            let partner = args::<SyncPartner>(name, value)?.partner;
            let linked = db.sync_link_outbox(&partner)?;
            let message = db.sync_make(&partner)?;
            out(json!({ "message": message, "linked": linked }))
        }
        "sync_file_get" => out(db.sync_file_get()?),
        "sync_file_set" => {
            let a = args::<SyncFileSet>(name, value)?;
            out(db.sync_file_set(&a.path, &a.code)?)
        }
        "sync_file_run" => {
            let s = db.sync_file_get()?;
            if s.path.is_empty() {
                return Err(ApiError::BadArgs {
                    name: name.into(),
                    reason: "the sync file is off".into(),
                });
            }
            out(db.sync_file_run(std::path::Path::new(&s.path), &s.code)?)
        }
        "sync_remove_from_phone" => out(db.sync_remove_from_phone(args::<Id>(name, value)?.id)?),
        "sync_resolve" => {
            let a = args::<SyncResolve>(name, value)?;
            out(db.sync_resolve(&a.partner, &a.uid, &a.field, a.take_theirs)?)
        }
        "phone_done" => out(db.phone_done(&args::<EntryIds>(name, value)?.ids)?),
        "phone_close_seen" => {
            let a = args::<PhoneCloseSeen>(name, value)?;
            out(db.phone_close_seen(&a.phone_id, a.done_at)?)
        }
        "phone_seen" => out(db.phone_seen(&args::<PhoneIds>(name, value)?.ids)?),
        "get_entry" => out(db.get_entry(args::<Id>(name, value)?.id)?),
        "update_entry" => {
            let a: UpdateEntry = args(name, value)?;
            out(db.update_entry(a.id, &a.patch)?)
        }
        "set_status" => {
            let a: SetStatus = args(name, value)?;
            out(db.set_status(a.id, a.status)?)
        }
        "apply_many" => {
            let a: BatchArgs = args(name, value)?;
            out(db.apply_many(&a.operations)?)
        }
        "move_tags_many" => {
            let a: MoveTags = args(name, value)?;
            out(db.move_tags_many(&a.ids, a.target, &a.viewing)?)
        }
        "attachments" => out(db.attachments(args::<Id>(name, value)?.id)?),
        "remove_attachment" | "restore_attachment" => {
            #[derive(Deserialize)]
            struct A {
                uid: String,
            }
            let a = args::<A>(name, value)?;
            if name == "remove_attachment" {
                db.remove_attachment(&a.uid)?;
            } else {
                db.restore_attachment(&a.uid)?;
            }
            out(())
        }
        "detail" => {
            let mut d = db.detail(args::<Id>(name, value)?.id)?;
            d.tags = user_tags(d.tags);
            out(d)
        }
        "set_recurrence" => {
            let a: SetRecurrence = args(name, value)?;
            out(db.set_recurrence(a.id, a.rule, &a.today)?)
        }
        "run_recurrences" => out(db.run_recurrences(&args::<Today>(name, value)?.today)?),
        "pile_ups" => out(db.pile_ups()?),
        "set_schedule_paused" => {
            let a: PauseSchedule = args(name, value)?;
            out(db.set_schedule_paused(a.schedule_id, a.paused)?)
        }
        "end_of_day" => out(db.end_of_day()?),
        "end_of_day_count" => out(db.end_of_day_count()?),
        "reveal" => out(db.reveal(args::<Id>(name, value)?.id)?),
        "hand_off" => {
            let a: HandOff = args(name, value)?;
            out(db.hand_off(a.id, &a.to, a.follow_up_at)?)
        }
        "take_back" => out(db.take_back(args::<Id>(name, value)?.id)?),
        "delete_entry" => {
            db.delete_entry(args::<Id>(name, value)?.id)?;
            Ok(Value::Null)
        }
        "restore_entry" => {
            #[derive(Deserialize)]
            struct Restore {
                id: i64,
                snapshot: Option<crate::detail::EntrySnapshot>,
                expected: Option<crate::detail::EntrySnapshot>,
            }
            let a: Restore = args(name, value)?;
            if let Some(snapshot) = a.snapshot {
                let expected = a.expected.ok_or_else(|| ApiError::BadArgs {
                    name: name.to_string(),
                    reason: "missing expected snapshot".into(),
                })?;
                db.restore_entry_snapshot(a.id, &snapshot, &expected)?;
            } else {
                db.restore_entry(a.id)?;
            }
            Ok(Value::Null)
        }
        "recent_entries" => out(db.recent_entries(args::<Recent>(name, value)?.limit)?),
        "list_entries" => out(db.list_entries(args::<ListEntries>(name, value)?.status)?),
        "list_counts" => {
            let a: CountFilters = args(name, value)?;
            out(db.list_counts(
                &a.tag_ids,
                &a.person_ids,
                &a.tag_folder_ids,
                &a.person_folder_ids,
            )?)
        }
        "sidebar_tags" => {
            let list = list_arg(name, value)?;
            out(
                json!({ "items": user_tag_nodes(db.tag_counts_for(list)?), "folders": db.folder_nodes(FolderKind::Tag, list)? }),
            )
        }
        "sidebar_people" => {
            let list = list_arg(name, value)?;
            out(
                json!({ "items": db.person_counts_for(list)?, "folders": db.folder_nodes(FolderKind::Person, list)? }),
            )
        }
        "browse" => {
            let a: Browse = args(name, value)?;
            if let (List::Brief, Some(w)) = (a.list, a.brief.as_ref()) {
                return out(db.browse_brief(
                    w,
                    &a.query,
                    a.sort,
                    &a.tag_ids,
                    &a.person_ids,
                    &a.tag_folder_ids,
                    &a.person_folder_ids,
                )?);
            }
            out(db.browse_filtered(
                a.list,
                &a.query,
                a.sort,
                &a.tag_ids,
                &a.person_ids,
                &a.tag_folder_ids,
                &a.person_folder_ids,
            )?)
        }
        "import_file" => {
            let a: ImportFile = args(name, value)?;
            if let Some(o) = a.offset_secs {
                db.set_local_offset(o);
            }
            out(db.import_file(&a.name, &a.content)?)
        }
        "history" => out(db.history(args::<Id>(name, value)?.id)?),
        "row" => out(db.row(args::<Id>(name, value)?.id)?),

        "list_tags" => out(user_tags(db.list_tags()?)),
        "chip_tags" => out(user_tags(
            db.chip_tags(args::<FindTags>(name, value)?.limit.max(1))?,
        )),
        "find_tags" => {
            let a: FindTags = args(name, value)?;
            out(user_tags(db.find_tags(&a.text, a.limit)?))
        }
        "find_or_create_tag" => out(db.find_or_create_tag(&args::<Name>(name, value)?.name)?),
        "create_tag" => {
            let a: CreateTag = args(name, value)?;
            let id = db.create_tag(&a.name)?;
            out(db.get_tag(id)?)
        }
        "rename_tag" => {
            let a: RenameTag = args(name, value)?;
            db.rename_tag(a.id, &a.name)?;
            out(db.get_tag(a.id)?)
        }
        "reorder_tag" => {
            let a: Reorder = args(name, value)?;
            db.reorder_tag(a.id, a.target_id, a.after)?;
            Ok(Value::Null)
        }
        "reorder_person" => {
            let a: Reorder = args(name, value)?;
            db.reorder_person(a.id, a.target_id, a.after)?;
            Ok(Value::Null)
        }
        "delete_tag" => {
            db.delete_tag(args::<Id>(name, value)?.id)?;
            Ok(Value::Null)
        }
        "set_tag_pinned" => {
            let a: PinTag = args(name, value)?;
            db.set_tag_pinned(a.id, a.pinned)?;
            out(db.get_tag(a.id)?)
        }
        "set_tag_hidden" => {
            let a: HideItem = args(name, value)?;
            db.set_tag_hidden(a.id, a.hidden)?;
            out(db.get_tag(a.id)?)
        }
        "set_person_hidden" => {
            let a: HideItem = args(name, value)?;
            db.set_person_hidden(a.id, a.hidden)?;
            out(db.get_person(a.id)?)
        }
        "set_tag_color" => {
            let a: TagColor = args(name, value)?;
            db.set_tag_color(a.id, a.color.as_deref())?;
            out(db.get_tag(a.id)?)
        }
        "restore_tag" => {
            let id = args::<Id>(name, value)?.id;
            db.restore_tag(id)?;
            out(db.get_tag(id)?)
        }
        "list_views" => out(db.list_views()?),
        "create_view" => {
            let a: NewView = args(name, value)?;
            let id = db.create_view(&a.name, &a.spec)?;
            out(db.get_view(id)?)
        }
        "rename_view" => {
            let a: RenameFolder = args(name, value)?;
            db.rename_view(a.id, &a.name)?;
            out(db.get_view(a.id)?)
        }
        "update_view" => {
            let a: UpdateView = args(name, value)?;
            db.update_view(a.id, &a.spec)?;
            out(db.get_view(a.id)?)
        }
        "delete_view" => {
            db.delete_view(args::<Id>(name, value)?.id)?;
            Ok(Value::Null)
        }
        "restore_view" => {
            let id = args::<Id>(name, value)?.id;
            db.restore_view(id)?;
            out(db.get_view(id)?)
        }
        "folder_nodes" => {
            let a: FolderNodes = args(name, value)?;
            out(db.folder_nodes(a.kind, a.list)?)
        }
        "create_folder" => {
            let a: NewFolder = args(name, value)?;
            let id = db.create_folder(a.kind, &a.name)?;
            out(db.get_folder(id)?)
        }
        "rename_folder" => {
            let a: RenameFolder = args(name, value)?;
            db.rename_folder(a.id, &a.name)?;
            out(db.get_folder(a.id)?)
        }
        "set_folder_collapsed" => {
            let a: CollapseFolder = args(name, value)?;
            db.set_folder_collapsed(a.id, a.collapsed)?;
            out(db.get_folder(a.id)?)
        }
        "set_folder_hidden" => {
            let a: HideItem = args(name, value)?;
            db.set_folder_hidden(a.id, a.hidden)?;
            out(db.get_folder(a.id)?)
        }
        "delete_folder" => {
            db.delete_folder(args::<Id>(name, value)?.id)?;
            Ok(Value::Null)
        }
        "restore_folder" => {
            let id = args::<Id>(name, value)?.id;
            db.restore_folder(id)?;
            out(db.get_folder(id)?)
        }
        "reorder_folder" => {
            let a: Reorder = args(name, value)?;
            db.reorder_folder(a.id, a.target_id, a.after)?;
            Ok(Value::Null)
        }
        "set_tag_folder" => {
            let a: FileItem = args(name, value)?;
            db.set_tag_folder(a.id, a.folder_id)?;
            out(db.get_tag(a.id)?)
        }
        "set_person_folder" => {
            let a: FileItem = args(name, value)?;
            db.set_person_folder(a.id, a.folder_id)?;
            out(db.get_person(a.id)?)
        }
        "tag_counts" => out(user_tag_nodes(db.tag_counts_for(list_arg(name, value)?)?)),
        "list_persons" => out(db.list_persons()?),
        "person_counts" => out(db.person_counts_for(list_arg(name, value)?)?),
        "chip_persons" => out(db.chip_persons(args::<FindTags>(name, value)?.limit.max(1))?),
        "find_persons" => {
            let a: FindTags = args(name, value)?;
            out(db.find_persons(&a.text, a.limit)?)
        }
        "find_or_create_person" => out(db.find_or_create_person(&args::<Name>(name, value)?.name)?),
        "rename_person" => {
            let a: RenameTag = args(name, value)?;
            db.rename_person(a.id, &a.name)?;
            out(db.get_person(a.id)?)
        }
        "delete_person" => {
            db.delete_person(args::<Id>(name, value)?.id)?;
            Ok(Value::Null)
        }
        "restore_person" => {
            let id = args::<Id>(name, value)?.id;
            db.restore_person(id)?;
            out(db.get_person(id)?)
        }
        "attach_person" => {
            let a: AttachPerson = args(name, value)?;
            db.attach_person(a.entry_id, a.person_id)?;
            Ok(Value::Null)
        }
        "detach_person" => {
            let a: AttachPerson = args(name, value)?;
            db.detach_person(a.entry_id, a.person_id)?;
            Ok(Value::Null)
        }
        "attach_tag" => {
            let a: Attach = args(name, value)?;
            db.attach_tag(a.entry_id, a.tag_id)?;
            Ok(Value::Null)
        }
        "detach_tag" => {
            let a: Attach = args(name, value)?;
            db.detach_tag(a.entry_id, a.tag_id)?;
            Ok(Value::Null)
        }
        "review" => out(db.review()?),
        "review_count" => out(db.review_count()?),
        "brief" => {
            let a: BriefRange = args(name, value)?;
            out(db.brief(a.today_end, a.soon_end)?)
        }
        "brief_count" => {
            let a: BriefRange = args(name, value)?;
            out(db.brief_count(a.today_end, a.soon_end)?)
        }
        "update_nudge" => {
            let built = crate::update::build_day();
            let show = match built {
                Some(day) => db.update_nudge(crate::update::VERSION, day)?,
                None => false,
            };
            out(json!({
                "show": show,
                "version": crate::update::VERSION,
                "built": built.map(|d| crate::safety::civil_date(d * 86_400, 0)),
            }))
        }
        "update_nudge_dismiss" => out(db.dismiss_update_nudge(crate::update::VERSION)?),
        "phone_exe_hint" => {
            let a: PhoneExe = args(name, value)?;
            out(json!({
                "tell": db.phone_exe_hint(crate::update::VERSION, &a.exe, &a.app)?,
                "exe": a.exe,
            }))
        }
        "brief_next" => out(db.brief_next(args::<Id>(name, value)?.id)?),
        "brief_due" => {
            let a: BriefDay = args(name, value)?;
            out(db.brief_due(&a.today, a.hour)?)
        }
        "brief_answer" => {
            let a: BriefDay = args(name, value)?;
            let answer = a.answer.ok_or_else(|| ApiError::BadArgs {
                name: name.to_string(),
                reason: "missing answer".to_string(),
            })?;
            out(db.brief_answer(&a.today, answer)?)
        }
        "goto_set" => out(db.goto_set(&args::<Target>(name, value)?.target)?),
        "goto_take" => out(db.goto_take()?),
        "tags_of_entry" => out(user_tags(
            db.tags_of_entry(args::<EntryId>(name, value)?.entry_id)?,
        )),
        "entries_with_tag" => {
            let a: WithTag = args(name, value)?;
            out(db.entries_with_tag(a.tag_id)?)
        }

        other => Err(ApiError::UnknownCommand(other.to_string())),
    }
}
