//! Tags: a tree (`parent_id`), attached to entries many-to-many.

use std::collections::{HashMap, HashSet};

use rusqlite::{ErrorCode, Row, params};
use serde::Serialize;

use crate::browse::List;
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
    /// Out of the sidebar list and Spark's chips; typing it still works.
    pub hidden: bool,
    /// The folder the tag sits in (`None` = top level).
    pub folder_id: Option<i64>,
}

/// A tag as the folder tree needs it: the effective color and how many live
/// entries sit in the tag or below it.
#[derive(Debug, Clone, Serialize)]
pub struct TagNode {
    #[serde(flatten)]
    pub tag: Tag,
    /// Own color, else the nearest parent's.
    pub color_effective: Option<String>,
    pub count: i64,
}

const COLS: &str = "id, name, parent_id, color, pinned, use_count, hidden, folder_id";

fn map_tag(r: &Row) -> rusqlite::Result<Tag> {
    Ok(Tag {
        id: r.get(0)?,
        name: r.get(1)?,
        parent_id: r.get(2)?,
        color: r.get(3)?,
        pinned: r.get(4)?,
        use_count: r.get(5)?,
        hidden: r.get(6)?,
        folder_id: r.get(7)?,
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
        let id = self.conn.last_insert_rowid();
        if parent_id.is_none() {
            self.assign_color(id, name)?;
        }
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
        if parent_id.is_none() {
            // A tag lifted to the top level keeps its own color or gets a default now.
            self.assign_color(id, &self.get_tag(id)?.name)?;
        }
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

    /// Brings a deleted tag back. If its old parent is gone too, it returns
    /// at the top level. Its children stay where the delete lifted them.
    pub fn restore_tag(&self, id: i64) -> Result<()> {
        self.writable()?;
        let n = self
            .conn
            .execute(
                "UPDATE tag SET deleted_at = NULL,
                     parent_id = CASE WHEN parent_id IN
                         (SELECT id FROM tag WHERE deleted_at IS NULL)
                         THEN parent_id ELSE NULL END
                 WHERE id = ?1 AND deleted_at IS NOT NULL",
                [id],
            )
            .map_err(dup)?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }

    /// Puts a tag next to a sibling (same parent): before it, or after it when
    /// `after` is set. Only the tags of that level change places.
    pub fn reorder_tag(&self, id: i64, target_id: i64, after: bool) -> Result<()> {
        self.writable()?;
        let tag = self.get_tag(id)?;
        let target = self.get_tag(target_id)?;
        if tag.parent_id != target.parent_id || id == target_id {
            return Err(DbError::NotFound);
        }
        let mut stmt = self.conn.prepare(
            "SELECT id FROM tag WHERE deleted_at IS NULL AND parent_id IS ?1 AND id != ?2
             ORDER BY position, name COLLATE NOCASE",
        )?;
        let mut ids: Vec<i64> = stmt
            .query_map(params![tag.parent_id, id], |r| r.get(0))?
            .collect::<rusqlite::Result<_>>()?;
        let at = ids
            .iter()
            .position(|x| *x == target_id)
            .ok_or(DbError::NotFound)?;
        ids.insert(at + usize::from(after), id);
        // Spread over the old positions of this level so other levels keep theirs.
        let mut slots: Vec<i64> = ids
            .iter()
            .map(|i| {
                self.conn
                    .query_row("SELECT position FROM tag WHERE id = ?1", [i], |r| r.get(0))
            })
            .collect::<rusqlite::Result<_>>()?;
        slots.sort_unstable();
        for (i, slot) in ids.iter().zip(slots) {
            self.conn.execute(
                "UPDATE tag SET position = ?1 WHERE id = ?2",
                params![slot, i],
            )?;
        }
        Ok(())
    }

    /// Every live tag with its effective color and entry count (the tag and
    /// everything below it), in the hand-made order. The UI builds the tree from `parent_id`.
    pub fn tag_tree(&self) -> Result<Vec<TagNode>> {
        self.tag_tree_for(List::All)
    }

    /// Like `tag_tree`, but the counts only cover the entries of `list` (the selected status).
    pub fn tag_tree_for(&self, list: List) -> Result<Vec<TagNode>> {
        let in_list = self.list_entry_ids(list)?;
        let tags = self.list_tags()?;
        let by_id: HashMap<i64, &Tag> = tags.iter().map(|t| (t.id, t)).collect();
        let mut stmt = self
            .conn
            .prepare("SELECT tag_id, entry_id FROM entry_tag")?;
        let links: Vec<(i64, i64)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<Vec<_>>>()?
            .into_iter()
            .filter(|(_, e)| in_list.contains(e))
            .collect();
        let mut below: HashMap<i64, HashSet<i64>> = HashMap::new();
        for (tag_id, entry_id) in links {
            let mut cur = Some(tag_id);
            for _ in 0..=tags.len() {
                let Some(t) = cur.and_then(|id| by_id.get(&id)) else {
                    break;
                };
                below.entry(t.id).or_default().insert(entry_id);
                cur = t.parent_id;
            }
        }
        Ok(tags
            .iter()
            .map(|t| {
                let mut color = None;
                let mut cur = Some(t);
                for _ in 0..=tags.len() {
                    let Some(c) = cur else { break };
                    if c.color.is_some() {
                        color = c.color.clone();
                        break;
                    }
                    cur = c.parent_id.and_then(|p| by_id.get(&p).copied());
                }
                TagNode {
                    tag: t.clone(),
                    color_effective: color,
                    count: below.get(&t.id).map_or(0, |s| s.len() as i64),
                }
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

#[cfg(test)]
mod order_tests {
    use crate::db::Db;

    #[test]
    fn tags_reorder_among_siblings_only() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 1_000);
        let a = db.create_tag("a", None).unwrap();
        let b = db.create_tag("b", None).unwrap();
        let c = db.create_tag("c", None).unwrap();
        let kid = db.create_tag("kid", Some(a)).unwrap();
        let names = |db: &Db| {
            db.list_tags()
                .unwrap()
                .into_iter()
                .filter(|t| t.parent_id.is_none())
                .map(|t| t.name)
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&db), ["a", "b", "c"]);
        db.reorder_tag(c, a, false).unwrap();
        assert_eq!(names(&db), ["c", "a", "b"]);
        db.reorder_tag(c, b, true).unwrap();
        assert_eq!(names(&db), ["a", "b", "c"]);
        // Different level: refused.
        assert!(db.reorder_tag(kid, b, false).is_err());
    }
}
