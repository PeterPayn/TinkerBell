//! Tags: a flat list, attached to entries many-to-many. Folders (see `folder.rs`) group them.

use std::collections::HashMap;

use rusqlite::{ErrorCode, Row, params};
use serde::Serialize;

use crate::browse::List;
use crate::db::{Db, DbError, Result};
use crate::entry::{Entry, entry_cols, map_entry};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[derive(ts_rs::TS)]
pub struct Tag {
    pub id: i64,
    pub name: String,
    pub color: Option<String>,
    pub pinned: bool,
    pub use_count: i64,
    /// Out of the sidebar list and Spark's chips; typing it still works.
    pub hidden: bool,
    /// The folder the tag sits in (`None` = top level).
    pub folder_id: Option<i64>,
}

/// A tag as the sidebar needs it: how many live entries carry it.
#[derive(Debug, Clone, Serialize)]
#[derive(ts_rs::TS)]
pub struct TagNode {
    #[serde(flatten)]
    pub tag: Tag,
    pub count: i64,
}

const COLS: &str = "id, name, color, pinned, use_count, hidden, folder_id";

fn map_tag(r: &Row) -> rusqlite::Result<Tag> {
    Ok(Tag {
        id: r.get(0)?,
        name: r.get(1)?,
        color: r.get(2)?,
        pinned: r.get(3)?,
        use_count: r.get(4)?,
        hidden: r.get(5)?,
        folder_id: r.get(6)?,
    })
}

/// Refuses a system word as a tag name (#45).
fn not_reserved(name: &str) -> Result<()> {
    match crate::system::system_word(name) {
        Some(w) => Err(DbError::ReservedName {
            name: name.trim_start_matches('#').to_string(),
            chip: w.chip(),
        }),
        None => Ok(()),
    }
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
    pub fn create_tag(&self, name: &str) -> Result<i64> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        not_reserved(name)?;
        self.conn
            .execute("INSERT INTO tag (name) VALUES (?1)", [name])
            .map_err(dup)?;
        let id = self.conn.last_insert_rowid();
        self.assign_color(id, name)?;
        Ok(id)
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
        not_reserved(name)?;
        self.get_tag(id)?;
        self.conn
            .execute("UPDATE tag SET name = ?1 WHERE id = ?2", params![name, id])
            .map_err(dup)?;
        Ok(())
    }

    /// Soft delete: the name is free again. Entries keep their link, so a
    /// restore brings the tag back on them.
    pub fn delete_tag(&self, id: i64) -> Result<()> {
        self.writable()?;
        self.get_tag(id)?;
        self.conn.execute(
            "UPDATE tag SET deleted_at = ?1 WHERE id = ?2",
            params![self.now(), id],
        )?;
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

    /// Hides a tag from the sidebar list and Spark's chips, or shows it again.
    pub fn set_tag_hidden(&self, id: i64, hidden: bool) -> Result<()> {
        self.writable()?;
        self.get_tag(id)?;
        self.conn.execute(
            "UPDATE tag SET hidden = ?1 WHERE id = ?2",
            params![hidden, id],
        )?;
        Ok(())
    }

    /// Sets or clears (`None`) a tag's own color, written as `#rrggbb`.
    pub fn set_tag_color(&self, id: i64, color: Option<&str>) -> Result<()> {
        self.writable()?;
        self.get_tag(id)?;
        if let Some(c) = color {
            let ok = c.len() == 7
                && c.starts_with('#')
                && c[1..].chars().all(|ch| ch.is_ascii_hexdigit());
            if !ok {
                return Err(DbError::BadColor);
            }
        }
        self.conn.execute(
            "UPDATE tag SET color = ?1 WHERE id = ?2",
            params![color, id],
        )?;
        Ok(())
    }

    /// Brings a deleted tag back. Fails with `DuplicateTag` when the name was
    /// taken in the meantime. It returns to the folder it was in, if that is still there.
    pub fn restore_tag(&self, id: i64) -> Result<()> {
        self.writable()?;
        let n = self
            .conn
            .execute(
                "UPDATE tag SET deleted_at = NULL,
                     folder_id = CASE WHEN folder_id IN
                         (SELECT id FROM folder WHERE deleted_at IS NULL)
                         THEN folder_id ELSE NULL END
                 WHERE id = ?1 AND deleted_at IS NOT NULL",
                [id],
            )
            .map_err(dup)?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }

    /// Puts a tag before another one, or after it when `after` is set.
    pub fn reorder_tag(&self, id: i64, target_id: i64, after: bool) -> Result<()> {
        self.writable()?;
        self.get_tag(id)?;
        self.get_tag(target_id)?;
        if id == target_id {
            return Err(DbError::NotFound);
        }
        let mut ids: Vec<i64> = self
            .list_tags()?
            .into_iter()
            .map(|t| t.id)
            .filter(|x| *x != id)
            .collect();
        let at = ids
            .iter()
            .position(|x| *x == target_id)
            .ok_or(DbError::NotFound)?;
        ids.insert(at + usize::from(after), id);
        for (n, i) in ids.iter().enumerate() {
            self.conn.execute(
                "UPDATE tag SET position = ?1 WHERE id = ?2",
                params![n as i64 + 1, i],
            )?;
        }
        Ok(())
    }

    /// Every live tag with its entry count, in the hand-made order.
    pub fn tag_counts(&self) -> Result<Vec<TagNode>> {
        self.tag_counts_for(List::All)
    }

    /// Like `tag_counts`, but only the entries of `list` (the selected status) count.
    pub fn tag_counts_for(&self, list: List) -> Result<Vec<TagNode>> {
        let in_list = self.list_entry_ids(list)?;
        let tags = self.list_tags()?;
        let mut stmt = self
            .conn
            .prepare("SELECT tag_id, entry_id FROM entry_tag")?;
        let links: Vec<(i64, i64)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        let mut count: HashMap<i64, i64> = HashMap::new();
        for (tag_id, entry_id) in links {
            if in_list.contains(&entry_id) {
                *count.entry(tag_id).or_default() += 1;
            }
        }
        Ok(tags
            .into_iter()
            .map(|tag| {
                let count = count.get(&tag.id).copied().unwrap_or(0);
                TagNode { tag, count }
            })
            .collect())
    }

    /// All live tags, by name.
    pub fn list_tags(&self) -> Result<Vec<Tag>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM tag WHERE deleted_at IS NULL ORDER BY position, name COLLATE NOCASE"
        ))?;
        let rows = stmt.query_map([], map_tag)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The chips for the capture bar: pinned tags first, then the most recently
    /// used (newest entry carrying the tag), then the most used, then by name.
    /// At most `limit`.
    pub fn chip_tags(&self, limit: u32) -> Result<Vec<Tag>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM tag WHERE deleted_at IS NULL AND hidden = 0 \
             ORDER BY pinned DESC, \
             ifnull((SELECT max(e.created_at) FROM entry_tag et \
                     JOIN entry e ON e.id = et.entry_id \
                     WHERE et.tag_id = tag.id AND e.deleted_at IS NULL), 0) DESC, \
             use_count DESC, name COLLATE NOCASE LIMIT ?1"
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

    /// The tag with this name (any case), or a new one. Typing `#work`
    /// twice gives the same tag, whatever the case.
    pub fn find_or_create_tag(&self, name: &str) -> Result<Tag> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        not_reserved(name)?;
        let found: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM tag WHERE deleted_at IS NULL AND name = ?1 COLLATE NOCASE",
                [name],
                |r| r.get(0),
            )
            .ok();
        let id = match found {
            Some(id) => id,
            None => self.create_tag(name)?,
        };
        self.get_tag(id)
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

    /// Live entries that carry a tag, newest first.
    pub fn entries_with_tag(&self, tag_id: i64) -> Result<Vec<Entry>> {
        let cols = entry_cols()
            .split(", ")
            .map(|c| format!("e.{c}"))
            .collect::<Vec<_>>()
            .join(", ");
        let mut stmt = self.conn.prepare(&format!(
            "SELECT DISTINCT {cols} FROM entry e JOIN entry_tag et ON et.entry_id = e.id
             WHERE et.tag_id = {tag_id} AND e.deleted_at IS NULL
             ORDER BY e.created_at DESC, e.id DESC"
        ))?;
        let rows = stmt.query_map([], map_entry)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}

#[cfg(test)]
mod order_tests {
    use crate::db::Db;

    #[test]
    fn tags_reorder_before_and_after() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 1_000);
        let a = db.create_tag("a").unwrap();
        let b = db.create_tag("b").unwrap();
        let c = db.create_tag("c").unwrap();
        let names = |db: &Db| {
            db.list_tags()
                .unwrap()
                .into_iter()
                .map(|t| t.name)
                .filter(|n| n != "ToPhone") // seeded by migration 019
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&db), ["a", "b", "c"]);
        db.reorder_tag(c, a, false).unwrap();
        assert_eq!(names(&db), ["c", "a", "b"]);
        db.reorder_tag(c, b, true).unwrap();
        assert_eq!(names(&db), ["a", "b", "c"]);
        assert!(db.reorder_tag(a, a, false).is_err());
    }
}
