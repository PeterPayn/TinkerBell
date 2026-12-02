//! Entries: the throwaway lines, to-dos and handed-off items.
//!
//! Every change to an entry writes a `history` row. Deleting is soft.

use std::collections::HashSet;

use rusqlite::types::ToSql;
use rusqlite::{Row, params};
use serde::{Deserialize, Deserializer, Serialize};

use crate::db::{Db, DbError, Result};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
#[derive(ts_rs::TS)]
pub enum Status {
    Open,
    Waiting,
    Done,
    /// The old "will not do" (Drop was removed on 2026-11-24). It still arrives from
    /// old phone payloads and CSV files and means: done, then deleted (restorable).
    /// Nothing stores it any more; see `Db::set_status`.
    Dropped,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Open => "open",
            Status::Waiting => "waiting",
            Status::Done => "done",
            Status::Dropped => "dropped",
        }
    }

    fn parse(s: &str) -> Status {
        match s {
            "waiting" => Status::Waiting,
            "done" => Status::Done,
            "dropped" => Status::Dropped,
            _ => Status::Open,
        }
    }

    /// Done entries are closed (and the old Dropped).
    pub fn is_closed(self) -> bool {
        matches!(self, Status::Done | Status::Dropped)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct Entry {
    pub id: i64,
    pub text: String,
    pub description: String,
    pub status: Status,
    pub handed_to: Option<String>,
    pub follow_up_at: Option<i64>,
    pub private: bool,
    pub inbox: bool,
    pub important: bool,
    pub snooze_until: Option<i64>,
    pub snooze_never: bool,
    pub source: String,
    pub created_at: i64,
    pub modified_at: i64,
    pub closed_at: Option<i64>,
    pub deleted_at: Option<i64>,
    /// When the follow-up date or the snooze last changed. Only this settles a
    /// snooze that ran out; text, description or tag edits do not (owner decision 2026-11-23).
    pub timing_at: i64,
}

/// Reads "field present" as `Some(..)`, so `null` means clear (`Some(None)`)
/// and a missing field means leave alone (`None`).
fn present<'de, T, D>(d: D) -> std::result::Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: Deserializer<'de>,
{
    Option::<T>::deserialize(d).map(Some)
}

/// Fields to change. `None` leaves a field alone; `Some(None)` clears an
/// optional field. From JSON: a missing key leaves it, `null` clears it.
#[derive(Debug, Default, Clone, Deserialize)]
#[serde(default)]
#[derive(ts_rs::TS)]
pub struct EntryPatch {
    pub text: Option<String>,
    pub description: Option<String>,
    #[serde(deserialize_with = "present")]
    pub handed_to: Option<Option<String>>,
    #[serde(deserialize_with = "present")]
    pub follow_up_at: Option<Option<i64>>,
    pub private: Option<bool>,
    pub inbox: Option<bool>,
    pub important: Option<bool>,
    #[serde(deserialize_with = "present")]
    pub snooze_until: Option<Option<i64>>,
    pub snooze_never: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct HistoryRow {
    pub at: i64,
    pub field: String,
    pub old: Option<String>,
    pub new: Option<String>,
}

const COLS: &str = "id, text, description, status, handed_to, follow_up_at, private, inbox, \
    snooze_until, snooze_never, source, created_at, modified_at, closed_at, deleted_at, important, timing_at";

pub(crate) fn map_entry(r: &Row) -> rusqlite::Result<Entry> {
    Ok(Entry {
        id: r.get(0)?,
        text: r.get(1)?,
        description: r.get(2)?,
        status: Status::parse(&r.get::<_, String>(3)?),
        handed_to: r.get(4)?,
        follow_up_at: r.get(5)?,
        private: r.get(6)?,
        inbox: r.get(7)?,
        snooze_until: r.get(8)?,
        snooze_never: r.get(9)?,
        source: r.get(10)?,
        created_at: r.get(11)?,
        modified_at: r.get(12)?,
        closed_at: r.get(13)?,
        deleted_at: r.get(14)?,
        important: r.get(15)?,
        timing_at: r.get(16)?,
    })
}

pub(crate) fn entry_cols() -> &'static str {
    COLS
}

fn opt<T: ToString>(v: &Option<T>) -> Option<String> {
    v.as_ref().map(|x| x.to_string())
}

/// Turns user input into a safe prefix query: every word becomes `"word"*`.
fn fts_query(input: &str) -> Option<String> {
    let terms: Vec<String> = input
        .split_whitespace()
        .map(|w| w.replace('"', ""))
        .filter(|w| !w.is_empty())
        .map(|w| format!("\"{w}\"*"))
        .collect();
    if terms.is_empty() {
        None
    } else {
        Some(terms.join(" "))
    }
}

impl Db {
    pub(crate) fn log(
        &self,
        entry_id: i64,
        field: &str,
        old: Option<&str>,
        new: Option<&str>,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO history (entry_id, at, field, old, new) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![entry_id, self.now(), field, old, new],
        )?;
        Ok(())
    }

    /// Adds an entry to the inbox. Returns its id.
    pub fn create_entry(&self, text: &str, source: &str) -> Result<i64> {
        self.writable()?;
        let text = text.trim();
        if text.is_empty() {
            return Err(DbError::EmptyText);
        }
        let now = self.now();
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO entry (text, source, created_at, modified_at, timing_at) VALUES (?1, ?2, ?3, ?3, ?3)",
            params![text, source, now],
        )?;
        let id = tx.last_insert_rowid();
        self.log(id, "created", None, Some(text))?;
        tx.commit()?;
        Ok(id)
    }

    /// Adds an entry the way the capture bar does. With tags it is not an inbox
    /// entry (the inbox is for thoughts that are not sorted yet), unless the
    /// inbox toggle is on: then it stays in the inbox. Returns its id.
    pub fn create_entry_tagged(
        &self,
        text: &str,
        source: &str,
        tag_ids: &[i64],
        private: bool,
        inbox: bool,
        follow_up_at: Option<i64>,
    ) -> Result<i64> {
        // Fail on a bad tag before anything is written.
        for tag_id in tag_ids {
            self.get_tag(*tag_id)?;
        }
        let id = self.create_entry(text, source)?;
        for tag_id in tag_ids {
            self.attach_tag(id, *tag_id)?;
        }
        if !tag_ids.is_empty() || private || follow_up_at.is_some() {
            self.update_entry(
                id,
                &EntryPatch {
                    inbox: if tag_ids.is_empty() || inbox {
                        None
                    } else {
                        Some(false)
                    },
                    private: if private { Some(true) } else { None },
                    follow_up_at: follow_up_at.map(Some),
                    ..EntryPatch::default()
                },
            )?;
        }
        Ok(id)
    }

    /// The newest entries that are not deleted, newest first, with their current text.
    pub fn recent_entries(&self, limit: u32) -> Result<Vec<Entry>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM entry WHERE deleted_at IS NULL
             ORDER BY created_at DESC, id DESC LIMIT ?1"
        ))?;
        let rows = stmt.query_map([limit], map_entry)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    pub fn get_entry(&self, id: i64) -> Result<Entry> {
        self.conn
            .query_row(
                &format!("SELECT {COLS} FROM entry WHERE id = ?1"),
                [id],
                map_entry,
            )
            .map_err(|e| match e {
                rusqlite::Error::QueryReturnedNoRows => DbError::NotFound,
                other => other.into(),
            })
    }

    /// Changes the given fields. Only real changes touch `modified_at` and history.
    pub fn update_entry(&self, id: i64, patch: &EntryPatch) -> Result<Entry> {
        self.writable()?;
        let cur = self.get_entry(id)?;
        // A change to the follow-up or the snooze moves `timing_at`.
        let timing = patch.follow_up_at.is_some_and(|v| v != cur.follow_up_at)
            || patch.snooze_until.is_some_and(|v| v != cur.snooze_until)
            || patch.snooze_never.is_some_and(|v| v != cur.snooze_never);
        let tx = self.conn.unchecked_transaction()?;
        let mut changed = false;
        // Field names are literals below, never user input.
        let mut set = |field: &str,
                       old: Option<String>,
                       new: Option<String>,
                       value: &dyn ToSql|
         -> Result<()> {
            if old == new {
                return Ok(());
            }
            self.conn.execute(
                &format!("UPDATE entry SET {field} = ?1 WHERE id = ?2"),
                params![value, id],
            )?;
            self.log(id, field, old.as_deref(), new.as_deref())?;
            changed = true;
            Ok(())
        };
        if let Some(t) = &patch.text {
            let t = t.trim();
            if t.is_empty() {
                return Err(DbError::EmptyText);
            }
            set("text", Some(cur.text.clone()), Some(t.into()), &t)?;
        }
        if let Some(d) = &patch.description {
            set(
                "description",
                Some(cur.description.clone()),
                Some(d.clone()),
                d,
            )?;
        }
        if let Some(v) = &patch.handed_to {
            set("handed_to", opt(&cur.handed_to), opt(v), v)?;
        }
        if let Some(v) = &patch.follow_up_at {
            set("follow_up_at", opt(&cur.follow_up_at), opt(v), v)?;
        }
        if let Some(v) = patch.private {
            set("private", opt(&Some(cur.private)), opt(&Some(v)), &v)?;
        }
        // Planning an entry (a new follow-up or snooze) sorts it out of the Inbox, unless the patch says otherwise.
        let planned = patch.follow_up_at.is_some_and(|v| v.is_some() && v != cur.follow_up_at)
            || patch.snooze_until.is_some_and(|v| v.is_some() && v != cur.snooze_until)
            || (patch.snooze_never == Some(true) && !cur.snooze_never);
        if let Some(v) = patch.inbox.or(planned.then_some(false)) {
            set("inbox", opt(&Some(cur.inbox)), opt(&Some(v)), &v)?;
        }
        if let Some(v) = patch.important {
            set("important", opt(&Some(cur.important)), opt(&Some(v)), &v)?;
        }
        if let Some(v) = &patch.snooze_until {
            set("snooze_until", opt(&cur.snooze_until), opt(v), v)?;
        }
        if let Some(v) = patch.snooze_never {
            set(
                "snooze_never",
                opt(&Some(cur.snooze_never)),
                opt(&Some(v)),
                &v,
            )?;
        }
        if changed {
            self.touch(id)?;
        }
        if timing {
            self.conn.execute(
                "UPDATE entry SET timing_at = ?1 WHERE id = ?2",
                params![self.now(), id],
            )?;
        }
        tx.commit()?;
        self.get_entry(id)
    }

    pub(crate) fn touch(&self, id: i64) -> Result<()> {
        self.conn.execute(
            "UPDATE entry SET modified_at = ?1 WHERE id = ?2",
            params![self.now(), id],
        )?;
        Ok(())
    }

    /// Sets the status. Done stamps `closed_at`; reopening clears it.
    /// `Dropped` is never stored: the entry is set to done and then deleted.
    pub fn set_status(&self, id: i64, status: Status) -> Result<Entry> {
        self.writable()?;
        if status == Status::Dropped {
            self.set_status(id, Status::Done)?;
            self.delete_entry(id)?;
            return self.get_entry(id);
        }
        let cur = self.get_entry(id)?;
        if cur.status == status {
            return Ok(cur);
        }
        let closed = status.is_closed().then(|| self.now());
        let tx = self.conn.unchecked_transaction()?;
        self.conn.execute(
            "UPDATE entry SET status = ?1, closed_at = ?2, celebrated_at = NULL WHERE id = ?3",
            params![status.as_str(), closed, id],
        )?;
        self.log(
            id,
            "status",
            Some(cur.status.as_str()),
            Some(status.as_str()),
        )?;
        self.touch(id)?;
        tx.commit()?;
        self.get_entry(id)
    }

    /// Soft delete: the row stays, with `deleted_at` set.
    pub fn delete_entry(&self, id: i64) -> Result<()> {
        self.set_deleted(id, Some(self.now()))
    }

    pub fn restore_entry(&self, id: i64) -> Result<()> {
        self.set_deleted(id, None)
    }

    fn set_deleted(&self, id: i64, at: Option<i64>) -> Result<()> {
        self.writable()?;
        let cur = self.get_entry(id)?;
        if cur.deleted_at.is_some() == at.is_some() {
            return Ok(());
        }
        let tx = self.conn.unchecked_transaction()?;
        self.conn.execute(
            "UPDATE entry SET deleted_at = ?1 WHERE id = ?2",
            params![at, id],
        )?;
        self.log(
            id,
            "deleted_at",
            opt(&cur.deleted_at).as_deref(),
            opt(&at).as_deref(),
        )?;
        self.touch(id)?;
        tx.commit()?;
        Ok(())
    }

    /// Entries that are not deleted, newest first. `None` means any status.
    pub fn list_entries(&self, status: Option<Status>) -> Result<Vec<Entry>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM entry
             WHERE deleted_at IS NULL AND (?1 IS NULL OR status = ?1)
             ORDER BY created_at DESC, id DESC"
        ))?;
        let rows = stmt.query_map([status.map(Status::as_str)], map_entry)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Full-text search on text and description. Each word matches as a prefix.
    pub fn search(&self, query: &str) -> Result<Vec<Entry>> {
        let Some(q) = fts_query(query) else {
            return Ok(Vec::new());
        };
        let cols = COLS
            .split(", ")
            .map(|c| format!("e.{c}"))
            .collect::<Vec<_>>()
            .join(", ");
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {cols} FROM entry_fts f JOIN entry e ON e.id = f.rowid
             WHERE entry_fts MATCH ?1 AND e.deleted_at IS NULL
             ORDER BY f.rank"
        ))?;
        let rows = stmt.query_map([q], map_entry)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Search for the find bar. Every word must match. A plain word matches the text, the
    /// description or a tag name (each as a prefix); `#word` matches tag names only.
    pub fn search_tagged(&self, query: &str) -> Result<Vec<Entry>> {
        let mut sets: Vec<HashSet<i64>> = Vec::new();
        let mut order: Vec<i64> = Vec::new();
        for raw in query.split_whitespace() {
            let (tag_only, word) = match raw.strip_prefix('#') {
                Some(w) => (true, w.trim_start_matches('#')),
                None => (false, raw),
            };
            if word.replace('"', "").is_empty() {
                continue;
            }
            let mut ids = self.tag_prefix_entry_ids(word)?;
            if !tag_only {
                for e in self.search(word)? {
                    if ids.insert(e.id) {
                        order.push(e.id);
                    }
                }
            }
            sets.push(ids);
        }
        let Some((first, rest)) = sets.split_first() else {
            return self.list_entries(None);
        };
        let mut hits: Vec<i64> = first
            .iter()
            .copied()
            .filter(|id| rest.iter().all(|s| s.contains(id)))
            .collect();
        // Text matches keep their search order; tag-only matches follow, newest first.
        hits.sort_by_key(|id| order.iter().position(|o| o == id).unwrap_or(usize::MAX));
        let (mut ranked, mut tagged): (Vec<i64>, Vec<i64>) =
            hits.into_iter().partition(|id| order.contains(id));
        tagged.sort_by(|a, b| b.cmp(a));
        ranked.extend(tagged);
        ranked.into_iter().map(|id| self.get_entry(id)).collect()
    }

    /// Ids of live entries that carry a live tag whose name starts with `word`.
    fn tag_prefix_entry_ids(&self, word: &str) -> Result<HashSet<i64>> {
        let escaped = word
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let mut stmt = self.conn.prepare(
            "SELECT et.entry_id FROM entry_tag et
             JOIN tag t ON t.id = et.tag_id
             JOIN entry e ON e.id = et.entry_id
             WHERE t.deleted_at IS NULL AND e.deleted_at IS NULL AND t.name LIKE ?1 ESCAPE '\\'",
        )?;
        let rows = stmt.query_map([format!("{escaped}%")], |r| r.get::<_, i64>(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Change log of one entry, oldest first.
    pub fn history(&self, entry_id: i64) -> Result<Vec<HistoryRow>> {
        let mut stmt = self
            .conn
            .prepare("SELECT at, field, old, new FROM history WHERE entry_id = ?1 ORDER BY id")?;
        let rows = stmt.query_map([entry_id], |r| {
            Ok(HistoryRow {
                at: r.get(0)?,
                field: r.get(1)?,
                old: r.get(2)?,
                new: r.get(3)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}
