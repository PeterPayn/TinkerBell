//! Tags: a tree (`parent_id`), attached to entries many-to-many.

use rusqlite::{ErrorCode, Row, params};
use serde::Serialize;

use crate::db::{Db, DbError, Result};
use crate::entry::{Entry, entry_cols, map_entry};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Tag {
    pub id: i64,
    pub name: String,
    pub parent_id: Option<i64>,
    pub color: Option<String>,
    pub pinned: bool,
    pub use_count: i64,
}

const COLS: &str = "id, name, parent_id, color, pinned, use_count";

fn map_tag(r: &Row) -> rusqlite::Result<Tag> {
    Ok(Tag {
        id: r.get(0)?,
        name: r.get(1)?,
        parent_id: r.get(2)?,
        color: r.get(3)?,
        pinned: r.get(4)?,
        use_count: r.get(5)?,
    })
}

/// Maps the unique-index violation to a readable error.
fn dup(e: rusqlite::Error) -> DbError {
    match &e {
        rusqlite::Error::SqliteFailure(f, _) if f.code == ErrorCode::ConstraintViolation => {
            DbError::DuplicateTag
        }
        _ => e.into(),
    }
}

impl Db {
    pub fn create_tag(&self, name: &str, parent_id: Option<i64>) -> Result<i64> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        if let Some(p) = parent_id {
            self.get_tag(p)?;
        }
        self.conn
            .execute(
                "INSERT INTO tag (name, parent_id) VALUES (?1, ?2)",
                params![name, parent_id],
            )
            .map_err(dup)?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn get_tag(&self, id: i64) -> Result<Tag> {
        self.conn
            .query_row(
                &format!("SELECT {COLS} FROM tag WHERE id = ?1 AND deleted_at IS NULL"),
                [id],
                map_tag,
            )
            .map_err(|e| match e {
                rusqlite::Error::QueryReturnedNoRows => DbError::NotFound,
                other => other.into(),
            })
    }

    pub fn rename_tag(&self, id: i64, name: &str) -> Result<()> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        self.get_tag(id)?;
        self.conn
            .execute("UPDATE tag SET name = ?1 WHERE id = ?2", params![name, id])
            .map_err(dup)?;
        Ok(())
    }

    /// Moves a tag under a new parent (`None` = top level). A tag cannot move
    /// into itself or one of its own children.
    pub fn move_tag(&self, id: i64, parent_id: Option<i64>) -> Result<()> {
        self.writable()?;
        self.get_tag(id)?;
        if let Some(p) = parent_id {
            self.get_tag(p)?;
            if self.tag_subtree(id)?.contains(&p) {
                return Err(DbError::TagCycle);
            }
        }
        self.conn
            .execute(
                "UPDATE tag SET parent_id = ?1 WHERE id = ?2",
                params![parent_id, id],
            )
            .map_err(dup)?;
        Ok(())
    }

    /// Soft delete. Children move up to the deleted tag's parent, so nothing
    /// is lost. Entries keep their link but the tag no longer shows.
    pub fn delete_tag(&self, id: i64) -> Result<()> {
        self.writable()?;
        let tag = self.get_tag(id)?;
        let tx = self.conn.unchecked_transaction()?;
        // Free the name first, then lift the children into the old place.
        self.conn.execute(
            "UPDATE tag SET deleted_at = ?1 WHERE id = ?2",
            params![self.now(), id],
        )?;
        self.conn
            .execute(
                "UPDATE tag SET parent_id = ?1 WHERE parent_id = ?2 AND deleted_at IS NULL",
                params![tag.parent_id, id],
            )
            .map_err(dup)?;
        tx.commit()?;
        Ok(())
    }

    pub fn set_tag_pinned(&self, id: i64, pinned: bool) -> Result<()> {
        self.writable()?;
        self.get_tag(id)?;
        self.conn.execute(
            "UPDATE tag SET pinned = ?1 WHERE id = ?2",
            params![pinned, id],
        )?;
        Ok(())
    }

    /// All live tags, by name.
    pub fn list_tags(&self) -> Result<Vec<Tag>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM tag WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE"
        ))?;
        let rows = stmt.query_map([], map_tag)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The chips for the capture bar: pinned tags first, then the most used,
    /// then by name. At most `limit`.
    pub fn chip_tags(&self, limit: u32) -> Result<Vec<Tag>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM tag WHERE deleted_at IS NULL \
             ORDER BY pinned DESC, use_count DESC, name COLLATE NOCASE LIMIT ?1"
        ))?;
        let rows = stmt.query_map([limit], map_tag)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Type-ahead for `#`: names that start with the text come first, then names
    /// that contain it; each group by use. Case-insensitive. An empty text lists
    /// the most used tags. At most `limit`.
    pub fn find_tags(&self, text: &str, limit: u32) -> Result<Vec<Tag>> {
        let needle = text
            .trim()
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM tag WHERE deleted_at IS NULL \
             AND name LIKE '%' || ?1 || '%' ESCAPE '\\' \
             ORDER BY (name LIKE ?1 || '%' ESCAPE '\\') DESC, use_count DESC, \
             name COLLATE NOCASE LIMIT ?2"
        ))?;
        let rows = stmt.query_map(params![needle, limit], map_tag)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The top-level tag with this name (any case), or a new one. Typing `#work`
    /// twice gives the same tag, whatever the case.
    pub fn find_or_create_tag(&self, name: &str) -> Result<Tag> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        let found: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM tag WHERE deleted_at IS NULL AND parent_id IS NULL \
                 AND name = ?1 COLLATE NOCASE",
                [name],
                |r| r.get(0),
            )
            .ok();
        let id = match found {
            Some(id) => id,
            None => self.create_tag(name, None)?,
        };
        self.get_tag(id)
    }

    /// The tag and all tags below it (recursive over `parent_id`).
    pub fn tag_subtree(&self, id: i64) -> Result<Vec<i64>> {
        let mut stmt = self.conn.prepare(
            "WITH RECURSIVE sub (id) AS (
                 SELECT id FROM tag WHERE id = ?1
                 UNION
                 SELECT t.id FROM tag t JOIN sub ON t.parent_id = sub.id
                 WHERE t.deleted_at IS NULL
             ) SELECT id FROM sub",
        )?;
        let rows = stmt.query_map([id], |r| r.get(0))?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Puts a tag on an entry. Doing it twice changes nothing.
    pub fn attach_tag(&self, entry_id: i64, tag_id: i64) -> Result<()> {
        self.writable()?;
        self.get_entry(entry_id)?;
        let tag = self.get_tag(tag_id)?;
        let tx = self.conn.unchecked_transaction()?;
        let added = self.conn.execute(
            "INSERT OR IGNORE INTO entry_tag (entry_id, tag_id) VALUES (?1, ?2)",
            params![entry_id, tag_id],
        )?;
        if added > 0 {
            self.conn.execute(
                "UPDATE tag SET use_count = use_count + 1 WHERE id = ?1",
                [tag_id],
            )?;
            self.log(entry_id, "tag", None, Some(&tag.name))?;
            self.touch(entry_id)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn detach_tag(&self, entry_id: i64, tag_id: i64) -> Result<()> {
        self.writable()?;
        self.get_entry(entry_id)?;
        let tag = self.get_tag(tag_id)?;
        let tx = self.conn.unchecked_transaction()?;
        let removed = self.conn.execute(
            "DELETE FROM entry_tag WHERE entry_id = ?1 AND tag_id = ?2",
            params![entry_id, tag_id],
        )?;
        if removed > 0 {
            self.conn.execute(
                "UPDATE tag SET use_count = MAX(use_count - 1, 0) WHERE id = ?1",
                [tag_id],
            )?;
            self.log(entry_id, "tag", Some(&tag.name), None)?;
            self.touch(entry_id)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn tags_of_entry(&self, entry_id: i64) -> Result<Vec<Tag>> {
        let cols = COLS
            .split(", ")
            .map(|c| format!("t.{c}"))
            .collect::<Vec<_>>()
            .join(", ");
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {cols} FROM tag t JOIN entry_tag et ON et.tag_id = t.id
             WHERE et.entry_id = ?1 AND t.deleted_at IS NULL
             ORDER BY t.name COLLATE NOCASE"
        ))?;
        let rows = stmt.query_map([entry_id], map_tag)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Entries under a tag, optionally including all child tags (folder view).
    pub fn entries_with_tag(&self, tag_id: i64, with_children: bool) -> Result<Vec<Entry>> {
        let ids = if with_children {
            self.tag_subtree(tag_id)?
        } else {
            vec![tag_id]
        };
        let list = ids.iter().map(i64::to_string).collect::<Vec<_>>().join(",");
        let cols = entry_cols()
            .split(", ")
            .map(|c| format!("e.{c}"))
            .collect::<Vec<_>>()
            .join(", ");
        let mut stmt = self.conn.prepare(&format!(
            "SELECT DISTINCT {cols} FROM entry e JOIN entry_tag et ON et.entry_id = e.id
             WHERE et.tag_id IN ({list}) AND e.deleted_at IS NULL
             ORDER BY e.created_at DESC, e.id DESC"
        ))?;
        let rows = stmt.query_map([], map_entry)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}
