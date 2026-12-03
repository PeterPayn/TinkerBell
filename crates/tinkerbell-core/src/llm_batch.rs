//! LLM batch (LB1): many entries from one pasted LLM answer.
//!
//! The UI reads the paste (`phone/batch.js`) and its Spark words, then hands the entries over here,
//! ready to store. Each entry carries a key (its text and details, see `batchKey`): a key stored before
//! is skipped, so pasting the same answer twice adds nothing. All entries are made or none:
//! when one fails, the ones made so far are deleted again. Undo deletes a batch (to the trash)
//! and forgets its keys, so the same answer can be pasted again.

use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::db::{Db, DbError, Result};
use crate::entry::EntryPatch;
use crate::recurrence::Rule;

/// `source` of batch entries and of their `import_item` rows.
pub const SOURCE: &str = "batch";

/// One entry of a pasted batch, read by the UI.
#[derive(Debug, Clone, Default, Deserialize, ts_rs::TS)]
pub struct BatchEntry {
    pub key: String,
    pub text: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub tag_ids: Vec<i64>,
    #[serde(default)]
    pub person_ids: Vec<i64>,
    #[serde(default)]
    pub private: bool,
    #[serde(default)]
    pub inbox: bool,
    #[serde(default)]
    pub important: bool,
    #[serde(default)]
    pub follow_up_at: Option<i64>,
    #[serde(default)]
    pub repeat: Option<Rule>,
}

/// What one batch did: the new entry ids (for Undo) and how many were there already.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct BatchReport {
    pub ids: Vec<i64>,
    pub skipped: u32,
}

/// The newest batch still on record (LB4): when it was made and its entries that are not deleted yet.
/// All entries of one batch share one `imported_at`, so that is what ties them together.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct LastBatch {
    pub at: i64,
    pub ids: Vec<i64>,
}

impl Db {
    /// The keys of this list that a batch stored before.
    pub fn batch_seen(&self, keys: &[String]) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT 1 FROM import_item WHERE source = ?1 AND source_key = ?2")?;
        let mut seen = Vec::new();
        for key in keys {
            if stmt.exists(params![SOURCE, key])? && !seen.contains(key) {
                seen.push(key.clone());
            }
        }
        Ok(seen)
    }

    /// The newest batch with entries left, for "Undo last batch" after the toast is gone. After an undo (or when all
    /// of a batch was deleted by hand) this is the batch before it; the screen shows its time and count and asks first.
    pub fn last_batch(&self) -> Result<LastBatch> {
        // The newest batch that still has an entry that is not deleted.
        let at: Option<i64> = self.conn.query_row(
            "SELECT MAX(i.imported_at) FROM import_item i JOIN entry e ON e.id = i.entry_id
             WHERE i.source = ?1 AND e.deleted_at IS NULL",
            params![SOURCE],
            |r| r.get(0),
        )?;
        let Some(at) = at else {
            return Ok(LastBatch::default());
        };
        let mut stmt = self.conn.prepare(
            "SELECT i.entry_id FROM import_item i JOIN entry e ON e.id = i.entry_id
             WHERE i.source = ?1 AND i.imported_at = ?2 AND e.deleted_at IS NULL ORDER BY i.entry_id",
        )?;
        let ids = stmt
            .query_map(params![SOURCE, at], |r| r.get(0))?
            .collect::<std::result::Result<Vec<i64>, _>>()?;
        Ok(LastBatch { at, ids })
    }

    /// Stores a batch. `today` is the local day a repeat rule starts from.
    pub fn create_batch(&self, entries: &[BatchEntry], today: &str) -> Result<BatchReport> {
        self.writable()?;
        // Check everything that can fail before the first write.
        for e in entries {
            if e.text.trim().is_empty() {
                return Err(DbError::EmptyText);
            }
            for id in &e.tag_ids {
                self.get_tag(*id)?;
            }
            for id in &e.person_ids {
                self.get_person(*id)?;
            }
            if e.repeat.is_some() && crate::smart::parse_date(today).is_none() {
                return Err(DbError::BadSchedule);
            }
        }
        let at = self.now();
        let mut report = BatchReport::default();
        let mut keys: Vec<&str> = Vec::new();
        for e in entries {
            if keys.contains(&e.key.as_str())
                || !self.batch_seen(std::slice::from_ref(&e.key))?.is_empty()
            {
                report.skipped += 1;
                continue;
            }
            keys.push(&e.key);
            match self.create_batch_entry(e, today, at) {
                Ok(id) => report.ids.push(id),
                Err(err) => {
                    // All or nothing: take back what this batch made so far.
                    let _ = self.undo_batch(&report.ids);
                    return Err(err);
                }
            }
        }
        Ok(report)
    }

    fn create_batch_entry(&self, e: &BatchEntry, today: &str, at: i64) -> Result<i64> {
        let id = self.create_entry_tagged(
            &e.text,
            SOURCE,
            &e.tag_ids,
            e.private,
            e.inbox,
            e.follow_up_at,
        )?;
        let made = (|| {
            for person_id in &e.person_ids {
                self.attach_person(id, *person_id)?;
            }
            let description = e.description.trim();
            if e.important || !description.is_empty() {
                self.update_entry(
                    id,
                    &EntryPatch {
                        important: e.important.then_some(true),
                        description: (!description.is_empty()).then(|| description.to_string()),
                        ..EntryPatch::default()
                    },
                )?;
            }
            if let Some(rule) = e.repeat {
                self.set_recurrence(id, Some(rule), today)?;
                // Setting the first date sorts an entry out of the Inbox; a batch entry keeps what was asked.
                if e.inbox {
                    self.update_entry(
                        id,
                        &EntryPatch {
                            inbox: Some(true),
                            ..EntryPatch::default()
                        },
                    )?;
                }
            }
            self.conn.execute(
                "INSERT INTO import_item (source, source_key, raw, imported_at, entry_id)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![SOURCE, e.key, e.text, at, id],
            )?;
            Ok(())
        })();
        if let Err(err) = made {
            let _ = self.undo_batch(&[id]);
            return Err(err);
        }
        Ok(id)
    }

    /// Undo of a batch: its entries go to the trash and their keys are forgotten.
    /// Only batch entries are touched. Returns how many were deleted.
    pub fn undo_batch(&self, ids: &[i64]) -> Result<u32> {
        self.writable()?;
        let mut n = 0;
        for id in ids {
            let entry = match self.get_entry(*id) {
                Ok(e) => e,
                Err(DbError::NotFound) => continue,
                Err(e) => return Err(e),
            };
            if entry.source != SOURCE {
                continue;
            }
            self.conn.execute(
                "DELETE FROM import_item WHERE source = ?1 AND entry_id = ?2",
                params![SOURCE, id],
            )?;
            if entry.deleted_at.is_none() {
                self.delete_entry(*id)?;
                n += 1;
            }
        }
        Ok(n)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::recurrence::Kind;

    fn db() -> Db {
        Db::open_in_memory().unwrap()
    }

    fn entry(key: &str, text: &str) -> BatchEntry {
        BatchEntry {
            key: key.into(),
            text: text.into(),
            ..BatchEntry::default()
        }
    }

    #[test]
    fn makes_entries_with_everything() {
        let db = db();
        let tag = db.create_tag("rfi").unwrap();
        let frank = db.create_person("Frank").unwrap();
        let e = BatchEntry {
            description: "detail".into(),
            tag_ids: vec![tag],
            person_ids: vec![frank],
            inbox: true,
            important: true,
            private: true,
            follow_up_at: Some(1_800_000_000),
            repeat: Some(Rule {
                kind: Kind::Weekly,
                weekday: Some(1),
                month_day: None,
            }),
            ..entry("a", "Call Frank")
        };
        let r = db.create_batch(&[e], "2026-11-27").unwrap();
        assert_eq!(r.ids.len(), 1);
        let got = db.get_entry(r.ids[0]).unwrap();
        assert_eq!(got.source, SOURCE);
        assert_eq!(got.description, "detail");
        assert!(got.inbox && got.important && got.private);
        assert_eq!(got.follow_up_at, Some(1_800_000_000));
        assert!(db.schedule_of_entry(r.ids[0]).unwrap().is_some());
    }

    #[test]
    fn same_key_twice_is_skipped() {
        let db = db();
        let r = db
            .create_batch(
                &[
                    entry("a", "one"),
                    entry("a", "one again"),
                    entry("b", "two"),
                ],
                "2026-11-27",
            )
            .unwrap();
        assert_eq!((r.ids.len(), r.skipped), (2, 1));
        let again = db
            .create_batch(&[entry("a", "one"), entry("c", "three")], "2026-11-27")
            .unwrap();
        assert_eq!((again.ids.len(), again.skipped), (1, 1));
        assert_eq!(
            db.batch_seen(&["a".into(), "z".into()]).unwrap(),
            vec!["a".to_string()]
        );
    }

    #[test]
    fn a_bad_entry_writes_nothing() {
        let db = db();
        let bad = BatchEntry {
            tag_ids: vec![999],
            ..entry("b", "two")
        };
        assert!(
            db.create_batch(&[entry("a", "one"), bad], "2026-11-27")
                .is_err()
        );
        assert!(db.recent_entries(10).unwrap().is_empty());
        assert!(db.batch_seen(&["a".into()]).unwrap().is_empty());
    }

    #[test]
    fn undo_trashes_and_forgets_keys_only_for_batch_entries() {
        let db = db();
        let own = db.create_entry("typed", "spark").unwrap();
        let r = db
            .create_batch(&[entry("a", "one"), entry("b", "two")], "2026-11-27")
            .unwrap();
        let mut ids = r.ids.clone();
        ids.push(own);
        assert_eq!(db.undo_batch(&ids).unwrap(), 2);
        assert!(db.get_entry(own).unwrap().deleted_at.is_none());
        assert!(db.get_entry(r.ids[0]).unwrap().deleted_at.is_some());
        let again = db.create_batch(&[entry("a", "one")], "2026-11-27").unwrap();
        assert_eq!(again.ids.len(), 1);
    }
    #[test]
    fn last_batch_is_the_newest_and_leaves_deleted_entries_out() {
        let mut db = db();
        db.set_clock(|| 1_000);
        assert_eq!(db.last_batch().unwrap(), LastBatch::default());
        let first = db.create_batch(&[entry("a", "one")], "2026-11-27").unwrap();
        db.set_clock(|| 2_000);
        let second = db
            .create_batch(&[entry("b", "two"), entry("c", "three")], "2026-11-27")
            .unwrap();
        let last = db.last_batch().unwrap();
        assert_eq!((last.at, last.ids.clone()), (2_000, second.ids.clone()));
        db.delete_entry(second.ids[0]).unwrap();
        assert_eq!(db.last_batch().unwrap().ids, vec![second.ids[1]]);
        db.delete_entry(second.ids[1]).unwrap();
        // Nothing left of the newest batch: the one before it is offered.
        let back = db.last_batch().unwrap();
        assert_eq!((back.at, back.ids.clone()), (1_000, first.ids.clone()));
        assert_eq!(db.undo_batch(&back.ids).unwrap(), 1);
        assert_eq!(db.last_batch().unwrap(), LastBatch::default());
    }
}
