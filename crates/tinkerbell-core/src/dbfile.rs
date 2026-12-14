//! Which database file TinkerBell uses (N6): where it is, checking a file,
//! opening, creating and moving. UI-free; the app only adds the file dialogs.
//!
//! Rules: a file is only opened when it is a TinkerBell database (or empty).
//! A move copies with the SQLite online backup, verifies the copy, and only
//! then switches. The old file is never touched or deleted.

use std::path::{Path, PathBuf};

use rusqlite::{Connection, ErrorCode, OpenFlags};

use crate::db::{Db, DbError, Result, read_version};

/// Default database, relative to the exe's folder.
pub const DEFAULT_FILE: &str = "data/tinkerbell.db";

/// What a file on disk is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FileKind {
    /// No such file.
    Missing,
    /// A zero-byte file or a SQLite file without tables.
    Empty,
    /// A TinkerBell database with this schema version.
    TinkerBell { version: i64 },
    /// Anything else: not SQLite, or SQLite from another program.
    Foreign,
}

/// The database path for the `database` setting. Empty means the default.
pub fn resolve(exe_dir: &Path, configured: &str) -> PathBuf {
    let configured = configured.trim();
    if configured.is_empty() {
        return exe_dir.join(DEFAULT_FILE);
    }
    let path = Path::new(configured);
    if path.is_absolute() {
        path.to_path_buf()
    } else {
        exe_dir.join(path)
    }
}

/// The value to store in the `database` setting for `path`. The default and
/// anything inside the exe's folder is stored relative, so a copied or moved
/// portable folder still finds its data. Everything else is stored absolute.
pub fn to_setting(exe_dir: &Path, path: &Path) -> String {
    if path == exe_dir.join(DEFAULT_FILE) {
        return String::new();
    }
    match path.strip_prefix(exe_dir) {
        Ok(rel) => rel.to_string_lossy().replace('\\', "/"),
        Err(_) => path.to_string_lossy().into_owned(),
    }
}

/// Remember the choice in `tinkerbell.toml` next to the exe (key `database`).
/// The path cannot live in the database it names, so it stays in this file.
/// All other keys in the file are kept. The default is stored as no key.
pub fn save_choice(exe_dir: &Path, db_path: &Path) -> Result<()> {
    let file = exe_dir.join(crate::settings::FILE_NAME);
    let mut table: toml::Table = match std::fs::read_to_string(&file) {
        Ok(text) => toml::from_str(&text)
            .map_err(|e| DbError::File(format!("tinkerbell.toml is broken: {e}")))?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => toml::Table::new(),
        Err(e) => return Err(e.into()),
    };
    let setting = to_setting(exe_dir, db_path);
    if setting.is_empty() {
        table.remove("database");
    } else {
        table.insert("database".into(), toml::Value::String(setting));
    }
    let text = toml::to_string(&table).map_err(|e| DbError::File(e.to_string()))?;
    let tmp = file.with_extension("toml.part");
    std::fs::write(&tmp, text)?;
    std::fs::rename(&tmp, &file)?;
    Ok(())
}

/// Name of the sync service when the path sits in a synced folder (OneDrive, Dropbox,
/// Google Drive, iCloud). SQLite in such a folder can corrupt, so the Database screen warns.
pub fn synced_folder(path: &Path) -> Option<&'static str> {
    const SERVICES: [(&str, &str); 4] = [
        ("onedrive", "OneDrive"),
        ("dropbox", "Dropbox"),
        ("google drive", "Google Drive"),
        ("icloud", "iCloud"),
    ];
    path.components().find_map(|c| {
        let part = c.as_os_str().to_string_lossy().to_lowercase();
        SERVICES
            .iter()
            .find(|(key, _)| part.contains(key))
            .map(|(_, name)| *name)
    })
}

/// Look at a file without changing it.
pub fn inspect(path: &Path) -> Result<FileKind> {
    let Ok(meta) = std::fs::metadata(path) else {
        return Ok(FileKind::Missing);
    };
    if !meta.is_file() {
        return Ok(FileKind::Foreign);
    }
    if meta.len() == 0 {
        return Ok(FileKind::Empty);
    }
    let conn = match Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY) {
        Ok(conn) => conn,
        Err(e) if is_not_sqlite(&e) => return Ok(FileKind::Foreign),
        Err(e) => return Err(e.into()),
    };
    let tables: i64 = match conn.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get(0)) {
        Ok(n) => n,
        Err(e) if is_not_sqlite(&e) => return Ok(FileKind::Foreign),
        Err(e) => return Err(e.into()),
    };
    if tables == 0 {
        return Ok(FileKind::Empty);
    }
    match read_version(&conn)? {
        0 => Ok(FileKind::Foreign),
        version => Ok(FileKind::TinkerBell { version }),
    }
}

fn is_not_sqlite(e: &rusqlite::Error) -> bool {
    matches!(e, rusqlite::Error::SqliteFailure(f, _) if f.code == ErrorCode::NotADatabase)
}

/// Open a database the user picked. Older files are backed up and migrated,
/// newer ones open read-only (see `Db::open`).
pub fn open_existing(path: &Path) -> Result<Db> {
    match inspect(path)? {
        FileKind::Missing => Err(DbError::File("That file does not exist.".into())),
        FileKind::Foreign => Err(DbError::File(
            "That file is not a TinkerBell database.".into(),
        )),
        FileKind::Empty | FileKind::TinkerBell { .. } => Db::open(path),
    }
}

/// Create a new, empty database. Never touches an existing database.
pub fn create_new(path: &Path) -> Result<Db> {
    match inspect(path)? {
        FileKind::Missing | FileKind::Empty => Db::open(path),
        _ => Err(DbError::File(
            "A file with this name already exists. Use Open to use it.".into(),
        )),
    }
}

/// Copy the open database to `dest`, check the copy, and open it. The source
/// file stays as it is. A failed copy leaves nothing behind at `dest`.
pub fn move_to(current: &Db, dest: &Path) -> Result<Db> {
    if current.is_read_only() {
        return Err(DbError::File(
            "This database is newer than TinkerBell. Update TinkerBell before moving it.".into(),
        ));
    }
    if current.is_encrypted() {
        return Err(DbError::File(
            "Turn protection off before moving the database.".into(),
        ));
    }
    match inspect(dest)? {
        FileKind::Missing | FileKind::Empty => {}
        _ => {
            return Err(DbError::File(
                "A file with this name already exists. Pick a new name.".into(),
            ));
        }
    }
    let copied = current
        .backup_to(dest)
        .and_then(|()| verify_copy(current, dest));
    if let Err(e) = copied {
        let _ = std::fs::remove_file(dest);
        return Err(e);
    }
    Db::open(dest)
}

fn counts(conn: &Connection) -> Result<[i64; 5]> {
    let mut out = [0; 5];
    for (slot, table) in out
        .iter_mut()
        .zip(["entry", "tag", "entry_tag", "history", "attachment"])
    {
        *slot = conn.query_row(&format!("SELECT count(*) FROM {table}"), [], |r| r.get(0))?;
    }
    Ok(out)
}

/// The copy must pass SQLite's own check and match the source in version and
/// row counts.
fn verify_copy(source: &Db, dest: &Path) -> Result<()> {
    let bad = |what: &str| {
        DbError::File(format!(
            "The copy did not check out ({what}). Nothing was changed."
        ))
    };
    let copy = Connection::open_with_flags(dest, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
    let check: String = copy.query_row("PRAGMA integrity_check", [], |r| r.get(0))?;
    if check != "ok" {
        return Err(bad("integrity check"));
    }
    if read_version(&copy)? != source.schema_version()? {
        return Err(bad("schema version"));
    }
    if counts(&copy)? != counts(&source.conn)? {
        return Err(bad("row counts"));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir() -> tempfile::TempDir {
        tempfile::tempdir().unwrap()
    }

    #[test]
    fn resolve_handles_default_relative_and_absolute() {
        let exe = Path::new("/app");
        assert_eq!(resolve(exe, ""), exe.join("data/tinkerbell.db"));
        assert_eq!(resolve(exe, "  "), exe.join("data/tinkerbell.db"));
        assert_eq!(resolve(exe, "sync/my.db"), exe.join("sync/my.db"));
        assert_eq!(resolve(exe, "/other/my.db"), PathBuf::from("/other/my.db"));
    }

    #[test]
    fn to_setting_is_relative_inside_the_exe_folder() {
        let exe = Path::new("/app");
        assert_eq!(to_setting(exe, &exe.join("data/tinkerbell.db")), "");
        assert_eq!(to_setting(exe, &exe.join("sync/my.db")), "sync/my.db");
        assert_eq!(to_setting(exe, Path::new("/other/my.db")), "/other/my.db");
        // Round trip.
        let stored = to_setting(exe, &exe.join("sync/my.db"));
        assert_eq!(resolve(exe, &stored), exe.join("sync/my.db"));
    }

    #[test]
    fn save_choice_keeps_other_keys_and_roundtrips() {
        let d = dir();
        let exe = d.path();
        let file = exe.join("tinkerbell.toml");
        std::fs::write(&file, "hotkey = \"Super+K\"\nfuture_key = 3\n").unwrap();

        save_choice(exe, &exe.join("sync").join("my.db")).unwrap();
        let loaded = crate::settings::Settings::load(exe).unwrap();
        assert_eq!(loaded.database, "sync/my.db");
        assert_eq!(loaded.hotkey, "Super+K");
        assert!(
            std::fs::read_to_string(&file)
                .unwrap()
                .contains("future_key")
        );
        assert!(!exe.join("tinkerbell.toml.part").exists());

        // The default removes the key again.
        save_choice(exe, &exe.join("data/tinkerbell.db")).unwrap();
        assert_eq!(crate::settings::Settings::load(exe).unwrap().database, "");

        // No file yet: it is created.
        std::fs::remove_file(&file).unwrap();
        save_choice(exe, Path::new("/elsewhere/x.db")).unwrap();
        assert_eq!(
            crate::settings::Settings::load(exe).unwrap().database,
            "/elsewhere/x.db"
        );
    }

    #[test]
    fn save_choice_leaves_a_broken_file_alone() {
        let d = dir();
        let file = d.path().join("tinkerbell.toml");
        std::fs::write(&file, "this is = = not toml").unwrap();
        assert!(save_choice(d.path(), Path::new("/x.db")).is_err());
        assert_eq!(
            std::fs::read_to_string(&file).unwrap(),
            "this is = = not toml"
        );
    }

    #[test]
    fn inspect_tells_the_kinds_apart() {
        let d = dir();
        let p = |n: &str| d.path().join(n);
        assert_eq!(inspect(&p("none.db")).unwrap(), FileKind::Missing);

        std::fs::write(p("zero.db"), b"").unwrap();
        assert_eq!(inspect(&p("zero.db")).unwrap(), FileKind::Empty);

        std::fs::write(p("text.db"), b"hello, I am not a database at all").unwrap();
        assert_eq!(inspect(&p("text.db")).unwrap(), FileKind::Foreign);

        Connection::open(p("other.db"))
            .unwrap()
            .execute_batch("CREATE TABLE notes (x TEXT);")
            .unwrap();
        assert_eq!(inspect(&p("other.db")).unwrap(), FileKind::Foreign);

        drop(Db::open(&p("mine.db")).unwrap());
        assert_eq!(
            inspect(&p("mine.db")).unwrap(),
            FileKind::TinkerBell {
                version: crate::SCHEMA_VERSION
            }
        );
        assert_eq!(inspect(d.path()).unwrap(), FileKind::Foreign);
    }

    #[test]
    fn open_refuses_foreign_and_missing_files() {
        let d = dir();
        std::fs::write(d.path().join("text.db"), b"not a database, just some text").unwrap();
        assert!(open_existing(&d.path().join("text.db")).is_err());
        assert!(open_existing(&d.path().join("none.db")).is_err());
        // The foreign file is untouched.
        assert_eq!(
            std::fs::read(d.path().join("text.db")).unwrap(),
            b"not a database, just some text"
        );
    }

    #[test]
    fn open_existing_opens_a_tinkerbell_database() {
        let d = dir();
        let path = d.path().join("mine.db");
        let db = Db::open(&path).unwrap();
        db.meta_set("probe", "1").unwrap();
        drop(db);
        let db = open_existing(&path).unwrap();
        assert_eq!(db.meta_get("probe").unwrap().as_deref(), Some("1"));
    }

    #[test]
    fn create_makes_a_new_file_and_never_overwrites() {
        let d = dir();
        let path = d.path().join("new.db");
        let db = create_new(&path).unwrap();
        assert!(path.exists());
        db.meta_set("probe", "1").unwrap();
        drop(db);
        assert!(create_new(&path).is_err());
        let again = open_existing(&path).unwrap();
        assert_eq!(again.meta_get("probe").unwrap().as_deref(), Some("1"));
    }

    #[test]
    fn move_copies_verifies_and_keeps_the_old_file() {
        let d = dir();
        let old = d.path().join("old.db");
        let new = d.path().join("sub.db");
        let db = Db::open(&old).unwrap();
        db.meta_set("probe", "moved").unwrap();
        let moved = move_to(&db, &new).unwrap();
        assert_eq!(moved.meta_get("probe").unwrap().as_deref(), Some("moved"));
        assert!(old.exists(), "the old file stays");
        assert!(!d.path().join("sub.db.part").exists());
        // Moving onto an existing file is refused and changes nothing.
        let before = std::fs::read(&new).unwrap();
        assert!(move_to(&db, &new).is_err());
        assert_eq!(std::fs::read(&new).unwrap(), before);
    }

    #[test]
    fn failed_move_leaves_nothing_behind() {
        let d = dir();
        let db = Db::open(&d.path().join("old.db")).unwrap();
        let dest = d.path().join("no-such-folder").join("x.db");
        assert!(move_to(&db, &dest).is_err());
        assert!(!dest.exists());
    }

    #[test]
    fn a_newer_database_cannot_be_moved() {
        let d = dir();
        let path = d.path().join("future.db");
        drop(Db::open(&path).unwrap());
        Connection::open(&path)
            .unwrap()
            .execute(
                "UPDATE meta SET value = '999' WHERE key = 'schema_version'",
                [],
            )
            .unwrap();
        let future = open_existing(&path).unwrap();
        assert!(future.is_read_only());
        assert!(move_to(&future, &d.path().join("copy.db")).is_err());
        assert!(!d.path().join("copy.db").exists());
    }

    #[test]
    fn synced_folders_are_named() {
        let p = |s: &str| synced_folder(Path::new(s));
        assert_eq!(
            p(r"C:\Users\me\OneDrive - Firma\tb\tinkerbell.db"),
            Some("OneDrive")
        );
        assert_eq!(p("/home/me/Dropbox/tb/tinkerbell.db"), Some("Dropbox"));
        assert_eq!(p("/home/me/Google Drive/x.db"), Some("Google Drive"));
        assert_eq!(p("/home/me/iCloud Drive/x.db"), Some("iCloud"));
        assert_eq!(p("/home/me/tinkerbell/data/tinkerbell.db"), None);
    }
}
