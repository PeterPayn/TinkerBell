//! Database file, migrations and the shared `Db` handle.
//!
//! Upgrade rules (architecture §6b): every migration is forward-only and
//! numbered. All pending migrations run in one transaction, so a skipped
//! release changes nothing. Before the first one runs, the file is copied to
//! `backups/pre-upgrade-vX.db` next to the database. A database newer than
//! this exe opens read-only and is never touched.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use rusqlite::{Connection, OpenFlags, OptionalExtension};
use thiserror::Error;

/// Every migration, in order. The version is the position, starting at 1.
const MIGRATIONS: &[&str] = &[
    include_str!("../migrations/001_init.sql"),
    include_str!("../migrations/002_settings.sql"),
    include_str!("../migrations/003_celebrated.sql"),
    include_str!("../migrations/004_recurrence.sql"),
    include_str!("../migrations/005_person.sql"),
    include_str!("../migrations/006_important.sql"),
    include_str!("../migrations/007_order.sql"),
    include_str!("../migrations/008_phone_import.sql"),
    include_str!("../migrations/009_person_color.sql"),
    include_str!("../migrations/010_hidden.sql"),
    include_str!("../migrations/011_drop_review_tag.sql"),
    include_str!("../migrations/012_folders.sql"),
    include_str!("../migrations/013_flat_tags.sql"),
    include_str!("../migrations/014_phone_sync.sql"),
    include_str!("../migrations/015_folder_hidden.sql"),
    include_str!("../migrations/016_from_phone_tag.sql"),
    include_str!("../migrations/017_saved_view.sql"),
    include_str!("../migrations/018_timing_at.sql"),
    include_str!("../migrations/019_drop_removed_system_words.sql"),
];

/// Schema version this exe writes.
pub const SCHEMA_VERSION: i64 = MIGRATIONS.len() as i64;

#[derive(Debug, Error)]
pub enum DbError {
    #[error("database error: {0}")]
    Sqlite(#[from] rusqlite::Error),
    #[error("file error: {0}")]
    Io(#[from] std::io::Error),
    #[error("migration to version {version} failed, database left unchanged: {source}")]
    Migration {
        version: i64,
        source: rusqlite::Error,
    },
    #[error("the database is read-only: update TinkerBell")]
    ReadOnly,
    #[error("the text is empty")]
    EmptyText,
    #[error("not found")]
    NotFound,
    #[error("that is not a valid date or repeat rule")]
    BadSchedule,
    #[error("private entries are not sent to the calendar")]
    PrivateEntry,
    #[error("a folder with this name already exists")]
    DuplicateFolder,
    #[error("a saved view with this name already exists")]
    DuplicateView,
    #[error("a person with this name already exists")]
    DuplicatePerson,
    #[error("a tag with this name already exists")]
    DuplicateTag,
    /// A system word as a personal tag name (#45): `important`, `private`, `review`,
    /// `inbox`, `due:…`, `every:…`.
    #[error("{name} is a system tag. Use the {chip} chip.")]
    ReservedName { name: String, chip: &'static str },
    #[error("this phone line was already imported")]
    AlreadyImported,
    #[error("a color looks like #1a2b3c")]
    BadColor,
    #[error("import: {0}")]
    BadImport(String),
    /// A database file that cannot be used for what the user asked (N6).
    #[error("{0}")]
    File(String),
    /// The file is encrypted and no key was given (V2).
    #[error("the database is locked")]
    Locked,
    /// The password, recovery key or Windows login did not open the database (V2).
    #[error("wrong password or recovery key")]
    WrongKey,
}

pub type Result<T> = std::result::Result<T, DbError>;

/// Open database. All entry and tag functions hang off this type.
pub struct Db {
    pub(crate) conn: Connection,
    read_only: bool,
    clock: Box<dyn Fn() -> i64 + Send>,
    pub(crate) rules: std::cell::Cell<crate::review::Rules>,
    /// Local time zone, seconds east of UTC. The shell and the UI pass it in; core has no zone database.
    local_offset: std::cell::Cell<i32>,
    /// Key of an encrypted database (V2); copies made by `backup_to` use it too.
    key: Option<crate::crypt::Key>,
}

fn system_now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

/// Schema version of an open connection; 0 for an empty file.
pub(crate) fn read_version(conn: &Connection) -> Result<i64> {
    let has_meta: bool = conn.query_row(
        "SELECT EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'meta')",
        [],
        |r| r.get(0),
    )?;
    if !has_meta {
        return Ok(0);
    }
    let v: Option<String> = conn
        .query_row(
            "SELECT value FROM meta WHERE key = 'schema_version'",
            [],
            |r| r.get(0),
        )
        .optional()?;
    Ok(v.and_then(|s| s.parse().ok()).unwrap_or(0))
}

fn run_migrations(conn: &mut Connection, from: i64) -> Result<()> {
    // A migration may rebuild a table (SQLite cannot drop every column). That is only
    // safe with foreign keys off, which cannot change inside a transaction. They come
    // back on afterwards, whatever happened.
    conn.pragma_update(None, "foreign_keys", "OFF")?;
    let done = apply_migrations(conn, from);
    conn.pragma_update(None, "foreign_keys", "ON")?;
    done
}

fn apply_migrations(conn: &mut Connection, from: i64) -> Result<()> {
    let tx = conn.transaction()?;
    for (i, sql) in MIGRATIONS.iter().enumerate().skip(from as usize) {
        let version = i as i64 + 1;
        let step = || -> rusqlite::Result<()> {
            tx.execute_batch(sql)?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('schema_version', ?1)
                 ON CONFLICT (key) DO UPDATE SET value = excluded.value",
                [version.to_string()],
            )?;
            Ok(())
        };
        // Dropping `tx` on error rolls everything back.
        step().map_err(|source| DbError::Migration { version, source })?;
    }
    // A rebuilt table must not leave a link pointing at nothing.
    let broken: i64 = tx.query_row(
        "SELECT (SELECT count(*) FROM pragma_foreign_key_check('entry_tag'))
              + (SELECT count(*) FROM pragma_foreign_key_check('tag'))",
        [],
        |r| r.get(0),
    )?;
    if broken > 0 {
        return Err(DbError::Migration {
            version: MIGRATIONS.len() as i64,
            source: rusqlite::Error::SqliteFailure(
                rusqlite::ffi::Error::new(rusqlite::ffi::SQLITE_CONSTRAINT_FOREIGNKEY),
                Some("foreign key check failed after the migration".into()),
            ),
        });
    }
    tx.commit()?;
    Ok(())
}

impl Db {
    /// Open or create the database at `path`, upgrading it when needed.
    ///
    /// Older file: backup, then migrate. Newer file: read-only.
    pub fn open(path: &Path) -> Result<Db> {
        Db::open_keyed(path, None)
    }

    /// Like `open`, for a file that may be encrypted (V2). An encrypted file without a key is `Locked`.
    pub fn open_keyed(path: &Path, key: Option<&crate::crypt::Key>) -> Result<Db> {
        let existing = path.exists();
        if existing && key.is_none() && crate::crypt::is_encrypted(path) {
            return Err(DbError::Locked);
        }
        let connect = |flags: OpenFlags| -> Result<Connection> {
            let conn = Connection::open_with_flags(path, flags)?;
            crate::crypt::apply_key(&conn, key)?;
            Ok(conn)
        };
        if existing {
            let probe = connect(OpenFlags::SQLITE_OPEN_READ_ONLY)?;
            let version = read_version(&probe)?;
            drop(probe);
            if version > SCHEMA_VERSION {
                let conn = connect(OpenFlags::SQLITE_OPEN_READ_ONLY)?;
                return Ok(Db {
                    conn,
                    read_only: true,
                    clock: Box::new(system_now),
                    rules: Default::default(),
                    local_offset: Default::default(),
                    key: key.cloned(),
                });
            }
            if version > 0 && version < SCHEMA_VERSION {
                backup_before_upgrade(path, version)?;
            }
        }
        let mut conn = connect(OpenFlags::default())?;
        let version = read_version(&conn)?;
        if version < SCHEMA_VERSION {
            run_migrations(&mut conn, version)?;
        }
        let db = Db {
            conn,
            read_only: false,
            clock: Box::new(system_now),
            rules: Default::default(),
            local_offset: Default::default(),
            key: key.cloned(),
        };
        // N7: default colors for top-level tags that have none (own colors stay).
        db.assign_missing_colors()?;
        // 2026-11-19, once: tags that share one color get distinct ones.
        db.rechoose_duplicate_colors_once()?;
        db.assign_missing_person_colors()?;
        Ok(db)
    }

    /// True when this database is encrypted (V2).
    pub fn is_encrypted(&self) -> bool {
        self.key.is_some()
    }

    /// Fresh in-memory database at the current version (tests).
    pub fn open_in_memory() -> Result<Db> {
        let mut conn = Connection::open_in_memory()?;
        run_migrations(&mut conn, 0)?;
        Ok(Db {
            conn,
            read_only: false,
            clock: Box::new(system_now),
            rules: Default::default(),
            local_offset: Default::default(),
            key: None,
        })
    }

    /// Replace the clock (tests, and the dev server's fixed time).
    pub fn set_clock(&mut self, clock: impl Fn() -> i64 + Send + 'static) {
        self.clock = Box::new(clock);
    }

    pub fn is_read_only(&self) -> bool {
        self.read_only
    }

    /// Consistent copy of the open database into `dest` (SQLite online backup,
    /// safe while the app runs). Written to a temp name first, then renamed.
    pub fn backup_to(&self, dest: &Path) -> Result<()> {
        let tmp = dest.with_extension("db.part");
        let _ = std::fs::remove_file(&tmp);
        {
            let mut copy = Connection::open(&tmp)?;
            crate::crypt::apply_key(&copy, self.key.as_ref())?;
            let backup = rusqlite::backup::Backup::new(&self.conn, &mut copy)?;
            backup.run_to_completion(256, std::time::Duration::ZERO, None)?;
        }
        std::fs::rename(&tmp, dest)?;
        Ok(())
    }

    pub fn schema_version(&self) -> Result<i64> {
        read_version(&self.conn)
    }

    pub fn meta_get(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT value FROM meta WHERE key = ?1", [key], |r| r.get(0))
            .optional()?)
    }

    pub fn meta_set(&self, key: &str, value: &str) -> Result<()> {
        self.writable()?;
        self.conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            [key, value],
        )?;
        Ok(())
    }

    /// Sets the local time zone (seconds east of UTC) used for local days and CSV times.
    pub fn set_local_offset(&self, secs: i32) {
        // Real zones stay inside +-18 hours.
        self.local_offset.set(secs.clamp(-18 * 3600, 18 * 3600));
    }

    /// Local time zone, seconds east of UTC (0 until someone sets it).
    pub fn local_offset(&self) -> i32 {
        self.local_offset.get()
    }

    /// Current time in Unix seconds, from the (possibly replaced) clock.
    pub fn now(&self) -> i64 {
        (self.clock)()
    }

    /// Every write goes through this check.
    pub(crate) fn writable(&self) -> Result<()> {
        if self.read_only {
            Err(DbError::ReadOnly)
        } else {
            Ok(())
        }
    }
}

fn backup_before_upgrade(path: &Path, from: i64) -> Result<()> {
    let dir: PathBuf = path.parent().unwrap_or(Path::new(".")).join("backups");
    std::fs::create_dir_all(&dir)?;
    std::fs::copy(path, dir.join(format!("pre-upgrade-v{from}.db")))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backup_copies_the_file_into_backups_folder() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tinkerbell.db");
        std::fs::write(&path, b"old data").unwrap();
        backup_before_upgrade(&path, 3).unwrap();
        let copy = dir.path().join("backups").join("pre-upgrade-v3.db");
        assert_eq!(std::fs::read(copy).unwrap(), b"old data");
    }
}
