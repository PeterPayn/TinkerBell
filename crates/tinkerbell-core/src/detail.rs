//! Detail panel support: one entry with its tags, hand-off, and the deleted list.

use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::browse::PRIVATE_PLACEHOLDER;
use crate::db::{Db, DbError, Result};
use crate::entry::{Entry, Status, entry_cols, map_entry};
use crate::person::Person;
use crate::tag::Tag;

/// An entry as the detail panel shows it. Private text is withheld until reveal.
#[derive(Debug, Clone, Serialize)]
#[derive(ts_rs::TS)]
pub struct Detail {
    #[serde(flatten)]
    pub entry: Entry,
    pub tags: Vec<Tag>,
    pub persons: Vec<Person>,
    pub schedule: Option<crate::recurrence::Schedule>,
}

/// All entry-panel state except text and description.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct EntrySnapshot {
    pub status: Status,
    pub private: bool,
    pub inbox: bool,
    pub important: bool,
    pub follow_up_at: Option<i64>,
    pub snooze_until: Option<i64>,
    pub snooze_never: bool,
    pub handed_to: Option<String>,
    pub timing_at: i64,
    pub closed_at: Option<i64>,
    pub deleted_at: Option<i64>,
    pub tags: Vec<i64>,
    pub persons: Vec<i64>,
    pub schedule: Option<crate::recurrence::Schedule>,
}

/// The real text of a private entry, sent only on reveal.
#[derive(Debug, Clone, Serialize)]
#[derive(ts_rs::TS)]
pub struct Revealed {
    pub id: i64,
    pub text: String,
    pub description: String,
}

impl Db {
    /// Real text and description of one private entry. Lists and the detail
    /// panel never carry them; this is the only way they leave the core.
    pub fn reveal(&self, id: i64) -> Result<Revealed> {
        let e = self.get_entry(id)?;
        if !e.private {
            return Err(DbError::NotFound);
        }
        Ok(Revealed {
            id,
            text: e.text,
            description: e.description,
        })
    }

    pub fn detail(&self, id: i64) -> Result<Detail> {
        let mut entry = self.get_entry(id)?;
        if entry.private {
            entry.text = PRIVATE_PLACEHOLDER.to_string();
            entry.description = String::new();
        }
        let tags = self.tags_of_entry(id)?;
        let persons = self.persons_of_entry(id)?;
        let schedule = self.schedule_of_entry(id)?;
        Ok(Detail {
            entry,
            tags,
            persons,
            schedule,
        })
    }

    /// Capture the current database state for the optimistic Undo check.
    pub fn entry_snapshot(&self, id: i64) -> Result<EntrySnapshot> {
        let e = self.get_entry(id)?;
        let mut tags: Vec<i64> = self.tags_of_entry(id)?.iter().map(|t| t.id).collect();
        let mut persons: Vec<i64> = self.persons_of_entry(id)?.iter().map(|p| p.id).collect();
        tags.sort_unstable();
        persons.sort_unstable();
        Ok(EntrySnapshot {
            status: e.status,
            private: e.private,
            inbox: e.inbox,
            important: e.important,
            follow_up_at: e.follow_up_at,
            snooze_until: e.snooze_until,
            snooze_never: e.snooze_never,
            handed_to: e.handed_to,
            timing_at: e.timing_at,
            closed_at: e.closed_at,
            deleted_at: e.deleted_at,
            tags,
            persons,
            schedule: self.schedule_of_entry(id)?,
        })
    }

    /// Restore the complete panel snapshot atomically, including history and usage counts.
    pub fn restore_entry_snapshot(
        &self,
        id: i64,
        s: &EntrySnapshot,
        expected: &EntrySnapshot,
    ) -> Result<()> {
        self.writable()?;
        let tx = self.conn.unchecked_transaction()?;
        if &self.entry_snapshot(id)? != expected {
            return Err(DbError::File(
                "The entry has changed. Undo was not applied.".into(),
            ));
        }
        let cur = self.get_entry(id)?;
        if s.status == Status::Dropped {
            return Err(DbError::BadSchedule);
        }
        for &tag in &s.tags {
            self.get_tag(tag)?;
        }
        for &person in &s.persons {
            self.get_person(person)?;
        }
        macro_rules! field {
            ($name:ident, $old:expr, $new:expr, $value:expr) => {{
                let old: Option<String> = $old;
                let new: Option<String> = $new;
                if old != new {
                    tx.execute(
                        concat!(
                            "UPDATE entry SET ",
                            stringify!($name),
                            " = ?1 WHERE id = ?2"
                        ),
                        params![$value, id],
                    )?;
                    self.log(id, stringify!($name), old.as_deref(), new.as_deref())?;
                }
            }};
        }
        field!(
            status,
            Some(cur.status.as_str().into()),
            Some(s.status.as_str().into()),
            s.status.as_str()
        );
        if cur.status != s.status {
            tx.execute("UPDATE entry SET celebrated_at = NULL WHERE id = ?1", [id])?;
        }
        field!(
            private,
            Some(cur.private.to_string()),
            Some(s.private.to_string()),
            s.private
        );
        field!(
            inbox,
            Some(cur.inbox.to_string()),
            Some(s.inbox.to_string()),
            s.inbox
        );
        field!(
            important,
            Some(cur.important.to_string()),
            Some(s.important.to_string()),
            s.important
        );
        field!(
            snooze_never,
            Some(cur.snooze_never.to_string()),
            Some(s.snooze_never.to_string()),
            s.snooze_never
        );
        field!(
            handed_to,
            cur.handed_to.clone(),
            s.handed_to.clone(),
            &s.handed_to
        );
        field!(
            follow_up_at,
            cur.follow_up_at.map(|v| v.to_string()),
            s.follow_up_at.map(|v| v.to_string()),
            s.follow_up_at
        );
        field!(
            snooze_until,
            cur.snooze_until.map(|v| v.to_string()),
            s.snooze_until.map(|v| v.to_string()),
            s.snooze_until
        );
        field!(
            closed_at,
            cur.closed_at.map(|v| v.to_string()),
            s.closed_at.map(|v| v.to_string()),
            s.closed_at
        );
        field!(
            deleted_at,
            cur.deleted_at.map(|v| v.to_string()),
            s.deleted_at.map(|v| v.to_string()),
            s.deleted_at
        );
        tx.execute(
            "UPDATE entry SET timing_at = ?1 WHERE id = ?2",
            params![s.timing_at, id],
        )?;
        self.restore_schedule_snapshot(id, s.schedule.as_ref())?;
        // Keep soft-deleted tag/person links untouched: detail does not expose them.
        for tag in self.tags_of_entry(id)? {
            if !s.tags.contains(&tag.id) {
                tx.execute(
                    "DELETE FROM entry_tag WHERE entry_id = ?1 AND tag_id = ?2",
                    params![id, tag.id],
                )?;
                tx.execute(
                    "UPDATE tag SET use_count = MAX(use_count - 1, 0) WHERE id = ?1",
                    [tag.id],
                )?;
                self.log(id, "tag", Some(&tag.name), None)?;
            }
        }
        for &tag in &s.tags {
            if tx.execute(
                "INSERT OR IGNORE INTO entry_tag (entry_id, tag_id) VALUES (?1, ?2)",
                params![id, tag],
            )? > 0
            {
                tx.execute(
                    "UPDATE tag SET use_count = use_count + 1 WHERE id = ?1",
                    [tag],
                )?;
                self.log(id, "tag", None, Some(&self.get_tag(tag)?.name))?;
            }
        }
        for person in self.persons_of_entry(id)? {
            if !s.persons.contains(&person.id) {
                tx.execute(
                    "DELETE FROM entry_person WHERE entry_id = ?1 AND person_id = ?2",
                    params![id, person.id],
                )?;
                tx.execute(
                    "UPDATE person SET use_count = MAX(use_count - 1, 0) WHERE id = ?1",
                    [person.id],
                )?;
                self.log(id, "person", Some(&person.name), None)?;
            }
        }
        for &person in &s.persons {
            if tx.execute(
                "INSERT OR IGNORE INTO entry_person (entry_id, person_id) VALUES (?1, ?2)",
                params![id, person],
            )? > 0
            {
                tx.execute(
                    "UPDATE person SET use_count = use_count + 1 WHERE id = ?1",
                    [person],
                )?;
                self.log(id, "person", None, Some(&self.get_person(person)?.name))?;
            }
        }
        self.touch(id)?;
        tx.commit()?;
        Ok(())
    }

    /// Hands the entry to someone: sets "handed to", the optional follow-up
    /// date, and status Waiting, in one step.
    pub fn hand_off(&self, id: i64, to: &str, follow_up_at: Option<i64>) -> Result<Entry> {
        let to = to.trim();
        let patch = crate::entry::EntryPatch {
            handed_to: Some((!to.is_empty()).then(|| to.to_string())),
            follow_up_at: Some(follow_up_at),
            ..Default::default()
        };
        self.update_entry(id, &patch)?;
        self.set_status(
            id,
            if to.is_empty() {
                Status::Open
            } else {
                Status::Waiting
            },
        )
    }

    /// Takes a handed-off entry back: clears "handed to" and the follow-up date, status Open.
    pub fn take_back(&self, id: i64) -> Result<Entry> {
        self.hand_off(id, "", None)
    }

    /// Soft-deleted entries, most recently deleted first. Private text is withheld.
    pub fn deleted_entries(&self) -> Result<Vec<Entry>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {} FROM entry WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, id DESC",
            entry_cols()
        ))?;
        let rows = stmt.query_map(params![], map_entry)?;
        let mut out: Vec<Entry> = rows.collect::<rusqlite::Result<_>>()?;
        for e in out.iter_mut().filter(|e| e.private) {
            e.text = PRIVATE_PLACEHOLDER.to_string();
            e.description = String::new();
        }
        Ok(out)
    }
}
