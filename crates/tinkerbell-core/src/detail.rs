//! Detail panel support: one entry with its tags, hand-off, and the deleted list.

use rusqlite::params;
use serde::Serialize;

use crate::browse::PRIVATE_PLACEHOLDER;
use crate::db::{Db, DbError, Result};
use crate::entry::{Entry, Status, entry_cols, map_entry};
use crate::person::Person;
use crate::tag::Tag;

/// An entry as the detail panel shows it. Private text is withheld until reveal.
#[derive(Debug, Clone, Serialize)]
pub struct Detail {
    #[serde(flatten)]
    pub entry: Entry,
    pub tags: Vec<Tag>,
    pub persons: Vec<Person>,
    pub schedule: Option<crate::recurrence::Schedule>,
}

/// The real text of a private entry, sent only on reveal.
#[derive(Debug, Clone, Serialize)]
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
