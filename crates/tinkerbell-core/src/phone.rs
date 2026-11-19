//! Lines handed over from the phone (Pocket Spark, `docs/phone-capture.md`).
//! The phone page keeps a random id per line. The ids that were imported are
//! stored, so scanning the same batch twice does nothing.

use rusqlite::params;

use crate::db::{Db, Result};

impl Db {
    /// The ids from `ids` that were imported before.
    pub fn phone_seen(&self, ids: &[String]) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT 1 FROM phone_import WHERE phone_id = ?1")?;
        let mut seen = Vec::new();
        for id in ids {
            if stmt.exists(params![id])? && !seen.contains(id) {
                seen.push(id.clone());
            }
        }
        Ok(seen)
    }

    /// Records a phone line as imported as `entry_id` and gives the entry the
    /// time it was typed on the phone (never later than now: phone clocks drift).
    pub(crate) fn phone_mark(&self, phone_id: &str, entry_id: i64, typed_at: i64) -> Result<()> {
        self.writable()?;
        let now = self.now();
        let tx = self.conn.unchecked_transaction()?;
        tx.execute(
            "INSERT INTO phone_import (phone_id, entry_id, imported_at) VALUES (?1, ?2, ?3)",
            params![phone_id, entry_id, now],
        )?;
        if typed_at > 0 {
            tx.execute(
                "UPDATE entry SET created_at = ?1 WHERE id = ?2",
                params![typed_at.min(now), entry_id],
            )?;
        }
        tx.commit()?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marked_ids_are_seen_and_keep_the_phone_time() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 5_000);
        let id = db.create_entry("call Frank", "phone").unwrap();
        db.phone_mark("abc12345", id, 1_000).unwrap();
        let ask = ["abc12345".to_string(), "zzz99999".to_string()];
        assert_eq!(db.phone_seen(&ask).unwrap(), vec!["abc12345".to_string()]);
        assert_eq!(db.get_entry(id).unwrap().created_at, 1_000);
        // The same id twice is refused by the table, not silently doubled.
        assert!(db.phone_mark("abc12345", id, 1_000).is_err());
    }

    #[test]
    fn a_phone_time_in_the_future_is_clamped_to_now() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 5_000);
        let id = db.create_entry("x", "phone").unwrap();
        db.phone_mark("fut00001", id, 9_999_999).unwrap();
        assert_eq!(db.get_entry(id).unwrap().created_at, 5_000);
    }
}
