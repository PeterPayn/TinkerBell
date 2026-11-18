//! Preferences the user changes in the UI. Stored in the database (table
//! `prefs`), so they travel with the data and load at startup.
//!
//! Hand-edited tuning (hotkey, review thresholds, skin) stays in
//! `tinkerbell.toml`.

use rusqlite::params;

use crate::db::{Db, Result};

/// Every key the table may hold.
pub const KEYS: [&str; 3] = ["hide_spark", "hide_main", "autostart"];

/// The UI preferences. A key that was never saved takes its default (off).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Prefs {
    /// Spark is hidden from screenshots, recordings and screen sharing.
    pub hide_spark: bool,
    /// The same for the TinkerBell window.
    pub hide_main: bool,
    /// Start TinkerBell at Windows login.
    pub autostart: bool,
}

impl Db {
    /// The saved preferences. Missing keys are off.
    pub fn prefs(&self) -> Result<Prefs> {
        let get = |key: &str| -> Result<bool> {
            let v: Option<String> = self
                .conn
                .query_row("SELECT value FROM prefs WHERE key = ?1", [key], |r| {
                    r.get(0)
                })
                .map(Some)
                .or_else(|e| match e {
                    rusqlite::Error::QueryReturnedNoRows => Ok(None),
                    e => Err(e),
                })?;
            Ok(v.as_deref() == Some("1"))
        };
        Ok(Prefs {
            hide_spark: get("hide_spark")?,
            hide_main: get("hide_main")?,
            autostart: get("autostart")?,
        })
    }

    /// Save one preference. Unknown keys are refused.
    pub fn set_pref(&self, key: &str, value: bool) -> Result<()> {
        self.writable()?;
        if !KEYS.contains(&key) {
            return Err(crate::db::DbError::BadImport(format!(
                "unknown preference {key}"
            )));
        }
        self.conn.execute(
            "INSERT INTO prefs (key, value) VALUES (?1, ?2)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            params![key, if value { "1" } else { "0" }],
        )?;
        Ok(())
    }

    /// First start after the upgrade: when no preference was ever saved,
    /// take the values from the old settings file. Returns true if it seeded.
    pub fn seed_prefs(&self, old: Prefs) -> Result<bool> {
        self.writable()?;
        let any: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM prefs", [], |r| r.get(0))?;
        if any > 0 {
            return Ok(false);
        }
        self.set_pref("hide_spark", old.hide_spark)?;
        self.set_pref("hide_main", old.hide_main)?;
        self.set_pref("autostart", old.autostart)?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fresh_database_has_everything_off() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.prefs().unwrap(), Prefs::default());
    }

    #[test]
    fn each_window_is_remembered_on_its_own() {
        let db = Db::open_in_memory().unwrap();
        db.set_pref("hide_spark", true).unwrap();
        let p = db.prefs().unwrap();
        assert!(p.hide_spark && !p.hide_main);
        db.set_pref("hide_spark", false).unwrap();
        db.set_pref("hide_main", true).unwrap();
        let p = db.prefs().unwrap();
        assert!(!p.hide_spark && p.hide_main);
    }

    #[test]
    fn unknown_key_is_refused() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.set_pref("theme", true).is_err());
    }

    #[test]
    fn seeding_happens_once() {
        let db = Db::open_in_memory().unwrap();
        let old = Prefs {
            hide_spark: true,
            hide_main: true,
            autostart: true,
        };
        assert!(db.seed_prefs(old).unwrap());
        db.set_pref("hide_main", false).unwrap();
        assert!(!db.seed_prefs(old).unwrap());
        assert!(!db.prefs().unwrap().hide_main);
    }

    #[test]
    fn prefs_survive_reopening_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tinkerbell.db");
        Db::open(&path)
            .unwrap()
            .set_pref("hide_spark", true)
            .unwrap();
        assert!(Db::open(&path).unwrap().prefs().unwrap().hide_spark);
    }
}
