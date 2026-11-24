//! Safety net: daily backups with rotation and the error log.
//!
//! Both are best effort. A failed backup or a failed log write is reported
//! to the caller but must never stop the app.

use std::io::Write;
use std::path::{Path, PathBuf};

use crate::db::{Db, Result};

/// How many daily backups are kept.
pub const KEEP_BACKUPS: usize = 14;
/// The log rotates to `tinkerbell.log.old` above this size.
pub const LOG_MAX_BYTES: u64 = 1_000_000;
pub const LOG_NAME: &str = "tinkerbell.log";

/// Calendar date of a unix time, as `YYYY-MM-DD`. Pass the local offset for the local day (0 = UTC).
pub fn civil_date(unix: i64, offset_secs: i32) -> String {
    let z = (unix + i64::from(offset_secs)).div_euclid(86_400) + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    format!("{year:04}-{month:02}-{day:02}")
}

fn is_daily(name: &str) -> bool {
    name.len() == 24 && name.starts_with("tinkerbell-") && name.ends_with(".db")
}

/// Backup folder of one database: `<backups>/<db_id>/`. Without an ID (read-only file) the shared folder is used.
pub fn backup_dir(root: &Path, db_id: Option<&str>) -> PathBuf {
    match db_id {
        Some(id) => root.join(id),
        None => root.to_path_buf(),
    }
}

/// Write `tinkerbell-YYYY-MM-DD.db` (local day, see `Db::set_local_offset`) into `dir` unless today's exists, then
/// delete all but the newest `KEEP_BACKUPS`. Returns the new file, if any.
/// `pre-upgrade-*` copies are never touched.
/// `keys` is the keys file of an encrypted database: it is copied next to the new backup as `tinkerbell-DATE.keys`,
/// because the backup opens only with the keys of that day. Keys copies are pruned together with their backup.
pub fn daily_backup(db: &Db, dir: &Path, keys: Option<&Path>) -> Result<Option<PathBuf>> {
    std::fs::create_dir_all(dir)?;
    let target = dir.join(format!(
        "tinkerbell-{}.db",
        civil_date(db.now(), db.local_offset())
    ));
    let made = if target.exists() {
        None
    } else {
        db.backup_to(&target)?;
        if let Some(k) = keys.filter(|k| k.exists()) {
            std::fs::copy(k, target.with_extension("keys"))?;
        }
        Some(target)
    };
    prune(dir, KEEP_BACKUPS)?;
    Ok(made)
}

/// Date (`YYYY-MM-DD`) of the newest daily backup in `dir`, if any.
pub fn latest_backup(dir: &Path) -> Option<String> {
    std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| is_daily(n))
        .max()
        .map(|n| n["tinkerbell-".len()..n.len() - 3].to_string())
}

fn prune(dir: &Path, keep: usize) -> Result<()> {
    let mut names: Vec<String> = std::fs::read_dir(dir)?
        .filter_map(|e| e.ok()?.file_name().into_string().ok())
        .filter(|n| is_daily(n))
        .collect();
    names.sort(); // ISO dates sort oldest first
    let extra = names.len().saturating_sub(keep);
    for name in names.into_iter().take(extra) {
        let _ = std::fs::remove_file(dir.join(&name).with_extension("keys"));
        std::fs::remove_file(dir.join(name))?;
    }
    Ok(())
}

/// Append one line to `dir/tinkerbell.log`. Rotates once above 1 MB.
pub fn log_line(dir: &Path, unix: i64, message: &str) {
    let path = dir.join(LOG_NAME);
    if std::fs::metadata(&path).is_ok_and(|m| m.len() > LOG_MAX_BYTES) {
        let _ = std::fs::rename(&path, dir.join(format!("{LOG_NAME}.old")));
    }
    if let Ok(mut f) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        let _ = writeln!(
            f,
            "{} {unix} {}",
            civil_date(unix, 0),
            message.replace('\n', " | ")
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dates_are_right() {
        assert_eq!(civil_date(0, 0), "1970-01-01");
        assert_eq!(civil_date(951_782_400, 0), "2000-02-29");
        assert_eq!(civil_date(1_763_424_000, 0), "2025-11-18");
    }

    #[test]
    fn the_day_follows_the_local_offset() {
        // 2025-11-18 23:30 UTC is already the 19th at +01:00 and still the 18th at -05:00.
        let late = 1_763_424_000 + 23 * 3600 + 1800;
        assert_eq!(civil_date(late, 0), "2025-11-18");
        assert_eq!(civil_date(late, 3600), "2025-11-19");
        assert_eq!(civil_date(late, -5 * 3600), "2025-11-18");
    }

    #[test]
    fn latest_backup_is_the_newest_daily_file() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(latest_backup(dir.path()), None);
        for n in [
            "tinkerbell-2025-11-17.db",
            "tinkerbell-2025-11-18.db",
            "pre-upgrade-v3.db",
        ] {
            std::fs::write(dir.path().join(n), "x").unwrap();
        }
        assert_eq!(latest_backup(dir.path()).as_deref(), Some("2025-11-18"));
        assert_eq!(latest_backup(&dir.path().join("none")), None);
    }

    #[test]
    fn backup_is_made_once_per_day_and_old_ones_go() {
        let dir = tempfile::tempdir().unwrap();
        let backups = dir.path().join("backups");
        let mut db = Db::open(&dir.path().join("t.db")).unwrap();
        std::fs::create_dir_all(&backups).unwrap();
        for d in 1..=20 {
            std::fs::write(backups.join(format!("tinkerbell-2020-01-{d:02}.db")), "x").unwrap();
        }
        std::fs::write(backups.join("pre-upgrade-v1.db"), "x").unwrap();
        db.set_clock(|| 1_763_424_000);
        assert!(daily_backup(&db, &backups, None).unwrap().is_some());
        assert!(daily_backup(&db, &backups, None).unwrap().is_none());
        let n = std::fs::read_dir(&backups).unwrap().count();
        assert_eq!(n, KEEP_BACKUPS + 1); // 14 daily + the pre-upgrade copy
        assert!(backups.join("tinkerbell-2025-11-18.db").exists());
        assert!(backups.join("pre-upgrade-v1.db").exists());
        let copy = Db::open(&backups.join("tinkerbell-2025-11-18.db")).unwrap();
        assert_eq!(copy.schema_version().unwrap(), crate::SCHEMA_VERSION);
    }

    #[test]
    fn log_rotates_above_the_cap() {
        let dir = tempfile::tempdir().unwrap();
        log_line(dir.path(), 0, "first\nline");
        let text = std::fs::read_to_string(dir.path().join(LOG_NAME)).unwrap();
        assert_eq!(text, "1970-01-01 0 first | line\n");
        std::fs::write(dir.path().join(LOG_NAME), vec![b'x'; 1_000_001]).unwrap();
        log_line(dir.path(), 0, "after");
        assert!(dir.path().join("tinkerbell.log.old").exists());
        let text = std::fs::read_to_string(dir.path().join(LOG_NAME)).unwrap();
        assert!(text.contains("after") && text.len() < 100);
    }

    #[test]
    fn two_databases_on_one_day_each_get_their_own_backup() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path().join("backups");
        let mut a = Db::open(&dir.path().join("a.db")).unwrap();
        let mut b = Db::open(&dir.path().join("b.db")).unwrap();
        a.set_clock(|| 1_763_424_000);
        b.set_clock(|| 1_763_424_000);
        let da = backup_dir(&root, a.database_id().unwrap().as_deref());
        let db_ = backup_dir(&root, b.database_id().unwrap().as_deref());
        assert_ne!(da, db_);
        assert!(daily_backup(&a, &da, None).unwrap().is_some());
        assert!(daily_backup(&b, &db_, None).unwrap().is_some());
        assert_eq!(latest_backup(&da).as_deref(), Some("2025-11-18"));
        assert_eq!(latest_backup(&db_).as_deref(), Some("2025-11-18"));
    }

    #[test]
    fn encrypted_backup_opens_with_its_keys_copy_after_protection_off_and_on() {
        use crate::crypt::{self, Credential, Mode};
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("t.db");
        Db::open(&path).unwrap().meta_set("probe", "hello").unwrap();
        let (key, recovery) = crypt::enable(&path, Mode::Password, Some("correct horse")).unwrap();
        let mut db = Db::open_keyed(&path, Some(&key)).unwrap();
        db.set_clock(|| 1_763_424_000);
        let backups = dir.path().join("backups");
        let made = daily_backup(&db, &backups, Some(&crypt::keys_path(&path)))
            .unwrap()
            .unwrap();
        assert!(made.with_extension("keys").exists());
        drop(db);
        // Protection off and on again: the live database gets a new data key.
        crypt::disable(&path, &key).unwrap();
        crypt::enable(&path, Mode::Password, Some("another horse")).unwrap();
        // The backup still opens with the password and the recovery key of its day.
        for cred in [
            Credential::Password("correct horse"),
            Credential::Recovery(&recovery),
        ] {
            let k = crypt::unlock(&made, cred).unwrap();
            let copy = Db::open_keyed(&made, Some(&k)).unwrap();
            assert_eq!(copy.meta_get("probe").unwrap().as_deref(), Some("hello"));
        }
    }

    #[test]
    fn pruning_removes_the_keys_copy_with_its_backup() {
        let dir = tempfile::tempdir().unwrap();
        for d in 1..=3 {
            for ext in ["db", "keys"] {
                std::fs::write(
                    dir.path().join(format!("tinkerbell-2020-01-{d:02}.{ext}")),
                    "x",
                )
                .unwrap();
            }
        }
        prune(dir.path(), 2).unwrap();
        assert!(!dir.path().join("tinkerbell-2020-01-01.keys").exists());
        assert!(dir.path().join("tinkerbell-2020-01-03.keys").exists());
    }
}
