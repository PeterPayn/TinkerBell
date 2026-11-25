//! Saved views: a named filter (status, tags, people, folders) for the sidebar.
//! A view only remembers the choices; applying it is the UI setting those
//! filters. Members that no longer exist are dropped when the views are listed,
//! so a view never points at a deleted tag, person or folder.
//! Deleting a view is soft, so Undo can bring it back.

use std::collections::HashSet;

use rusqlite::{ErrorCode, params};
use serde::{Deserialize, Serialize};

use crate::browse::List;
use crate::db::{Db, DbError, Result};

/// What a view remembers: the status list and the four filter sets.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[derive(ts_rs::TS)]
pub struct ViewSpec {
    #[serde(default)]
    pub list: List,
    #[serde(default)]
    pub tag_ids: Vec<i64>,
    #[serde(default)]
    pub person_ids: Vec<i64>,
    #[serde(default)]
    pub tag_folder_ids: Vec<i64>,
    #[serde(default)]
    pub person_folder_ids: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[derive(ts_rs::TS)]
pub struct SavedView {
    pub id: i64,
    pub name: String,
    #[serde(flatten)]
    pub spec: ViewSpec,
}

fn dup(e: rusqlite::Error) -> DbError {
    match &e {
        rusqlite::Error::SqliteFailure(f, _) if f.code == ErrorCode::ConstraintViolation => {
            DbError::DuplicateView
        }
        _ => e.into(),
    }
}

fn clean(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() {
        Err(DbError::EmptyText)
    } else {
        Ok(name)
    }
}

fn encode(spec: &ViewSpec) -> String {
    // Plain data always serializes; the fallback keeps this total.
    serde_json::to_string(spec).unwrap_or_else(|_| "{}".to_string())
}

impl Db {
    /// Ids of live rows in `table` (tag, person or folder of one kind).
    fn live_ids(&self, sql: &str) -> Result<HashSet<i64>> {
        let mut stmt = self.conn.prepare(sql)?;
        let ids = stmt
            .query_map([], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(ids)
    }

    pub fn create_view(&self, name: &str, spec: &ViewSpec) -> Result<i64> {
        self.writable()?;
        let name = clean(name)?;
        self.conn
            .execute(
                "INSERT INTO saved_view (name, spec) VALUES (?1, ?2)",
                params![name, encode(spec)],
            )
            .map_err(dup)?;
        Ok(self.conn.last_insert_rowid())
    }

    /// One view, with members that are gone dropped.
    pub fn get_view(&self, id: i64) -> Result<SavedView> {
        self.list_views()?
            .into_iter()
            .find(|v| v.id == id)
            .ok_or(DbError::NotFound)
    }

    /// All live views in sidebar order. Deleted tags, people and folders drop out of each.
    pub fn list_views(&self) -> Result<Vec<SavedView>> {
        let tags = self.live_ids("SELECT id FROM tag WHERE deleted_at IS NULL")?;
        let people = self.live_ids("SELECT id FROM person WHERE deleted_at IS NULL")?;
        let tag_folders =
            self.live_ids("SELECT id FROM folder WHERE kind = 'tag' AND deleted_at IS NULL")?;
        let person_folders =
            self.live_ids("SELECT id FROM folder WHERE kind = 'person' AND deleted_at IS NULL")?;
        let mut stmt = self.conn.prepare(
            "SELECT id, name, spec FROM saved_view WHERE deleted_at IS NULL
             ORDER BY position, name COLLATE NOCASE",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let keep = |ids: Vec<i64>, live: &HashSet<i64>| -> Vec<i64> {
            ids.into_iter().filter(|i| live.contains(i)).collect()
        };
        Ok(rows
            .into_iter()
            .map(|(id, name, spec)| {
                let s: ViewSpec = serde_json::from_str(&spec).unwrap_or_default();
                SavedView {
                    id,
                    name,
                    spec: ViewSpec {
                        list: s.list,
                        tag_ids: keep(s.tag_ids, &tags),
                        person_ids: keep(s.person_ids, &people),
                        tag_folder_ids: keep(s.tag_folder_ids, &tag_folders),
                        person_folder_ids: keep(s.person_folder_ids, &person_folders),
                    },
                }
            })
            .collect())
    }

    pub fn rename_view(&self, id: i64, name: &str) -> Result<()> {
        self.writable()?;
        let name = clean(name)?;
        let n = self
            .conn
            .execute(
                "UPDATE saved_view SET name = ?1 WHERE id = ?2 AND deleted_at IS NULL",
                params![name, id],
            )
            .map_err(dup)?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }

    /// Overwrites what the view remembers with the filters that are on now.
    pub fn update_view(&self, id: i64, spec: &ViewSpec) -> Result<()> {
        self.writable()?;
        let n = self.conn.execute(
            "UPDATE saved_view SET spec = ?1 WHERE id = ?2 AND deleted_at IS NULL",
            params![encode(spec), id],
        )?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }

    /// Soft delete.
    pub fn delete_view(&self, id: i64) -> Result<()> {
        self.writable()?;
        let n = self.conn.execute(
            "UPDATE saved_view SET deleted_at = ?1 WHERE id = ?2 AND deleted_at IS NULL",
            params![self.now(), id],
        )?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }

    /// Undo for `delete_view`. Fails with a duplicate error when the name was taken meanwhile.
    pub fn restore_view(&self, id: i64) -> Result<()> {
        self.writable()?;
        let n = self
            .conn
            .execute(
                "UPDATE saved_view SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL",
                [id],
            )
            .map_err(dup)?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec(tags: &[i64]) -> ViewSpec {
        ViewSpec {
            list: List::Open,
            tag_ids: tags.to_vec(),
            ..ViewSpec::default()
        }
    }

    #[test]
    fn create_list_keeps_order_and_spec() {
        let db = Db::open_in_memory().unwrap();
        let a = db.create_view("Work", &spec(&[])).unwrap();
        let b = db.create_view("Waiting on Bob", &spec(&[])).unwrap();
        let views = db.list_views().unwrap();
        assert_eq!(views.iter().map(|v| v.id).collect::<Vec<_>>(), [a, b]);
        assert_eq!(views[0].spec.list, List::Open);
    }

    #[test]
    fn name_is_trimmed_required_and_unique() {
        let db = Db::open_in_memory().unwrap();
        assert!(matches!(
            db.create_view("  ", &spec(&[])),
            Err(DbError::EmptyText)
        ));
        db.create_view(" Work ", &spec(&[])).unwrap();
        assert_eq!(db.list_views().unwrap()[0].name, "Work");
        assert!(matches!(
            db.create_view("work", &spec(&[])),
            Err(DbError::DuplicateView)
        ));
    }

    #[test]
    fn gone_members_drop_out() {
        let db = Db::open_in_memory().unwrap();
        let keep = db.create_tag("keep").unwrap();
        let gone = db.create_tag("gone").unwrap();
        let id = db.create_view("Mixed", &spec(&[keep, gone, 999])).unwrap();
        db.delete_tag(gone).unwrap();
        assert_eq!(db.get_view(id).unwrap().spec.tag_ids, [keep]);
    }

    #[test]
    fn rename_update_delete_restore() {
        let db = Db::open_in_memory().unwrap();
        let t = db.create_tag("t").unwrap();
        let id = db.create_view("Old", &spec(&[])).unwrap();
        db.rename_view(id, "New").unwrap();
        db.update_view(id, &spec(&[t])).unwrap();
        let v = db.get_view(id).unwrap();
        assert_eq!((v.name.as_str(), v.spec.tag_ids.clone()), ("New", vec![t]));

        db.delete_view(id).unwrap();
        assert!(db.list_views().unwrap().is_empty());
        assert!(matches!(db.delete_view(id), Err(DbError::NotFound)));
        db.restore_view(id).unwrap();
        assert_eq!(db.list_views().unwrap().len(), 1);
    }

    #[test]
    fn restore_fails_when_name_was_reused() {
        let db = Db::open_in_memory().unwrap();
        let id = db.create_view("Work", &spec(&[])).unwrap();
        db.delete_view(id).unwrap();
        db.create_view("Work", &spec(&[])).unwrap();
        assert!(matches!(db.restore_view(id), Err(DbError::DuplicateView)));
    }

    #[test]
    fn broken_spec_reads_as_empty_all() {
        let db = Db::open_in_memory().unwrap();
        db.conn
            .execute(
                "INSERT INTO saved_view (name, spec) VALUES ('Bad', 'nope')",
                [],
            )
            .unwrap();
        let v = &db.list_views().unwrap()[0];
        assert_eq!(v.spec, ViewSpec::default());
    }
}
