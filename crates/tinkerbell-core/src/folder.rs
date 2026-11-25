//! Folders: named groups of tags, and separately of persons, for the sidebar.
//! A folder is not a tag and not a filter: entries are never attached to it.
//! A tag or person sits in at most one folder. Deleting a folder is soft and
//! sends its members back to the top level.

use std::collections::{HashMap, HashSet};

use rusqlite::{ErrorCode, Row, params};
use serde::{Deserialize, Serialize};

use crate::browse::List;
use crate::db::{Db, DbError, Result};

/// What a folder holds.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FolderKind {
    Tag,
    Person,
}

impl FolderKind {
    fn as_str(self) -> &'static str {
        match self {
            Self::Tag => "tag",
            Self::Person => "person",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[derive(ts_rs::TS)]
pub struct Folder {
    pub id: i64,
    pub kind: String,
    pub name: String,
    /// Closed folders hide their members in the sidebar; the state is kept.
    pub collapsed: bool,
    /// Hidden folders drop out of the sidebar unless the eye lists them again.
    pub hidden: bool,
}

/// A folder with the number of live entries in the selected status that carry
/// at least one of its members (each entry counted once).
#[derive(Debug, Clone, Serialize)]
#[derive(ts_rs::TS)]
pub struct FolderNode {
    #[serde(flatten)]
    pub folder: Folder,
    pub count: i64,
}

const COLS: &str = "id, kind, name, collapsed, hidden";

fn map_folder(r: &Row) -> rusqlite::Result<Folder> {
    Ok(Folder {
        id: r.get(0)?,
        kind: r.get(1)?,
        name: r.get(2)?,
        collapsed: r.get(3)?,
        hidden: r.get(4)?,
    })
}

fn dup(e: rusqlite::Error) -> DbError {
    match &e {
        rusqlite::Error::SqliteFailure(f, _) if f.code == ErrorCode::ConstraintViolation => {
            DbError::DuplicateFolder
        }
        _ => e.into(),
    }
}

impl Db {
    pub fn create_folder(&self, kind: FolderKind, name: &str) -> Result<i64> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        self.conn
            .execute(
                "INSERT INTO folder (kind, name) VALUES (?1, ?2)",
                params![kind.as_str(), name],
            )
            .map_err(dup)?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn get_folder(&self, id: i64) -> Result<Folder> {
        self.conn
            .query_row(
                &format!("SELECT {COLS} FROM folder WHERE id = ?1 AND deleted_at IS NULL"),
                [id],
                map_folder,
            )
            .map_err(|e| match e {
                rusqlite::Error::QueryReturnedNoRows => DbError::NotFound,
                other => other.into(),
            })
    }

    pub fn rename_folder(&self, id: i64, name: &str) -> Result<()> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        self.get_folder(id)?;
        self.conn
            .execute(
                "UPDATE folder SET name = ?1 WHERE id = ?2",
                params![name, id],
            )
            .map_err(dup)?;
        Ok(())
    }

    /// Opens or closes a folder. The state is stored, so it survives a restart.
    pub fn set_folder_collapsed(&self, id: i64, collapsed: bool) -> Result<()> {
        self.writable()?;
        self.get_folder(id)?;
        self.conn.execute(
            "UPDATE folder SET collapsed = ?1 WHERE id = ?2",
            params![collapsed, id],
        )?;
        Ok(())
    }

    /// Hides a folder from the sidebar, or shows it again. Its members keep their own state.
    pub fn set_folder_hidden(&self, id: i64, hidden: bool) -> Result<()> {
        self.writable()?;
        self.get_folder(id)?;
        self.conn.execute(
            "UPDATE folder SET hidden = ?1 WHERE id = ?2",
            params![hidden, id],
        )?;
        Ok(())
    }

    /// Soft delete. Members go back to the top level; tags and persons stay.
    pub fn delete_folder(&self, id: i64) -> Result<()> {
        self.writable()?;
        self.get_folder(id)?;
        let tx = self.conn.unchecked_transaction()?;
        self.conn.execute(
            "UPDATE folder SET deleted_at = ?1 WHERE id = ?2",
            params![self.now(), id],
        )?;
        self.conn
            .execute("UPDATE tag SET folder_id = NULL WHERE folder_id = ?1", [id])?;
        self.conn.execute(
            "UPDATE person SET folder_id = NULL WHERE folder_id = ?1",
            [id],
        )?;
        tx.commit()?;
        Ok(())
    }

    /// Brings a deleted folder back (empty; the UI refiles the members it remembers).
    pub fn restore_folder(&self, id: i64) -> Result<()> {
        self.writable()?;
        let n = self
            .conn
            .execute(
                "UPDATE folder SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL",
                [id],
            )
            .map_err(dup)?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }

    /// Puts a folder before another of the same kind, or after it when `after` is set.
    pub fn reorder_folder(&self, id: i64, target_id: i64, after: bool) -> Result<()> {
        self.writable()?;
        let folder = self.get_folder(id)?;
        let target = self.get_folder(target_id)?;
        if folder.kind != target.kind || id == target_id {
            return Err(DbError::NotFound);
        }
        let mut stmt = self.conn.prepare(
            "SELECT id FROM folder WHERE deleted_at IS NULL AND kind = ?1 AND id != ?2
             ORDER BY position, name COLLATE NOCASE",
        )?;
        let mut ids: Vec<i64> = stmt
            .query_map(params![folder.kind, id], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let at = ids
            .iter()
            .position(|x| *x == target_id)
            .ok_or(DbError::NotFound)?;
        ids.insert(at + usize::from(after), id);
        let mut slots: Vec<i64> = ids
            .iter()
            .map(|i| {
                self.conn
                    .query_row("SELECT position FROM folder WHERE id = ?1", [i], |r| {
                        r.get(0)
                    })
            })
            .collect::<rusqlite::Result<_>>()?;
        slots.sort_unstable();
        for (i, slot) in ids.iter().zip(slots) {
            self.conn.execute(
                "UPDATE folder SET position = ?1 WHERE id = ?2",
                params![slot, i],
            )?;
        }
        Ok(())
    }

    /// Files a tag in a folder (`None` = top level).
    pub fn set_tag_folder(&self, tag_id: i64, folder_id: Option<i64>) -> Result<()> {
        self.writable()?;
        self.get_tag(tag_id)?;
        self.check_folder(folder_id, FolderKind::Tag)?;
        self.conn.execute(
            "UPDATE tag SET folder_id = ?1 WHERE id = ?2",
            params![folder_id, tag_id],
        )?;
        Ok(())
    }

    /// Files a person in a folder (`None` = top level).
    pub fn set_person_folder(&self, person_id: i64, folder_id: Option<i64>) -> Result<()> {
        self.writable()?;
        self.get_person(person_id)?;
        self.check_folder(folder_id, FolderKind::Person)?;
        self.conn.execute(
            "UPDATE person SET folder_id = ?1 WHERE id = ?2",
            params![folder_id, person_id],
        )?;
        Ok(())
    }

    fn check_folder(&self, folder_id: Option<i64>, kind: FolderKind) -> Result<()> {
        if let Some(f) = folder_id
            && self.get_folder(f)?.kind != kind.as_str()
        {
            return Err(DbError::NotFound);
        }
        Ok(())
    }

    /// Ids of the live tags (or persons) inside a folder.
    pub fn folder_member_ids(&self, kind: FolderKind, folder_id: i64) -> Result<HashSet<i64>> {
        let sql = match kind {
            FolderKind::Tag => "SELECT id FROM tag WHERE folder_id = ?1 AND deleted_at IS NULL",
            FolderKind::Person => {
                "SELECT id FROM person WHERE folder_id = ?1 AND deleted_at IS NULL"
            }
        };
        let mut stmt = self.conn.prepare(sql)?;
        let ids = stmt
            .query_map([folder_id], |r| r.get(0))?
            .collect::<rusqlite::Result<HashSet<i64>>>()?;
        Ok(ids)
    }

    /// The live folders of one kind in the hand-made order, each with its entry
    /// count for the selected status.
    pub fn folder_nodes(&self, kind: FolderKind, list: List) -> Result<Vec<FolderNode>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM folder WHERE deleted_at IS NULL AND kind = ?1
             ORDER BY position, name COLLATE NOCASE"
        ))?;
        let folders: Vec<Folder> = stmt
            .query_map([kind.as_str()], map_folder)?
            .collect::<rusqlite::Result<_>>()?;
        let in_list = self.list_entry_ids(list)?;
        let sql = match kind {
            FolderKind::Tag => {
                "SELECT t.folder_id, l.entry_id FROM entry_tag l
                 JOIN tag t ON t.id = l.tag_id
                 WHERE t.folder_id IS NOT NULL AND t.deleted_at IS NULL"
            }
            FolderKind::Person => {
                "SELECT p.folder_id, l.entry_id FROM entry_person l
                 JOIN person p ON p.id = l.person_id
                 WHERE p.folder_id IS NOT NULL AND p.deleted_at IS NULL"
            }
        };
        let mut stmt = self.conn.prepare(sql)?;
        let links: Vec<(i64, i64)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut seen: HashMap<i64, HashSet<i64>> = HashMap::new();
        for (folder, entry) in links {
            if in_list.contains(&entry) {
                seen.entry(folder).or_default().insert(entry);
            }
        }
        Ok(folders
            .into_iter()
            .map(|folder| {
                let count = seen.get(&folder.id).map_or(0, |s| s.len() as i64);
                FolderNode { folder, count }
            })
            .collect())
    }
}
