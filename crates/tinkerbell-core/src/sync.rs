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
    /// The repeat rule as text: `daily`, `weekdays`, `weekly:<0-6>`, `monthly:<1-31>`, or empty for none. Pause is not synced.
    #[serde(default)]
    pub repeat: String,
}

/// The order the fields are named in conflicts and in `canon`.
pub const FIELD_NAMES: [&str; 12] = [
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
    "repeat",
];

/// A repeat rule as the text the engines compare: `daily`, `weekdays`, `weekly:3`, `monthly:15`.
pub fn rule_text(rule: &crate::recurrence::Rule) -> String {
    use crate::recurrence::Kind;
    match rule.kind {
        Kind::Daily => "daily".into(),
        Kind::Weekdays => "weekdays".into(),
        Kind::Weekly => format!("weekly:{}", rule.weekday.unwrap_or(1).rem_euclid(7)),
        Kind::Monthly => format!("monthly:{}", rule.month_day.unwrap_or(1).clamp(1, 31)),
    }
}

/// The rule for that text; empty or unknown text means no repeat.
pub fn rule_from_text(text: &str) -> Option<crate::recurrence::Rule> {
    use crate::recurrence::{Kind, Rule};
    let (word, num) = match text.split_once(':') {
        Some((w, n)) => (w, n.parse::<i64>().ok()),
        None => (text, None),
    };
    match (word, num) {
        ("daily", _) => Some(Rule {
            kind: Kind::Daily,
            weekday: None,
            month_day: None,
        }),
        ("weekdays", _) => Some(Rule {
            kind: Kind::Weekdays,
            weekday: None,
            month_day: None,
        }),
        ("weekly", Some(d)) if (0..=6).contains(&d) => Some(Rule {
            kind: Kind::Weekly,
            weekday: Some(d),
            month_day: None,
        }),
        ("monthly", Some(d)) if (1..=31).contains(&d) => Some(Rule {
            kind: Kind::Monthly,
            weekday: None,
            month_day: Some(d),
        }),
        _ => None,
    }
}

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
            "repeat" => self.repeat.clone(),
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

impl Fields {
    /// The reverse of `canon` (conflicts about a deleted entry carry the partner's whole state this way).
    pub fn from_canon(text: &str) -> Option<Fields> {
        let p: Vec<&str> = text.split('\u{1f}').collect();
        if p.len() != FIELD_NAMES.len() {
            return None;
        }
        let mut f = Fields {
            text: String::new(),
            description: String::new(),
            status: "open".into(),
            important: false,
            private: false,
            follow_up_at: None,
            snooze_until: None,
            snooze_never: false,
            handed_to: None,
            tags: BTreeSet::new(),
            people: BTreeSet::new(),
            repeat: String::new(),
        };
        for (name, value) in FIELD_NAMES.iter().zip(p) {
            f.set_from_text(name, value);
        }
        Some(f)
    }

    /// Sets one field from the text `show` writes.
    pub fn set_from_text(&mut self, field: &str, value: &str) {
        let set = |v: &str| -> BTreeSet<String> {
            v.split(',')
                .filter(|x| !x.is_empty())
                .map(String::from)
                .collect()
        };
        match field {
            "text" => self.text = value.into(),
            "description" => self.description = value.into(),
            "status" => self.status = value.into(),
            "important" => self.important = value == "1",
            "private" => self.private = value == "1",
            "follow_up_at" => self.follow_up_at = value.parse().ok(),
            "snooze_until" => self.snooze_until = value.parse().ok(),
            "snooze_never" => self.snooze_never = value == "1",
            "handed_to" => self.handed_to = (!value.is_empty()).then(|| value.to_string()),
            "tags" => self.tags = set(value),
            "people" => self.people = set(value),
            "repeat" => self.repeat = value.into(),
            _ => {}
        }
    }
}

/// The device Send goes to, with the status line's times.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SyncPeer {
    pub id: String,
    pub name: String,
    pub last_sent: Option<i64>,
    pub last_received: Option<i64>,
}

/// How a linked task stands with the phone, for the mark in the list.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct SyncState {
    pub id: i64,
    /// `both` (in sync, both ways), `pending` (a change here waits for the next Send to phone) or
    /// `to_phone` (the phone keeps its own changes; only ours go there).
    pub state: String,
}

/// What the next Send to the phone would carry, for the Phone screen.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct SyncPending {
    /// One line per linked task that differs from what the phone last showed: its text and what happened to it.
    pub items: Vec<PendingItem>,
    /// Tasks imported from the phone that are not linked yet. They join with the phone's next Send to PC.
    pub unlinked_from_phone: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct PendingItem {
    pub text: String,
    pub deleted: bool,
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
    merge3_with(base, local, remote, &[])
}

/// Like `merge3`, but a field named in `decided` was settled by the sender's user ("keep mine"): the sender's value wins.
pub fn merge3_with(
    base: Option<&Fields>,
    local: &Fields,
    remote: &Fields,
    decided: &[String],
) -> Merged {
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
        if decided.iter().any(|d| d == field) {
            take(&mut out, remote, field);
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
        "repeat" => out.repeat = from.repeat.clone(),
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
    /// Fields the sender's user settled with "keep mine" in the Decide popup: the receiver takes the sender's value.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub decided: Vec<String>,
    /// The phone's own line id for a task made on the phone. A task the laptop imported from an older transfer is
    /// matched by it and takes this `uid`, so it is one task, linked, not a copy.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub phone_id: Option<String>,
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
    /// Linked tasks whose owner keeps the changes of this device to itself: they never send entries here,
    /// but the partner's changes still reach them. The phone's "Keep my changes on this phone".
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub one_way: Vec<String>,
    /// Tasks the sender's user took off the sync: the receiver stops linking them until they come back.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub left: Vec<String>,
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
    /// The partner's value, as `Fields::show` writes it (`deleted` for a deleted task).
    pub remote: String,
    /// The task's text here (the private placeholder for a private task).
    pub text: String,
    /// Our value, written the same way. Empty for a private task.
    pub mine: String,
    /// The task is private: both values stay hidden in the Decide popup.
    pub private: bool,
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
            repeat: self.schedule_of_entry(entry_id)?.map(|s| rule_text(&s.rule)).unwrap_or_default(),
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

    /// Makes sure a partner row exists (the sync file meets a device before any message from it).
    pub(crate) fn sync_note_partner(&self, device: &str, name: &str) -> Result<()> {
        self.ensure_partner(device, name)
    }

    /// Links an entry to a partner: from now on it is part of every transfer. Linking twice changes nothing.
    pub fn sync_link(&self, partner: &str, entry_id: i64) -> Result<()> {
        self.writable()?;
        let uid = self.sync_entry_uid(entry_id)?;
        self.conn
            .execute("DELETE FROM sync_left WHERE uid = ?1", [&uid])?;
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
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, String>(2)?,
            ))
        })?;
        let mut out = Vec::new();
        for row in rows {
            let (uid, field, remote) = row?;
            let (mut text, mut mine, mut private) = (String::new(), String::new(), false);
            if let Some(id) = self.sync_entry_id(&uid)? {
                let f = self.sync_fields(id)?;
                private = f.private;
                text = if private {
                    crate::browse::PRIVATE_PLACEHOLDER.to_string()
                } else {
                    f.text.clone()
                };
                if !private {
                    mine = if field == "deleted" {
                        match self.get_entry(id)?.deleted_at {
                            Some(_) => "deleted".into(),
                            None => f.canon(),
                        }
                    } else {
                        f.show(&field)
                    };
                }
            }
            out.push(OpenConflict {
                uid,
                field,
                remote,
                text,
                mine,
                private,
            });
        }
        Ok(out)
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
                    phone_id: None,
                    uid: uid.clone(),
                    deleted: deleted_at.is_some(),
                    at,
                    fields,
                    decided: self.sync_decided_for(partner, &uid)?,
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
            one_way: Vec::new(),
            left: self.sync_left_of(partner)?,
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
        self.meta_set("sync_last_partner", &msg.device)?;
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
            let left: bool = self.conn.query_row(
                "SELECT EXISTS (SELECT 1 FROM sync_left WHERE partner = ?1 AND uid = ?2)",
                params![msg.device, e.uid],
                |r| r.get(0),
            )?;
            if left {
                continue; // taken off the phone: nothing of it comes in until it is put back
            }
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
        // The partner says which linked tasks it keeps its own changes for.
        self.conn.execute(
            "UPDATE sync_base SET one_way = 0 WHERE partner = ?1",
            [&msg.device],
        )?;
        for uid in &msg.one_way {
            self.conn.execute(
                "UPDATE sync_base SET one_way = 1 WHERE partner = ?1 AND uid = ?2",
                params![msg.device, uid],
            )?;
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
                self.sync_decided_clear(&msg.device, uid)?;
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

    // ----- PF3: Send, Decide, Remove from phone ---------------------------------------------------------------

    fn sync_decided_all(&self) -> Result<BTreeMap<String, Vec<String>>> {
        Ok(self
            .meta_get("sync_decided")?
            .and_then(|j| serde_json::from_str(&j).ok())
            .unwrap_or_default())
    }

    fn sync_decided_save(&self, map: &BTreeMap<String, Vec<String>>) -> Result<()> {
        let json = serde_json::to_string(map).map_err(|e| DbError::BadImport(e.to_string()))?;
        self.meta_set("sync_decided", &json)
    }

    fn sync_decided_for(&self, partner: &str, uid: &str) -> Result<Vec<String>> {
        Ok(self
            .sync_decided_all()?
            .remove(&format!("{partner}|{uid}"))
            .unwrap_or_default())
    }

    fn sync_decided_clear(&self, partner: &str, uid: &str) -> Result<()> {
        let mut all = self.sync_decided_all()?;
        if all.remove(&format!("{partner}|{uid}")).is_some() {
            self.sync_decided_save(&all)?;
        }
        Ok(())
    }

    /// The state of every linked, undeleted entry, for the marks in the list. Changes nothing.
    pub fn sync_states(&self) -> Result<Vec<SyncState>> {
        let with_private = self.settings()?.phone_private;
        let mut stmt = self.conn.prepare(
            "SELECT e.id, b.peer_hash, b.one_way FROM sync_base b JOIN entry e ON e.uid = b.uid
             WHERE e.deleted_at IS NULL ORDER BY e.id",
        )?;
        let rows: Vec<(i64, Option<String>, bool)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut out: Vec<SyncState> = Vec::new();
        for (id, peer, one_way) in rows {
            if out.last().is_some_and(|s| s.id == id) {
                continue;
            }
            let fields = self.sync_fields(id)?;
            let hidden = fields.private && !with_private;
            let pending = !hidden && peer.as_deref() != Some(state_hash(&fields, false).as_str());
            let state = if pending {
                "pending"
            } else if one_way {
                "to_phone"
            } else {
                "both"
            };
            out.push(SyncState {
                id,
                state: state.into(),
            });
        }
        Ok(out)
    }

    /// What `sync_make` would carry to this partner now, as lines for the screen. Changes nothing.
    pub fn sync_pending(&self, partner: &str) -> Result<SyncPending> {
        let msg = self.sync_make(partner)?;
        let items = msg
            .entries
            .iter()
            .map(|e| PendingItem {
                text: e.fields.text.clone(),
                deleted: e.deleted,
            })
            .collect();
        let unlinked_from_phone: i64 = self.conn.query_row(
            "SELECT count(*) FROM phone_import p JOIN entry e ON e.id = p.entry_id
             WHERE e.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM sync_base b WHERE b.uid = e.uid)",
            [],
            |r| r.get(0),
        )?;
        Ok(SyncPending {
            items,
            unlinked_from_phone: unlinked_from_phone as usize,
        })
    }

    /// The device the last message came from: the one Send goes to. `None` before any message arrived.
    pub fn sync_peer(&self) -> Result<Option<SyncPeer>> {
        let Some(id) = self.meta_get("sync_last_partner")? else {
            return Ok(None);
        };
        let (name, last_sent, last_received) = self.sync_stamps(&id)?;
        Ok(Some(SyncPeer {
            id,
            name,
            last_sent,
            last_received,
        }))
    }

    /// A phone announced that it speaks the sync message (the "Y" row of an older-format batch): Send goes to it from
    /// now on. A device id that is empty or our own is ignored.
    pub fn sync_note_peer(&self, device: &str, name: &str) -> Result<()> {
        self.writable()?;
        if device.is_empty() || device == self.sync_device_id()? {
            return Ok(());
        }
        self.ensure_partner(device, name)?;
        self.meta_set("sync_last_partner", device)
    }

    /// Links every open ToPhone entry to the partner (private ones only when the setting allows). Returns how many
    /// entries are linked to it afterwards.
    pub fn sync_link_outbox(&self, partner: &str) -> Result<usize> {
        self.writable()?;
        let with_private = self.settings()?.phone_private;
        if let Some(tag) = self.to_phone_tag()? {
            for e in self.entries_with_tag(tag)? {
                if e.status.is_closed() || (e.private && !with_private) {
                    continue;
                }
                self.sync_link(partner, e.id)?;
            }
        }
        let n: i64 = self.conn.query_row(
            "SELECT count(*) FROM sync_base WHERE partner = ?1",
            [partner],
            |r| r.get(0),
        )?;
        Ok(n as usize)
    }

    /// Entries linked to any partner and not deleted: the phone mark and the "On phone" filter.
    pub fn sync_linked_ids(&self) -> Result<Vec<i64>> {
        let mut stmt = self.conn.prepare(
            "SELECT DISTINCT e.id FROM sync_base b JOIN entry e ON e.uid = b.uid WHERE e.deleted_at IS NULL ORDER BY e.id",
        )?;
        let rows = stmt.query_map([], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// "Remove from phone": ends every link of the entry and takes the ToPhone tag off, so the next Send does not
    /// link it again. The phone keeps its copy.
    fn sync_left_of(&self, partner: &str) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT uid FROM sync_left WHERE partner = ?1 ORDER BY uid")?;
        let rows = stmt.query_map([partner], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn sync_remove_from_phone(&self, entry_id: i64) -> Result<()> {
        self.writable()?;
        let uid = self.sync_entry_uid(entry_id)?;
        self.conn.execute(
            "INSERT OR IGNORE INTO sync_left (partner, uid) SELECT partner, uid FROM sync_base WHERE uid = ?1",
            [&uid],
        )?;
        self.conn
            .execute("DELETE FROM sync_base WHERE uid = ?1", [&uid])?;
        self.conn
            .execute("DELETE FROM sync_conflict WHERE uid = ?1", [&uid])?;
        let mut all = self.sync_decided_all()?;
        let before = all.len();
        all.retain(|k, _| !k.ends_with(&format!("|{uid}")));
        if all.len() != before {
            self.sync_decided_save(&all)?;
        }
        if let Some(tag) = self.to_phone_tag()? {
            self.detach_tag(entry_id, tag)?;
        }
        Ok(())
    }

    /// The Decide popup's answer for one open conflict. `take_theirs`: our entry takes the partner's value. Otherwise
    /// ours stays and the next transfer tells the partner to take it ("decided").
    pub fn sync_resolve(
        &self,
        partner: &str,
        uid: &str,
        field: &str,
        take_theirs: bool,
    ) -> Result<()> {
        self.writable()?;
        let remote: Option<String> = self
            .conn
            .query_row(
                "SELECT remote FROM sync_conflict WHERE partner = ?1 AND uid = ?2 AND field = ?3",
                params![partner, uid, field],
                |r| r.get(0),
            )
            .optional()?;
        let Some(remote) = remote else {
            return Ok(());
        };
        let tx = self.atomic()?;
        let id = self
            .sync_entry_id(uid)?
            .ok_or_else(|| DbError::BadImport("the entry is gone".into()))?;
        if take_theirs {
            if field == "deleted" {
                if remote == "deleted" {
                    self.delete_entry(id)?;
                } else if let Some(theirs) = Fields::from_canon(&remote) {
                    self.restore_entry(id)?;
                    self.sync_apply(id, &self.sync_fields(id)?, &theirs)?;
                }
            } else {
                let local = self.sync_fields(id)?;
                let mut to = local.clone();
                to.set_from_text(field, &remote);
                self.sync_apply(id, &local, &to)?;
            }
        } else {
            let mut all = self.sync_decided_all()?;
            let list = all.entry(format!("{partner}|{uid}")).or_default();
            if !list.iter().any(|f| f == field) {
                list.push(field.into());
            }
            self.sync_decided_save(&all)?;
            // Make sure the next message carries the entry even if the partner showed the same hash before.
            self.conn.execute(
                "UPDATE sync_base SET peer_hash = NULL WHERE partner = ?1 AND uid = ?2",
                params![partner, uid],
            )?;
        }
        self.conn.execute(
            "DELETE FROM sync_conflict WHERE partner = ?1 AND uid = ?2 AND field = ?3",
            params![partner, uid, field],
        )?;
        tx.commit()?;
        Ok(())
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

    /// An entry the laptop imported from the phone in an older transfer has no `uid` the phone knows. The phone names
    /// its own line id in the message: the entry takes the phone's `uid` and is linked, so a delete or an edit on
    /// either side now travels. An entry deleted here counts as a plain change against the phone's copy.
    fn sync_adopt_phone_import(
        &self,
        partner: &str,
        e: &EntryState,
        remote: &Fields,
    ) -> Result<Option<i64>> {
        let Some(phone_id) = e.phone_id.as_deref() else {
            return Ok(None);
        };
        let id: Option<i64> = self
            .conn
            .query_row(
                "SELECT entry_id FROM phone_import WHERE phone_id = ?1",
                [phone_id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(id) = id else { return Ok(None) };
        self.conn.execute(
            "UPDATE entry SET uid = ?2 WHERE id = ?1",
            params![id, e.uid],
        )?;
        if self.get_entry(id)?.deleted_at.is_some() {
            self.sync_set_base(partner, &e.uid, Some(remote))?;
        }
        Ok(Some(id))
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
        let mut known = self.sync_entry_id(&e.uid)?;
        if known.is_none() {
            known = self.sync_adopt_phone_import(partner, e, remote)?;
        }
        let base = self.sync_base_of(partner, &e.uid)?;
        let Some(id) = known else {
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
        if e.decided.iter().any(|d| d == "deleted") && local_deleted != e.deleted {
            if e.deleted {
                self.delete_entry(id)?;
                report.deleted += 1;
            } else {
                self.restore_entry(id)?;
                self.sync_apply(id, &self.sync_fields(id)?, remote)?;
                report.updated += 1;
            }
            return Ok(());
        }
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
        let merged = merge3_with(base.as_ref(), &local, remote, &e.decided);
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
        if from.repeat != to.repeat {
            let days = (self.now() + i64::from(self.local_offset())).div_euclid(86_400);
            let today = crate::smart::format_date(days);
            self.set_recurrence(id, rule_from_text(&to.repeat), &today)?;
        }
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
