//! Persons: a flat list (no tree, no inheritance), attached to entries
//! many-to-many. Typed as `+Name` in the capture line.

use rusqlite::{ErrorCode, Row, params};
use serde::Serialize;

use crate::browse::List;
use crate::db::{Db, DbError, Result};

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[derive(ts_rs::TS)]
pub struct Person {
    pub id: i64,
    pub name: String,
    pub use_count: i64,
    /// Own color (`#rrggbb`), picked at creation.
    pub color: Option<String>,
    /// Out of the sidebar list and Spark's chips; typing them still works.
    pub hidden: bool,
    /// The folder the person sits in (`None` = top level).
    pub folder_id: Option<i64>,
}

/// A person as the sidebar needs it: how many live entries carry the person.
#[derive(Debug, Clone, Serialize)]
#[derive(ts_rs::TS)]
pub struct PersonCount {
    #[serde(flatten)]
    pub person: Person,
    pub count: i64,
}

const COLS: &str = "id, name, use_count, color, hidden, folder_id";

fn map_person(r: &Row) -> rusqlite::Result<Person> {
    Ok(Person {
        id: r.get(0)?,
        name: r.get(1)?,
        use_count: r.get(2)?,
        color: r.get(3)?,
        hidden: r.get(4)?,
        folder_id: r.get(5)?,
    })
}

/// Maps the unique-index violation to a readable error.
fn dup(e: rusqlite::Error) -> DbError {
    match &e {
        rusqlite::Error::SqliteFailure(f, _) if f.code == ErrorCode::ConstraintViolation => {
            DbError::DuplicatePerson
        }
        _ => e.into(),
    }
}

impl Db {
    pub fn create_person(&self, name: &str) -> Result<i64> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        self.conn
            .execute("INSERT INTO person (name) VALUES (?1)", [name])
            .map_err(dup)?;
        let id = self.conn.last_insert_rowid();
        self.assign_person_color(id)?;
        Ok(id)
    }

    pub fn get_person(&self, id: i64) -> Result<Person> {
        self.conn
            .query_row(
                &format!("SELECT {COLS} FROM person WHERE id = ?1 AND deleted_at IS NULL"),
                [id],
                map_person,
            )
            .map_err(|e| match e {
                rusqlite::Error::QueryReturnedNoRows => DbError::NotFound,
                other => other.into(),
            })
    }

    /// Renames in place. Entries follow, because they link by id.
    pub fn rename_person(&self, id: i64, name: &str) -> Result<()> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        self.get_person(id)?;
        self.conn
            .execute(
                "UPDATE person SET name = ?1 WHERE id = ?2",
                params![name, id],
            )
            .map_err(dup)?;
        Ok(())
    }

    /// Soft delete: the name is free again, the links stay for a restore.
    pub fn delete_person(&self, id: i64) -> Result<()> {
        self.writable()?;
        self.get_person(id)?;
        self.conn.execute(
            "UPDATE person SET deleted_at = ?1 WHERE id = ?2",
            params![self.now(), id],
        )?;
        Ok(())
    }

    /// Brings a deleted person back. Fails with `DuplicatePerson` when the
    /// name was taken in the meantime.
    pub fn restore_person(&self, id: i64) -> Result<()> {
        self.writable()?;
        let n = self
            .conn
            .execute(
                "UPDATE person SET deleted_at = NULL WHERE id = ?1 AND deleted_at IS NOT NULL",
                [id],
            )
            .map_err(dup)?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }

    /// Puts a person before another one, or after it when `after` is set.
    pub fn reorder_person(&self, id: i64, target_id: i64, after: bool) -> Result<()> {
        self.writable()?;
        self.get_person(id)?;
        self.get_person(target_id)?;
        if id == target_id {
            return Err(DbError::NotFound);
        }
        let mut ids: Vec<i64> = self
            .list_persons()?
            .into_iter()
            .map(|p| p.id)
            .filter(|x| *x != id)
            .collect();
        let at = ids
            .iter()
            .position(|x| *x == target_id)
            .ok_or(DbError::NotFound)?;
        ids.insert(at + usize::from(after), id);
        for (n, i) in ids.iter().enumerate() {
            self.conn.execute(
                "UPDATE person SET position = ?1 WHERE id = ?2",
                params![n as i64 + 1, i],
            )?;
        }
        Ok(())
    }

    /// Hides a person from the sidebar list and Spark's chips, or shows them again.
    pub fn set_person_hidden(&self, id: i64, hidden: bool) -> Result<()> {
        self.writable()?;
        self.get_person(id)?;
        self.conn.execute(
            "UPDATE person SET hidden = ?1 WHERE id = ?2",
            params![hidden, id],
        )?;
        Ok(())
    }

    /// All live persons, in the hand-made order.
    pub fn list_persons(&self) -> Result<Vec<Person>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM person WHERE deleted_at IS NULL ORDER BY position, name COLLATE NOCASE"
        ))?;
        let rows = stmt.query_map([], map_person)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Every live person with the number of live entries that carry them, by name.
    pub fn person_counts(&self) -> Result<Vec<PersonCount>> {
        self.person_counts_for(List::All)
    }

    /// Like `person_counts`, but only the entries of `list` (the selected status) count.
    pub fn person_counts_for(&self, list: List) -> Result<Vec<PersonCount>> {
        let in_list = self.list_entry_ids(list)?;
        let mut stmt = self.conn.prepare(
            "SELECT p.id, p.name, p.use_count, p.color, p.hidden, p.folder_id FROM person p
             WHERE p.deleted_at IS NULL ORDER BY p.position, p.name COLLATE NOCASE",
        )?;
        let persons: Vec<Person> = stmt
            .query_map([], map_person)?
            .collect::<rusqlite::Result<_>>()?;
        let mut stmt = self
            .conn
            .prepare("SELECT person_id, entry_id FROM entry_person")?;
        let links: Vec<(i64, i64)> = stmt
            .query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<rusqlite::Result<_>>()?;
        Ok(persons
            .into_iter()
            .map(|person| {
                let count = links
                    .iter()
                    .filter(|(p, e)| *p == person.id && in_list.contains(e))
                    .count() as i64;
                PersonCount { person, count }
            })
            .collect())
    }

    /// The chips for the capture bar: the most recently used first (newest
    /// entry carrying the person), then the most used, then by name.
    pub fn chip_persons(&self, limit: u32) -> Result<Vec<Person>> {
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM person WHERE deleted_at IS NULL AND hidden = 0 \
             ORDER BY ifnull((SELECT max(e.created_at) FROM entry_person ep \
                     JOIN entry e ON e.id = ep.entry_id \
                     WHERE ep.person_id = person.id AND e.deleted_at IS NULL), 0) DESC, \
             use_count DESC, name COLLATE NOCASE LIMIT ?1"
        ))?;
        let rows = stmt.query_map([limit], map_person)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Type-ahead for `+`: names that start with the text come first, then
    /// names that contain it; each group by use. Case-insensitive. An empty
    /// text lists the most used persons. At most `limit`.
    pub fn find_persons(&self, text: &str, limit: u32) -> Result<Vec<Person>> {
        let needle = text
            .trim()
            .replace('\\', "\\\\")
            .replace('%', "\\%")
            .replace('_', "\\_");
        let mut stmt = self.conn.prepare(&format!(
            "SELECT {COLS} FROM person WHERE deleted_at IS NULL \
             AND name LIKE '%' || ?1 || '%' ESCAPE '\\' \
             ORDER BY (name LIKE ?1 || '%' ESCAPE '\\') DESC, use_count DESC, \
             name COLLATE NOCASE LIMIT ?2"
        ))?;
        let rows = stmt.query_map(params![needle, limit], map_person)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// The person with this name (any case), or a new one: smart create.
    pub fn find_or_create_person(&self, name: &str) -> Result<Person> {
        self.writable()?;
        let name = name.trim();
        if name.is_empty() {
            return Err(DbError::EmptyText);
        }
        let found: Option<i64> = self
            .conn
            .query_row(
                "SELECT id FROM person WHERE deleted_at IS NULL AND name = ?1 COLLATE NOCASE",
                [name],
                |r| r.get(0),
            )
            .ok();
        let id = match found {
            Some(id) => id,
            None => self.create_person(name)?,
        };
        self.get_person(id)
    }

    /// Puts a person on an entry. Doing it twice changes nothing.
    pub fn attach_person(&self, entry_id: i64, person_id: i64) -> Result<()> {
        self.writable()?;
        self.get_entry(entry_id)?;
        let person = self.get_person(person_id)?;
        let tx = self.conn.unchecked_transaction()?;
        let added = self.conn.execute(
            "INSERT OR IGNORE INTO entry_person (entry_id, person_id) VALUES (?1, ?2)",
            params![entry_id, person_id],
        )?;
        if added > 0 {
            self.conn.execute(
                "UPDATE person SET use_count = use_count + 1 WHERE id = ?1",
                [person_id],
            )?;
            self.log(entry_id, "person", None, Some(&person.name))?;
            self.touch(entry_id)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn detach_person(&self, entry_id: i64, person_id: i64) -> Result<()> {
        self.writable()?;
        self.get_entry(entry_id)?;
        let person = self.get_person(person_id)?;
        let tx = self.conn.unchecked_transaction()?;
        let removed = self.conn.execute(
            "DELETE FROM entry_person WHERE entry_id = ?1 AND person_id = ?2",
            params![entry_id, person_id],
        )?;
        if removed > 0 {
            self.conn.execute(
                "UPDATE person SET use_count = MAX(use_count - 1, 0) WHERE id = ?1",
                [person_id],
            )?;
            self.log(entry_id, "person", Some(&person.name), None)?;
            self.touch(entry_id)?;
        }
        tx.commit()?;
        Ok(())
    }

    pub fn persons_of_entry(&self, entry_id: i64) -> Result<Vec<Person>> {
        let mut stmt = self.conn.prepare(
            "SELECT p.id, p.name, p.use_count, p.color, p.hidden, p.folder_id FROM person p
             JOIN entry_person ep ON ep.person_id = p.id
             WHERE ep.entry_id = ?1 AND p.deleted_at IS NULL
             ORDER BY p.name COLLATE NOCASE",
        )?;
        let rows = stmt.query_map([entry_id], map_person)?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }
}

#[cfg(test)]
mod tests {
    use crate::db::{Db, DbError};

    fn db() -> Db {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 1_000);
        db
    }

    #[test]
    fn persons_reorder_and_new_ones_go_last() {
        let db = db();
        let (a, b, c) = (
            db.create_person("Anna").unwrap(),
            db.create_person("Ben").unwrap(),
            db.create_person("Cleo").unwrap(),
        );
        let names = |db: &Db| {
            db.list_persons()
                .unwrap()
                .into_iter()
                .map(|p| p.name)
                .collect::<Vec<_>>()
        };
        assert_eq!(names(&db), ["Anna", "Ben", "Cleo"]);
        db.reorder_person(c, a, false).unwrap();
        assert_eq!(names(&db), ["Cleo", "Anna", "Ben"]);
        db.reorder_person(c, b, true).unwrap();
        assert_eq!(names(&db), ["Anna", "Ben", "Cleo"]);
        db.reorder_person(a, b, true).unwrap();
        db.create_person("Aaron").unwrap();
        assert_eq!(names(&db), ["Ben", "Anna", "Cleo", "Aaron"]);
        assert!(db.reorder_person(a, a, true).is_err());
    }

    #[test]
    fn smart_create_reuses_the_name_in_any_case() {
        let db = db();
        let a = db.find_or_create_person("Christian").unwrap();
        let b = db.find_or_create_person("  christian ").unwrap();
        assert_eq!(a.id, b.id);
        assert_eq!(db.list_persons().unwrap().len(), 1);
        assert!(matches!(
            db.find_or_create_person("  "),
            Err(DbError::EmptyText)
        ));
    }

    #[test]
    fn duplicate_names_are_refused() {
        let db = db();
        db.create_person("Anna").unwrap();
        assert!(matches!(
            db.create_person("ANNA"),
            Err(DbError::DuplicatePerson)
        ));
        let b = db.create_person("Bob").unwrap();
        assert!(matches!(
            db.rename_person(b, "anna"),
            Err(DbError::DuplicatePerson)
        ));
    }

    #[test]
    fn find_puts_prefix_matches_first() {
        let db = db();
        for n in ["Marie", "Christian", "Chris Meier", "Anna-Christina"] {
            db.create_person(n).unwrap();
        }
        let names: Vec<String> = db
            .find_persons("chri", 10)
            .unwrap()
            .into_iter()
            .map(|p| p.name)
            .collect();
        assert_eq!(names[..2], ["Chris Meier", "Christian"]);
        assert_eq!(names.len(), 3);
        assert_eq!(db.find_persons("%", 10).unwrap().len(), 0);
    }

    #[test]
    fn attach_detach_counts_and_log() {
        let db = db();
        let e = db.create_entry("Call back", "t").unwrap();
        let p = db.create_person("Christian").unwrap();
        db.attach_person(e, p).unwrap();
        db.attach_person(e, p).unwrap();
        assert_eq!(db.persons_of_entry(e).unwrap().len(), 1);
        assert_eq!(db.get_person(p).unwrap().use_count, 1);
        assert_eq!(db.person_counts().unwrap()[0].count, 1);
        db.detach_person(e, p).unwrap();
        assert!(db.persons_of_entry(e).unwrap().is_empty());
        assert_eq!(db.get_person(p).unwrap().use_count, 0);
    }

    #[test]
    fn rename_keeps_the_links() {
        let db = db();
        let e = db.create_entry("Plan", "t").unwrap();
        let p = db.create_person("Chris").unwrap();
        db.attach_person(e, p).unwrap();
        db.rename_person(p, "Christian").unwrap();
        assert_eq!(db.persons_of_entry(e).unwrap()[0].name, "Christian");
    }

    #[test]
    fn delete_is_soft_and_restore_brings_links_back() {
        let db = db();
        let e = db.create_entry("Plan", "t").unwrap();
        let p = db.create_person("Chris").unwrap();
        db.attach_person(e, p).unwrap();
        db.delete_person(p).unwrap();
        assert!(db.persons_of_entry(e).unwrap().is_empty());
        assert!(matches!(db.get_person(p), Err(DbError::NotFound)));
        // The name is free while deleted; a restore then clashes.
        let q = db.create_person("Chris").unwrap();
        assert!(matches!(
            db.restore_person(p),
            Err(DbError::DuplicatePerson)
        ));
        db.delete_person(q).unwrap();
        db.restore_person(p).unwrap();
        assert_eq!(db.persons_of_entry(e).unwrap().len(), 1);
    }

    #[test]
    fn chips_rank_by_latest_use() {
        let mut db = db();
        let old = db.create_person("Old").unwrap();
        let new = db.create_person("New").unwrap();
        let never = db.create_person("Never").unwrap();
        let e1 = db.create_entry("a", "t").unwrap();
        db.attach_person(e1, old).unwrap();
        db.set_clock(|| 2_000);
        let e2 = db.create_entry("b", "t").unwrap();
        db.attach_person(e2, new).unwrap();
        let names: Vec<String> = db
            .chip_persons(10)
            .unwrap()
            .into_iter()
            .map(|p| p.name)
            .collect();
        assert_eq!(names, ["New", "Old", "Never"]);
        assert_ne!(never, old);
    }

    #[test]
    fn browse_filters_by_person_and_hides_names_on_private_rows() {
        use crate::browse::{List, Sort};
        let db = db();
        let chris = db.create_person("Chris").unwrap();
        let anna = db.create_person("Anna").unwrap();
        let plain = db.create_entry("Plan", "t").unwrap();
        let secret = db
            .create_entry_tagged("Raise", "t", &[], true, false, None)
            .unwrap();
        let other = db.create_entry("Other", "t").unwrap();
        db.attach_person(plain, chris).unwrap();
        db.attach_person(plain, anna).unwrap();
        db.attach_person(secret, chris).unwrap();
        db.attach_person(other, anna).unwrap();
        let rows = db
            .browse_with(List::All, "", Sort::Created, &[], &[chris])
            .unwrap();
        assert_eq!(rows.len(), 2);
        let secret_row = rows.iter().find(|r| r.entry.id == secret).unwrap();
        assert!(secret_row.persons.is_empty());
        let plain_row = rows.iter().find(|r| r.entry.id == plain).unwrap();
        assert_eq!(plain_row.persons, ["Anna", "Chris"]);
        // Several persons: the entry needs all of them.
        let both = db
            .browse_with(List::All, "", Sort::Created, &[], &[chris, anna])
            .unwrap();
        assert_eq!(both.len(), 1);
    }

    #[test]
    fn a_person_alone_keeps_the_entry_in_the_inbox() {
        let db = db();
        let p = db.create_person("Chris").unwrap();
        let e = db.create_entry("Call", "t").unwrap();
        db.attach_person(e, p).unwrap();
        assert!(db.get_entry(e).unwrap().inbox);
    }

    #[test]
    fn create_entry_command_attaches_persons_or_fails_clean() {
        use serde_json::json;
        let db = db();
        let p = db.create_person("Chris").unwrap();
        let v = crate::api::dispatch(
            &db,
            "create_entry",
            json!({"text": "Call", "person_ids": [p]}),
        )
        .unwrap();
        let id = v["id"].as_i64().unwrap();
        assert_eq!(db.persons_of_entry(id).unwrap().len(), 1);
        let before = db.list_entries(None).unwrap().len();
        assert!(
            crate::api::dispatch(
                &db,
                "create_entry",
                json!({"text": "x", "person_ids": [999]})
            )
            .is_err()
        );
        assert_eq!(db.list_entries(None).unwrap().len(), before);
    }

    #[test]
    fn csv_export_and_import_carry_persons() {
        let a = db();
        let p = a.create_person("Chris").unwrap();
        let e = a.create_entry("Call", "t").unwrap();
        a.attach_person(e, p).unwrap();
        let csv = a.export_csv().unwrap();
        let b = db();
        b.import_csv("export.csv", &csv).unwrap();
        let id = b.list_entries(None).unwrap()[0].id;
        assert_eq!(b.persons_of_entry(id).unwrap()[0].name, "Chris");
    }
}
