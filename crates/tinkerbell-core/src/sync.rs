//! Sync engine (PF2, `docs/plans/pocket-full.md` R2, `docs/phone-capture.md` "Sync engine").
//!
//! Every transfer is one-way and complete on its own. A message carries every linked entry the partner has not yet
//! shown it holds, plus this device's state summary (a short hash per linked entry). The sender changes nothing
//! because it sent; sending twice changes nothing on the receiver (idempotent). The receiver merges per field,
//! three ways: the last agreed state (`base`), its own state, the sender's state. If only one side changed a field,
//! that side wins. If both changed it to different values it is a conflict: our value stays and the conflict is kept
//! for the user. Tags and people are sets and merge per element, so they never conflict.
//!
//! The phone has the same engine in `phone/sync.js`; `tools/sync-cases.json` is the shared fixture for both, and
//! `canon` / `hash` must stay byte-identical on both sides.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::db::{Db, DbError, Result};
use crate::entry::EntryPatch;

/// Version of the message format. Older partners keep speaking the old v6/L3 QR formats (phone-capture.md).
pub const MESSAGE_VERSION: u32 = 7;
/// The receiver shows "A transfer back would help" from this many contradictions on.
pub const HINT_AT: usize = 3;

/// Every field of a linked entry that syncs. `tags` and `people` hold uids.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fields {
    pub text: String,
    pub description: String,
    pub status: String,
    pub important: bool,
    pub private: bool,
    pub follow_up_at: Option<i64>,
    pub snooze_until: Option<i64>,
    pub snooze_never: bool,
    pub handed_to: Option<String>,
    pub tags: BTreeSet<String>,
    pub people: BTreeSet<String>,
}

/// The order the fields are named in conflicts and in `canon`.
pub const FIELD_NAMES: [&str; 11] = [
    "text",
    "description",
    "status",
    "important",
    "private",
    "follow_up_at",
    "snooze_until",
    "snooze_never",
    "handed_to",
    "tags",
    "people",
];

fn opt<T: ToString>(v: &Option<T>) -> String {
    v.as_ref().map(|x| x.to_string()).unwrap_or_default()
}

fn flag(b: bool) -> &'static str {
    if b { "1" } else { "0" }
}

impl Fields {
    /// One field as text, the way `canon` and conflicts write it.
    pub fn show(&self, field: &str) -> String {
        match field {
            "text" => self.text.clone(),
            "description" => self.description.clone(),
            "status" => self.status.clone(),
            "important" => flag(self.important).into(),
            "private" => flag(self.private).into(),
            "follow_up_at" => opt(&self.follow_up_at),
            "snooze_until" => opt(&self.snooze_until),
            "snooze_never" => flag(self.snooze_never).into(),
            "handed_to" => opt(&self.handed_to),
            "tags" => self.tags.iter().cloned().collect::<Vec<_>>().join(","),
            "people" => self.people.iter().cloned().collect::<Vec<_>>().join(","),
            _ => String::new(),
        }
    }

    /// All fields in a fixed order, joined by U+001F. Same bytes on every device.
    pub fn canon(&self) -> String {
        FIELD_NAMES
            .iter()
            .map(|f| self.show(f))
            .collect::<Vec<_>>()
            .join("\u{1f}")
    }
}

/// 64-bit FNV-1a of the UTF-8 bytes, 16 lower-case hex digits.
pub fn fnv(text: &str) -> String {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in text.as_bytes() {
        h ^= u64::from(*b);
        h = h.wrapping_mul(0x100000001b3);
    }
    format!("{h:016x}")
}

/// What a device holds of one entry, as one short word: the hash of its fields, or `deleted`.
pub fn state_hash(fields: &Fields, deleted: bool) -> String {
    if deleted {
        "deleted".into()
    } else {
        fnv(&fields.canon())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FieldConflict {
    pub field: String,
    /// The partner's value, as `Fields::show` writes it.
    pub remote: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Merged {
    pub fields: Fields,
    pub conflicts: Vec<FieldConflict>,
    /// Fields where only we changed: the sender's copy is older than ours.
    pub local_newer: usize,
}

/// Three-way merge. `base` is the last agreed state (`None` until the first answer: then any difference conflicts,
/// and sets are united, which loses nothing).
pub fn merge3(base: Option<&Fields>, local: &Fields, remote: &Fields) -> Merged {
    let mut out = local.clone();
    let mut conflicts = Vec::new();
    let mut local_newer = 0;
    for field in FIELD_NAMES {
        let (l, r) = (local.show(field), remote.show(field));
        if l == r {
            continue;
        }
        if field == "tags" || field == "people" {
            let (ls, rs, bs) = if field == "tags" {
                (&local.tags, &remote.tags, base.map(|b| &b.tags))
            } else {
                (&local.people, &remote.people, base.map(|b| &b.people))
            };
            let mut all: BTreeSet<&String> = ls.iter().chain(rs.iter()).collect();
            if let Some(b) = bs {
                all.extend(b.iter());
            }
            let mut merged = BTreeSet::new();
            for x in all {
                let (inl, inr) = (ls.contains(x), rs.contains(x));
                let keep = if inl == inr {
                    inl
                } else if let Some(b) = bs {
                    // One side changed this element; the side that still equals the base did not.
                    if b.contains(x) == inr { inl } else { inr }
                } else {
                    true
                };
                if keep {
                    merged.insert(x.clone());
                }
            }
            if field == "tags" {
                out.tags = merged;
            } else {
                out.people = merged;
            }
            if base.is_some_and(|b| b.show(field) == r) {
                local_newer += 1;
            }
            continue;
        }
        let b = base.map(|b| b.show(field));
        if b.as_deref() == Some(r.as_str()) {
            local_newer += 1; // only we changed it
        } else if b.as_deref() == Some(l.as_str()) {
            take(&mut out, remote, field);
        } else {
            conflicts.push(FieldConflict {
                field: field.into(),
                remote: r,
            });
        }
    }
    Merged {
        fields: out,
        conflicts,
        local_newer,
    }
}

fn take(out: &mut Fields, from: &Fields, field: &str) {
    match field {
        "text" => out.text = from.text.clone(),
        "description" => out.description = from.description.clone(),
        "status" => out.status = from.status.clone(),
        "important" => out.important = from.important,
        "private" => out.private = from.private,
        "follow_up_at" => out.follow_up_at = from.follow_up_at,
        "snooze_until" => out.snooze_until = from.snooze_until,
        "snooze_never" => out.snooze_never = from.snooze_never,
        "handed_to" => out.handed_to = from.handed_to.clone(),
        "tags" => out.tags = from.tags.clone(),
        "people" => out.people = from.people.clone(),
        _ => {}
    }
}

// ----- the message -------------------------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FolderItem {
    pub uid: String,
    /// `tag` or `person`.
    pub kind: String,
    pub name: String,
}

/// A tag or a person. `folder` is a folder uid; `color` only counts for tags.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ListItem {
    pub uid: String,
    pub name: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub folder: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EntryState {
    pub uid: String,
    pub deleted: bool,
    /// When the sender last changed it (unix seconds). For display; merging never uses clocks.
    pub at: i64,
    pub fields: Fields,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncMessage {
    pub v: u32,
    pub device: String,
    pub name: String,
    pub sent_at: i64,
    pub folders: Vec<FolderItem>,
    pub tags: Vec<ListItem>,
    pub people: Vec<ListItem>,
    /// Linked entries that changed since the partner last showed what it holds.
    pub entries: Vec<EntryState>,
    /// Every linked entry: uid to `state_hash`. This is the sender's ack, whatever the partner sent before.
    pub summary: BTreeMap<String, String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct SyncReport {
    pub created: usize,
    pub updated: usize,
    pub deleted: usize,
    /// Entries with at least one new open conflict.
    pub conflicts: usize,
    /// Entries where the sender's copy is older than our own change.
    pub behind: usize,
    /// Show "A transfer back would help" (conflicts plus `behind` reach `HINT_AT`).
    pub hint: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct OpenConflict {
    pub uid: String,
    pub field: String,
    pub remote: String,
}

// ----- the database side ---------------------------------------------------------------------------------------

impl Db {
    /// This device's random id (made once), shared with attachments.
    pub fn sync_device_id(&self) -> Result<String> {
        if let Some(id) = self.meta_get("device_id")? {
            return Ok(id);
        }
        let id = crate::db::new_uuid_v4();
        self.meta_set("device_id", &id)?;
        Ok(id)
    }

    pub fn sync_device_name(&self) -> Result<String> {
        Ok(self.meta_get("device_name")?.unwrap_or_else(|| "PC".into()))
    }

    pub fn set_sync_device_name(&self, name: &str) -> Result<()> {
        self.meta_set("device_name", name.trim())
    }

    /// The local id of the entry with this uid (deleted ones too).
    pub fn sync_entry_id(&self, uid: &str) -> Result<Option<i64>> {
        Ok(self
            .conn
            .query_row("SELECT id FROM entry WHERE uid = ?1", [uid], |r| r.get(0))
            .optional()?)
    }

    /// The uid of an entry.
    pub fn sync_entry_uid(&self, id: i64) -> Result<String> {
        Ok(self
            .conn
            .query_row("SELECT uid FROM entry WHERE id = ?1", [id], |r| r.get(0))?)
    }

    fn uids_of(&self, sql: &str, entry_id: i64) -> Result<BTreeSet<String>> {
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt.query_map([entry_id], |r| r.get::<_, String>(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The synced fields of an entry as they are now.
    pub fn sync_fields(&self, entry_id: i64) -> Result<Fields> {
        let e = self.get_entry(entry_id)?;
        Ok(Fields {
            text: e.text,
            description: e.description,
            status: e.status.as_str().into(),
            important: e.important,
            private: e.private,
            follow_up_at: e.follow_up_at,
            snooze_until: e.snooze_until,
            snooze_never: e.snooze_never,
            handed_to: e.handed_to,
            tags: self.uids_of(
                "SELECT t.uid FROM entry_tag et JOIN tag t ON t.id = et.tag_id WHERE et.entry_id = ?1 AND t.deleted_at IS NULL",
                entry_id,
            )?,
            people: self.uids_of(
                "SELECT p.uid FROM entry_person ep JOIN person p ON p.id = ep.person_id WHERE ep.entry_id = ?1 AND p.deleted_at IS NULL",
                entry_id,
            )?,
        })
    }

    fn ensure_partner(&self, device: &str, name: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sync_partner (device_id, name) VALUES (?1, ?2)
             ON CONFLICT (device_id) DO UPDATE SET name = CASE WHEN ?2 = '' THEN name ELSE ?2 END",
            params![device, name],
        )?;
        Ok(())
    }

    /// Links an entry to a partner: from now on it is part of every transfer. Linking twice changes nothing.
    pub fn sync_link(&self, partner: &str, entry_id: i64) -> Result<()> {
        self.writable()?;
        let uid: String =
            self.conn
                .query_row("SELECT uid FROM entry WHERE id = ?1", [entry_id], |r| {
                    r.get(0)
                })?;
        self.ensure_partner(partner, "")?;
        self.conn.execute(
            "INSERT OR IGNORE INTO sync_base (partner, uid) VALUES (?1, ?2)",
            params![partner, uid],
        )?;
        Ok(())
    }

    /// Ends the link ("Remove from phone"). The entry stays; the partner keeps its copy.
    pub fn sync_unlink(&self, partner: &str, entry_id: i64) -> Result<()> {
        self.writable()?;
        let uid: String =
            self.conn
                .query_row("SELECT uid FROM entry WHERE id = ?1", [entry_id], |r| {
                    r.get(0)
                })?;
        self.conn.execute(
            "DELETE FROM sync_base WHERE partner = ?1 AND uid = ?2",
            params![partner, uid],
        )?;
        self.conn.execute(
            "DELETE FROM sync_conflict WHERE partner = ?1 AND uid = ?2",
            params![partner, uid],
        )?;
        Ok(())
    }

    pub fn sync_is_linked(&self, partner: &str, entry_id: i64) -> Result<bool> {
        Ok(self
            .conn
            .query_row(
                "SELECT 1 FROM sync_base b JOIN entry e ON e.uid = b.uid WHERE b.partner = ?1 AND e.id = ?2",
                params![partner, entry_id],
                |_| Ok(()),
            )
            .optional()?
            .is_some())
    }

    /// "<device>: last sent …, last received …" for the status line.
    pub fn sync_stamps(&self, partner: &str) -> Result<(String, Option<i64>, Option<i64>)> {
        Ok(self
            .conn
            .query_row(
                "SELECT name, last_sent, last_received FROM sync_partner WHERE device_id = ?1",
                [partner],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?
            .unwrap_or_default())
    }

    pub fn sync_conflicts(&self, partner: &str) -> Result<Vec<OpenConflict>> {
        let mut stmt =
            self.conn.prepare("SELECT uid, field, remote FROM sync_conflict WHERE partner = ?1 ORDER BY at, uid, field")?;
        let rows = stmt.query_map([partner], |r| {
            Ok(OpenConflict {
                uid: r.get(0)?,
                field: r.get(1)?,
                remote: r.get(2)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The message for one partner: what it has not yet shown it holds, and our summary.
    pub fn sync_make(&self, partner: &str) -> Result<SyncMessage> {
        self.writable()?;
        self.ensure_partner(partner, "")?;
        let with_private = self.settings()?.phone_private;
        let mut entries = Vec::new();
        let mut summary = BTreeMap::new();
        let mut stmt = self.conn.prepare(
            "SELECT b.uid, b.peer_hash, e.id, e.deleted_at, e.modified_at FROM sync_base b
             JOIN entry e ON e.uid = b.uid WHERE b.partner = ?1 ORDER BY e.id",
        )?;
        type Row = (String, Option<String>, i64, Option<i64>, i64);
        let rows: Vec<Row> = stmt
            .query_map([partner], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?))
            })?
            .collect::<rusqlite::Result<_>>()?;
        for (uid, peer, id, deleted_at, at) in rows {
            let fields = self.sync_fields(id)?;
            if fields.private && !with_private && deleted_at.is_none() {
                continue; // private entries stay home unless the setting says otherwise
            }
            let hash = state_hash(&fields, deleted_at.is_some());
            if peer.as_deref() != Some(hash.as_str()) {
                entries.push(EntryState {
                    uid: uid.clone(),
                    deleted: deleted_at.is_some(),
                    at,
                    fields,
                });
            }
            summary.insert(uid, hash);
        }
        let folders = self.sync_list(
            "SELECT uid, kind, name FROM folder WHERE deleted_at IS NULL ORDER BY id",
            |r| {
                Ok(FolderItem {
                    uid: r.get(0)?,
                    kind: r.get(1)?,
                    name: r.get(2)?,
                })
            },
        )?;
        let tags = self.sync_list(
            "SELECT t.uid, t.name, t.color, f.uid FROM tag t LEFT JOIN folder f ON f.id = t.folder_id
             WHERE t.deleted_at IS NULL ORDER BY t.id",
            |r| Ok(ListItem { uid: r.get(0)?, name: r.get(1)?, color: r.get(2)?, folder: r.get(3)? }),
        )?;
        let people = self.sync_list(
            "SELECT p.uid, p.name, NULL, f.uid FROM person p LEFT JOIN folder f ON f.id = p.folder_id
             WHERE p.deleted_at IS NULL ORDER BY p.id",
            |r| Ok(ListItem { uid: r.get(0)?, name: r.get(1)?, color: r.get(2)?, folder: r.get(3)? }),
        )?;
        let now = self.now();
        self.conn.execute(
            "UPDATE sync_partner SET last_sent = ?2 WHERE device_id = ?1",
            params![partner, now],
        )?;
        Ok(SyncMessage {
            v: MESSAGE_VERSION,
            device: self.sync_device_id()?,
            name: self.sync_device_name()?,
            sent_at: now,
            folders,
            tags,
            people,
            entries,
            summary,
        })
    }

    fn sync_list<T>(
        &self,
        sql: &str,
        f: impl Fn(&rusqlite::Row) -> rusqlite::Result<T>,
    ) -> Result<Vec<T>> {
        let mut stmt = self.conn.prepare(sql)?;
        let rows = stmt.query_map([], f)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Takes a message in. Idempotent: the same message twice changes nothing the second time.
    pub fn sync_receive(&self, msg: &SyncMessage) -> Result<SyncReport> {
        self.writable()?;
        if msg.device.is_empty() || msg.device == self.sync_device_id()? {
            return Err(DbError::BadImport("the message is from this device".into()));
        }
        if msg.v < MESSAGE_VERSION {
            return Err(DbError::BadImport(format!(
                "message version {} is not understood",
                msg.v
            )));
        }
        let tx = self.atomic()?;
        let now = self.now();
        self.ensure_partner(&msg.device, &msg.name)?;
        self.conn.execute(
            "UPDATE sync_partner SET last_received = ?2 WHERE device_id = ?1",
            params![msg.device, now],
        )?;

        let folders = self.sync_take_folders(&msg.folders)?;
        let tags = self.sync_take_list("tag", &msg.tags, &folders)?;
        let people = self.sync_take_list("person", &msg.people, &folders)?;

        let mut report = SyncReport::default();
        let mut shown: BTreeMap<String, String> = BTreeMap::new();
        for e in &msg.entries {
            shown.insert(e.uid.clone(), state_hash(&e.fields, e.deleted));
            let mut remote = e.fields.clone();
            remote.tags = remote
                .tags
                .iter()
                .map(|u| tags.get(u).cloned().unwrap_or_else(|| u.clone()))
                .collect();
            remote.people = remote
                .people
                .iter()
                .map(|u| people.get(u).cloned().unwrap_or_else(|| u.clone()))
                .collect();
            self.sync_take_entry(&msg.device, e, &remote, now, &mut report)?;
        }
        // The partner's summary is its ack: what it holds now. Where that equals what we hold, we have agreed.
        for (uid, hash) in &msg.summary {
            let Some(id) = self.sync_entry_id(uid)? else {
                continue;
            };
            let linked: Option<Option<String>> = self
                .conn
                .query_row(
                    "SELECT peer_hash FROM sync_base WHERE partner = ?1 AND uid = ?2",
                    params![msg.device, uid],
                    |r| r.get(0),
                )
                .optional()?;
            if linked.is_none() {
                continue;
            }
            self.conn.execute(
                "UPDATE sync_base SET peer_hash = ?3 WHERE partner = ?1 AND uid = ?2",
                params![msg.device, uid, shown.get(uid).unwrap_or(hash)],
            )?;
            let fields = self.sync_fields(id)?;
            let deleted: bool = self.conn.query_row(
                "SELECT deleted_at IS NOT NULL FROM entry WHERE id = ?1",
                [id],
                |r| r.get(0),
            )?;
            if state_hash(&fields, deleted) == *hash && !deleted {
                self.sync_set_base(&msg.device, uid, Some(&fields))?;
                self.conn.execute(
                    "DELETE FROM sync_conflict WHERE partner = ?1 AND uid = ?2",
                    params![msg.device, uid],
                )?;
            }
        }
        report.hint = report.conflicts + report.behind >= HINT_AT;
        tx.commit()?;
        Ok(report)
    }

    fn sync_set_base(&self, partner: &str, uid: &str, base: Option<&Fields>) -> Result<()> {
        let json = base
            .map(serde_json::to_string)
            .transpose()
            .map_err(|e| DbError::BadImport(e.to_string()))?;
        self.conn.execute(
            "UPDATE sync_base SET base = ?3 WHERE partner = ?1 AND uid = ?2",
            params![partner, uid, json],
        )?;
        Ok(())
    }

    fn sync_base_of(&self, partner: &str, uid: &str) -> Result<Option<Fields>> {
        let json: Option<Option<String>> = self
            .conn
            .query_row(
                "SELECT base FROM sync_base WHERE partner = ?1 AND uid = ?2",
                params![partner, uid],
                |r| r.get(0),
            )
            .optional()?;
        match json.flatten() {
            Some(j) => Ok(serde_json::from_str(&j).ok()),
            None => Ok(None),
        }
    }

    fn sync_take_folders(&self, items: &[FolderItem]) -> Result<HashMap<String, String>> {
        let mut map = HashMap::new();
        for f in items {
            let found: Option<String> = self
                .conn
                .query_row(
                    "SELECT uid FROM folder WHERE deleted_at IS NULL AND (uid = ?1 OR (kind = ?2 AND name = ?3 COLLATE NOCASE)) ORDER BY uid = ?1 DESC",
                    params![f.uid, f.kind, f.name],
                    |r| r.get(0),
                )
                .optional()?;
            match found {
                Some(local) => {
                    map.insert(f.uid.clone(), local);
                }
                None => {
                    self.conn.execute(
                        "INSERT INTO folder (kind, name, uid) VALUES (?1, ?2, ?3)",
                        params![f.kind, f.name, f.uid],
                    )?;
                    map.insert(f.uid.clone(), f.uid.clone());
                }
            }
        }
        Ok(map)
    }

    /// Tags or people: found by uid, else by name; made if missing. Returns remote uid to local uid.
    fn sync_take_list(
        &self,
        table: &str,
        items: &[ListItem],
        folders: &HashMap<String, String>,
    ) -> Result<HashMap<String, String>> {
        let mut map = HashMap::new();
        for it in items {
            let found: Option<String> = self
                .conn
                .query_row(
                    &format!("SELECT uid FROM {table} WHERE deleted_at IS NULL AND (uid = ?1 OR name = ?2 COLLATE NOCASE) ORDER BY uid = ?1 DESC"),
                    params![it.uid, it.name],
                    |r| r.get(0),
                )
                .optional()?;
            if let Some(local) = found {
                map.insert(it.uid.clone(), local);
                continue;
            }
            let folder_id: Option<i64> = match it.folder.as_ref().and_then(|u| folders.get(u)) {
                Some(local) => self
                    .conn
                    .query_row("SELECT id FROM folder WHERE uid = ?1", [local], |r| {
                        r.get(0)
                    })
                    .optional()?,
                None => None,
            };
            if table == "tag" {
                self.conn.execute(
                    "INSERT INTO tag (name, color, folder_id, uid) VALUES (?1, ?2, ?3, ?4)",
                    params![it.name, it.color, folder_id, it.uid],
                )?;
            } else {
                self.conn.execute(
                    "INSERT INTO person (name, folder_id, uid) VALUES (?1, ?2, ?3)",
                    params![it.name, folder_id, it.uid],
                )?;
            }
            map.insert(it.uid.clone(), it.uid.clone());
        }
        Ok(map)
    }

    fn sync_take_entry(
        &self,
        partner: &str,
        e: &EntryState,
        remote: &Fields,
        now: i64,
        report: &mut SyncReport,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT OR IGNORE INTO sync_base (partner, uid) VALUES (?1, ?2)",
            params![partner, e.uid],
        )?;
        let base = self.sync_base_of(partner, &e.uid)?;
        let Some(id) = self.sync_entry_id(&e.uid)? else {
            if e.deleted {
                return Ok(());
            }
            let id = self.create_entry(&remote.text, "sync")?;
            self.conn.execute(
                "UPDATE entry SET uid = ?2 WHERE id = ?1",
                params![id, e.uid],
            )?;
            self.sync_apply(id, &self.sync_fields(id)?, remote)?;
            self.sync_set_base(partner, &e.uid, Some(&self.sync_fields(id)?))?;
            report.created += 1;
            return Ok(());
        };
        let local_deleted: bool = self.conn.query_row(
            "SELECT deleted_at IS NOT NULL FROM entry WHERE id = ?1",
            [id],
            |r| r.get(0),
        )?;
        let local = self.sync_fields(id)?;
        if local_deleted || e.deleted {
            let same_as_base = base.as_ref() == Some(if e.deleted { &local } else { remote });
            if local_deleted && e.deleted {
                return Ok(());
            }
            if e.deleted && same_as_base {
                self.delete_entry(id)?;
                report.deleted += 1;
            } else if e.deleted || !same_as_base {
                // Deleted on one side, changed on the other: the user decides. We keep what we have.
                self.sync_put_conflict(
                    partner,
                    &e.uid,
                    "deleted",
                    &if e.deleted {
                        "deleted".into()
                    } else {
                        remote.canon()
                    },
                    now,
                )?;
                report.conflicts += 1;
            }
            return Ok(());
        }
        let merged = merge3(base.as_ref(), &local, remote);
        if merged.fields != local {
            self.sync_apply(id, &local, &merged.fields)?;
            report.updated += 1;
        }
        self.conn.execute(
            "DELETE FROM sync_conflict WHERE partner = ?1 AND uid = ?2",
            params![partner, e.uid],
        )?;
        for c in &merged.conflicts {
            self.sync_put_conflict(partner, &e.uid, &c.field, &c.remote, now)?;
        }
        if merged.conflicts.is_empty() {
            self.sync_set_base(partner, &e.uid, Some(&merged.fields))?;
        } else {
            report.conflicts += 1;
        }
        if merged.local_newer > 0 && merged.conflicts.is_empty() {
            report.behind += 1;
        }
        Ok(())
    }

    fn sync_put_conflict(
        &self,
        partner: &str,
        uid: &str,
        field: &str,
        remote: &str,
        now: i64,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO sync_conflict (partner, uid, field, remote, at) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT (partner, uid, field) DO UPDATE SET remote = excluded.remote",
            params![partner, uid, field, remote, now],
        )?;
        Ok(())
    }

    /// Writes `to` into the entry, changing only what differs from `from`.
    fn sync_apply(&self, id: i64, from: &Fields, to: &Fields) -> Result<()> {
        let mut p = EntryPatch::default();
        if from.text != to.text {
            p.text = Some(to.text.clone());
        }
        if from.description != to.description {
            p.description = Some(to.description.clone());
        }
        if from.handed_to != to.handed_to {
            p.handed_to = Some(to.handed_to.clone());
        }
        if from.follow_up_at != to.follow_up_at {
            p.follow_up_at = Some(to.follow_up_at);
        }
        if from.private != to.private {
            p.private = Some(to.private);
        }
        if from.important != to.important {
            p.important = Some(to.important);
        }
        if from.snooze_until != to.snooze_until {
            p.snooze_until = Some(to.snooze_until);
        }
        if from.snooze_never != to.snooze_never {
            p.snooze_never = Some(to.snooze_never);
        }
        self.update_entry(id, &p)?;
        if from.status != to.status {
            let status = match to.status.as_str() {
                "waiting" => crate::entry::Status::Waiting,
                "done" => crate::entry::Status::Done,
                _ => crate::entry::Status::Open,
            };
            self.set_status(id, status)?;
        }
        for uid in from.tags.difference(&to.tags) {
            if let Some(t) = self
                .conn
                .query_row("SELECT id FROM tag WHERE uid = ?1", [uid], |r| r.get(0))
                .optional()?
            {
                self.detach_tag(id, t)?;
            }
        }
        for uid in to.tags.difference(&from.tags) {
            if let Some(t) = self
                .conn
                .query_row("SELECT id FROM tag WHERE uid = ?1", [uid], |r| r.get(0))
                .optional()?
            {
                self.attach_tag(id, t)?;
            }
        }
        for uid in from.people.difference(&to.people) {
            if let Some(t) = self
                .conn
                .query_row("SELECT id FROM person WHERE uid = ?1", [uid], |r| r.get(0))
                .optional()?
            {
                self.detach_person(id, t)?;
            }
        }
        for uid in to.people.difference(&from.people) {
            if let Some(t) = self
                .conn
                .query_row("SELECT id FROM person WHERE uid = ?1", [uid], |r| r.get(0))
                .optional()?
            {
                self.attach_person(id, t)?;
            }
        }
        Ok(())
    }
}
