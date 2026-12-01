//! End of day: the done entries that were not celebrated yet. One call lists
//! them and marks them, so every finished thing is celebrated exactly once.

use rusqlite::params;
use serde::Serialize;

use crate::db::{Db, Result};

/// Shown instead of the text of a private entry.
pub const PRIVATE_ITEM: &str = "Private item";

#[derive(Debug, Clone, Serialize, PartialEq, Eq, ts_rs::TS)]
pub struct Celebrated {
    pub id: i64,
    pub text: String,
    pub private: bool,
    pub closed_at: i64,
}

#[derive(Debug, Clone, Serialize)]
pub struct EndOfDay {
    /// Newest first. The UI groups them by local day.
    pub items: Vec<Celebrated>,
}

impl Db {
    /// How many done entries wait for End of day. The number beside its button.
    pub fn end_of_day_count(&self) -> Result<usize> {
        let n: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM entry
             WHERE status = 'done' AND deleted_at IS NULL AND celebrated_at IS NULL",
            [],
            |r| r.get(0),
        )?;
        Ok(n as usize)
    }

    /// Done, not deleted, not celebrated yet: returned newest first and marked
    /// celebrated now. Deleted entries (an old "dropped" too) are not celebrated. Private text never
    /// leaves the core.
    pub fn end_of_day(&self) -> Result<EndOfDay> {
        self.writable()?;
        let tx = self.conn.unchecked_transaction()?;
        let items = {
            let mut st = self.conn.prepare(
                "SELECT id, text, private, ifnull(closed_at, modified_at) FROM entry
                 WHERE status = 'done' AND deleted_at IS NULL AND celebrated_at IS NULL
                 ORDER BY ifnull(closed_at, modified_at) DESC, id DESC",
            )?;
            st.query_map([], |r| {
                let private: bool = r.get(2)?;
                Ok(Celebrated {
                    id: r.get(0)?,
                    text: if private {
                        PRIVATE_ITEM.to_string()
                    } else {
                        r.get(1)?
                    },
                    private,
                    closed_at: r.get(3)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?
        };
        let now = self.now();
        for it in &items {
            self.conn.execute(
                "UPDATE entry SET celebrated_at = ?1 WHERE id = ?2",
                params![now, it.id],
            )?;
        }
        tx.commit()?;
        Ok(EndOfDay { items })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entry::{EntryPatch, Status};

    fn done(db: &Db, text: &str) -> i64 {
        let id = db.create_entry(text, "t").unwrap();
        db.set_status(id, Status::Done).unwrap();
        id
    }

    #[test]
    fn count_follows_what_is_waiting_to_be_celebrated() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.end_of_day_count().unwrap(), 0);
        let a = done(&db, "a");
        done(&db, "b");
        assert_eq!(db.end_of_day_count().unwrap(), 2);
        db.delete_entry(a).unwrap();
        assert_eq!(db.end_of_day_count().unwrap(), 1);
        db.end_of_day().unwrap();
        assert_eq!(db.end_of_day_count().unwrap(), 0);
    }

    #[test]
    fn lists_done_once_and_marks_them() {
        let db = Db::open_in_memory().unwrap();
        let a = done(&db, "a");
        done(&db, "b");
        let open = db.create_entry("open", "t").unwrap();
        let dropped = db.create_entry("dropped", "t").unwrap();
        db.set_status(dropped, Status::Dropped).unwrap();
        let first = db.end_of_day().unwrap().items;
        assert_eq!(first.len(), 2);
        assert!(first.iter().any(|i| i.id == a));
        assert!(first.iter().all(|i| i.id != open && i.id != dropped));
        assert!(db.end_of_day().unwrap().items.is_empty());
    }

    #[test]
    fn done_later_is_celebrated_next_time() {
        let db = Db::open_in_memory().unwrap();
        done(&db, "a");
        db.end_of_day().unwrap();
        done(&db, "b");
        let items = db.end_of_day().unwrap().items;
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].text, "b");
    }

    #[test]
    fn reopened_and_closed_again_is_celebrated_again() {
        let db = Db::open_in_memory().unwrap();
        let a = done(&db, "a");
        db.end_of_day().unwrap();
        db.set_status(a, Status::Open).unwrap();
        db.set_status(a, Status::Done).unwrap();
        assert_eq!(db.end_of_day().unwrap().items.len(), 1);
    }

    #[test]
    fn deleted_done_entries_are_skipped_and_private_text_is_hidden() {
        let db = Db::open_in_memory().unwrap();
        let gone = done(&db, "gone");
        db.delete_entry(gone).unwrap();
        let p = done(&db, "secret");
        db.update_entry(
            p,
            &EntryPatch {
                private: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let items = db.end_of_day().unwrap().items;
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].text, PRIVATE_ITEM);
        assert!(items[0].private);
    }
}
