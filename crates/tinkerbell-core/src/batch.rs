//! Atomic mass actions. The returned inverse operations can be sent back for Undo.

use rusqlite::params;
use serde::{Deserialize, Serialize};

use crate::db::{Db, DbError, Result};
use crate::entry::Status;

#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BatchOperation {
    Status { id: i64, status: Status },
    Delete { id: i64 },
    Restore { id: i64 },
    AttachTag { id: i64, tag_id: i64 },
    DetachTag { id: i64, tag_id: i64 },
    AttachPerson { id: i64, person_id: i64 },
    DetachPerson { id: i64, person_id: i64 },
}

impl BatchOperation {
    fn id(&self) -> i64 {
        match *self {
            Self::Status { id, .. }
            | Self::Delete { id }
            | Self::Restore { id }
            | Self::AttachTag { id, .. }
            | Self::DetachTag { id, .. }
            | Self::AttachPerson { id, .. }
            | Self::DetachPerson { id, .. } => id,
        }
    }
}

impl Db {
    /// Move entries onto a tag, removing only the currently viewed tags.
    /// The planning reads and the transaction run under the shell's database lock.
    pub fn move_tags_many(&self, ids: &[i64], target: i64, viewing: &[i64]) -> Result<Vec<BatchOperation>> {
        self.get_tag(target)?;
        let mut operations = Vec::new();
        for &id in ids {
            self.get_entry(id)?;
            let tags = self.tags_of_entry(id)?;
            if !tags.iter().any(|t| t.id == target) {
                operations.push(BatchOperation::AttachTag { id, tag_id: target });
            }
            for tag in tags {
                if tag.id != target && viewing.contains(&tag.id) {
                    operations.push(BatchOperation::DetachTag { id, tag_id: tag.id });
                }
            }
        }
        self.apply_many(&operations)
    }

    pub fn apply_many(&self, operations: &[BatchOperation]) -> Result<Vec<BatchOperation>> {
        self.writable()?;
        let now = self.now();
        let tx = self.conn.unchecked_transaction()?;
        let mut undo = Vec::new();
        for op in operations {
            let id = op.id();
            // Validate each id while inside the transaction; an error rolls every earlier change back.
            let entry = self.get_entry(id)?;
            let inverse = match *op {
                BatchOperation::Status { status, .. } => {
                    if status == Status::Dropped {
                        return Err(DbError::BadImport("Dropped is no longer a status".into()));
                    }
                    if entry.status == status {
                        None
                    } else {
                        tx.execute(
                            "UPDATE entry SET status = ?1, closed_at = ?2, celebrated_at = NULL, modified_at = ?3 WHERE id = ?4",
                            params![status.as_str(), status.is_closed().then_some(now), now, id],
                        )?;
                        tx.execute(
                            "INSERT INTO history (entry_id, at, field, old, new) VALUES (?1, ?2, 'status', ?3, ?4)",
                            params![id, now, entry.status.as_str(), status.as_str()],
                        )?;
                        Some(BatchOperation::Status {
                            id,
                            status: entry.status,
                        })
                    }
                }
                BatchOperation::Delete { .. } | BatchOperation::Restore { .. } => {
                    let delete = matches!(op, BatchOperation::Delete { .. });
                    if entry.deleted_at.is_some() == delete {
                        None
                    } else {
                        tx.execute(
                            "UPDATE entry SET deleted_at = ?1, modified_at = ?2 WHERE id = ?3",
                            params![delete.then_some(now), now, id],
                        )?;
                        tx.execute("INSERT INTO history (entry_id, at, field, old, new) VALUES (?1, ?2, 'deleted_at', ?3, ?4)",
                            params![id, now, entry.deleted_at.map(|v| v.to_string()), delete.then_some(now.to_string())])?;
                        Some(if delete {
                            BatchOperation::Restore { id }
                        } else {
                            BatchOperation::Delete { id }
                        })
                    }
                }
                BatchOperation::AttachTag { tag_id, .. }
                | BatchOperation::DetachTag { tag_id, .. } => {
                    let tag = self.get_tag(tag_id)?;
                    let attach = matches!(op, BatchOperation::AttachTag { .. });
                    let has: bool = tx.query_row(
                        "SELECT EXISTS(SELECT 1 FROM entry_tag WHERE entry_id = ?1 AND tag_id = ?2)",
                        params![id, tag_id], |r| r.get(0))?;
                    if has == attach {
                        None
                    } else {
                        if attach {
                            tx.execute(
                                "INSERT INTO entry_tag (entry_id, tag_id) VALUES (?1, ?2)",
                                params![id, tag_id],
                            )?;
                        } else {
                            tx.execute(
                                "DELETE FROM entry_tag WHERE entry_id = ?1 AND tag_id = ?2",
                                params![id, tag_id],
                            )?;
                        }
                        tx.execute(
                            "UPDATE tag SET use_count = MAX(use_count + ?1, 0) WHERE id = ?2",
                            params![if attach { 1 } else { -1 }, tag_id],
                        )?;
                        tx.execute("INSERT INTO history (entry_id, at, field, old, new) VALUES (?1, ?2, 'tag', ?3, ?4)",
                            params![id, now, (!attach).then_some(tag.name.as_str()), attach.then_some(tag.name.as_str())])?;
                        tx.execute(
                            "UPDATE entry SET modified_at = ?1 WHERE id = ?2",
                            params![now, id],
                        )?;
                        Some(if attach {
                            BatchOperation::DetachTag { id, tag_id }
                        } else {
                            BatchOperation::AttachTag { id, tag_id }
                        })
                    }
                }
                BatchOperation::AttachPerson { person_id, .. }
                | BatchOperation::DetachPerson { person_id, .. } => {
                    let person = self.get_person(person_id)?;
                    let attach = matches!(op, BatchOperation::AttachPerson { .. });
                    let has: bool = tx.query_row(
                        "SELECT EXISTS(SELECT 1 FROM entry_person WHERE entry_id = ?1 AND person_id = ?2)",
                        params![id, person_id], |r| r.get(0))?;
                    if has == attach {
                        None
                    } else {
                        if attach {
                            tx.execute(
                                "INSERT INTO entry_person (entry_id, person_id) VALUES (?1, ?2)",
                                params![id, person_id],
                            )?;
                        } else {
                            tx.execute(
                                "DELETE FROM entry_person WHERE entry_id = ?1 AND person_id = ?2",
                                params![id, person_id],
                            )?;
                        }
                        tx.execute(
                            "UPDATE person SET use_count = MAX(use_count + ?1, 0) WHERE id = ?2",
                            params![if attach { 1 } else { -1 }, person_id],
                        )?;
                        tx.execute("INSERT INTO history (entry_id, at, field, old, new) VALUES (?1, ?2, 'person', ?3, ?4)",
                            params![id, now, (!attach).then_some(person.name.as_str()), attach.then_some(person.name.as_str())])?;
                        tx.execute(
                            "UPDATE entry SET modified_at = ?1 WHERE id = ?2",
                            params![now, id],
                        )?;
                        Some(if attach {
                            BatchOperation::DetachPerson { id, person_id }
                        } else {
                            BatchOperation::AttachPerson { id, person_id }
                        })
                    }
                }
            };
            if let Some(inverse) = inverse {
                undo.push(inverse);
            }
        }
        tx.commit()?;
        undo.reverse();
        Ok(undo)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bad_member_rolls_back_every_change() {
        let db = Db::open_in_memory().unwrap();
        let id = db.create_entry("one", "test").unwrap();
        let result = db.apply_many(&[
            BatchOperation::Status {
                id,
                status: Status::Done,
            },
            BatchOperation::Delete { id: -1 },
        ]);
        assert!(result.is_err());
        assert_eq!(db.get_entry(id).unwrap().status, Status::Open);
    }

    #[test]
    fn inverse_restores_batch() {
        let db = Db::open_in_memory().unwrap();
        let id = db.create_entry("one", "test").unwrap();
        let tag_id = db.create_tag("work").unwrap();
        let undo = db
            .apply_many(&[
                BatchOperation::Status {
                    id,
                    status: Status::Done,
                },
                BatchOperation::AttachTag { id, tag_id },
            ])
            .unwrap();
        db.apply_many(&undo).unwrap();
        assert_eq!(db.get_entry(id).unwrap().status, Status::Open);
        assert!(db.tags_of_entry(id).unwrap().is_empty());
    }
}
