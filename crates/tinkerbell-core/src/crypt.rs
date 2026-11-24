//! V2: optional database encryption (SQLCipher) with key wrapping.
//!
//! A random 32-byte data key encrypts the database. The data key is stored
//! wrapped (XChaCha20-Poly1305) in `tinkerbell.keys` next to the database:
//! once under the password (Argon2id) or Windows login (DPAPI), and always
//! once under the recovery key. Changing the password only rewrites the keys
//! file. Nobody can open the database without the password, the Windows
//! login or the recovery key.
//!
//! Functions that rewrite the database file (`enable`, `disable`) need the
//! file closed: drop the `Db` first, reopen with `Db::open_keyed` afterwards.

use std::io::Read;
use std::path::{Path, PathBuf};

use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead, KeyInit, OsRng, rand_core::RngCore};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rusqlite::{Connection, ErrorCode};
use serde::{Deserialize, Serialize};

use crate::db::{DbError, Result};

const PLAIN_HEADER: &[u8; 16] = b"SQLite format 3\0";
const MIN_PASSWORD: usize = 8;
const B32: &[u8; 32] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
/// Pause after a wrong password or recovery key. No lockout, only a brake on guessing.
#[cfg(not(test))]
const WRONG_DELAY: std::time::Duration = std::time::Duration::from_secs(1);
#[cfg(test)]
const WRONG_DELAY: std::time::Duration = std::time::Duration::ZERO;

/// The 32-byte key that encrypts the database.
#[derive(Clone, PartialEq, Eq)]
pub struct Key([u8; 32]);

impl Key {
    fn random() -> Key {
        let mut k = [0u8; 32];
        OsRng.fill_bytes(&mut k);
        Key(k)
    }
    fn hex(&self) -> String {
        hex(&self.0)
    }
}

impl std::fmt::Debug for Key {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Key(..)")
    }
}

/// How the data key is unlocked in daily use.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Mode {
    Password,
    Windows,
}

/// Protection state of a database file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Protection {
    Off,
    Password,
    Windows,
}

/// What the user gives to unlock.
#[derive(Debug, Clone, Copy)]
pub enum Credential<'a> {
    Password(&'a str),
    Recovery(&'a str),
    Windows,
}

#[derive(Serialize, Deserialize)]
struct Wrapped {
    salt: String,
    nonce: String,
    ct: String,
}

#[derive(Serialize, Deserialize)]
struct KeyFile {
    v: u32,
    /// `password` or `windows`.
    mode: String,
    password: Option<Wrapped>,
    recovery: Wrapped,
    /// Windows mode: the data key protected by DPAPI, hex.
    windows: Option<String>,
}

/// `tinkerbell.db` -> `tinkerbell.keys`.
pub fn keys_path(db: &Path) -> PathBuf {
    db.with_extension("keys")
}

/// True when the file exists and is not plain SQLite (SQLCipher files have a random header).
pub fn is_encrypted(path: &Path) -> bool {
    let Ok(mut f) = std::fs::File::open(path) else {
        return false;
    };
    let mut head = [0u8; 16];
    match f.read_exact(&mut head) {
        Ok(()) => &head != PLAIN_HEADER,
        Err(_) => false,
    }
}

/// Which protection the database file at `path` has.
pub fn status(path: &Path) -> Result<Protection> {
    if !is_encrypted(path) {
        return Ok(Protection::Off);
    }
    Ok(match load_keys(path)?.mode.as_str() {
        "windows" => Protection::Windows,
        _ => Protection::Password,
    })
}

/// Give a connection its key and prove it fits. No key: nothing to do.
pub(crate) fn apply_key(conn: &Connection, key: Option<&Key>) -> Result<()> {
    let Some(key) = key else {
        return Ok(());
    };
    conn.execute_batch(&format!("PRAGMA key = \"x'{}'\";", key.hex()))?;
    match conn.query_row("SELECT count(*) FROM sqlite_master", [], |r| {
        r.get::<_, i64>(0)
    }) {
        Ok(_) => Ok(()),
        Err(rusqlite::Error::SqliteFailure(f, _)) if f.code == ErrorCode::NotADatabase => {
            Err(DbError::WrongKey)
        }
        Err(e) => Err(e.into()),
    }
}

/// Unlock with a password, the recovery key or the Windows login.
pub fn unlock(path: &Path, cred: Credential) -> Result<Key> {
    let keys = load_keys(path)?;
    let result = match cred {
        Credential::Password(pw) => match &keys.password {
            Some(w) => unwrap_key(pw.as_bytes(), w),
            None => Err(DbError::WrongKey),
        },
        Credential::Recovery(text) => {
            unwrap_key(normalize_recovery(text).as_bytes(), &keys.recovery)
        }
        Credential::Windows => match &keys.windows {
            Some(blob) => unhex(blob)
                .and_then(|b| dpapi_unprotect(&b))
                .and_then(|raw| {
                    <[u8; 32]>::try_from(raw.as_slice())
                        .map(Key)
                        .map_err(|_| DbError::WrongKey)
                }),
            None => Err(DbError::WrongKey),
        },
    };
    if matches!(result, Err(DbError::WrongKey)) {
        std::thread::sleep(WRONG_DELAY);
    }
    result
}

/// Encrypt the plain database at `path` in place. Returns the key (to reopen) and the recovery key to show once.
/// The old file stays until the encrypted copy is written and checked.
pub fn enable(path: &Path, mode: Mode, password: Option<&str>) -> Result<(Key, String)> {
    if !path.exists() || is_encrypted(path) {
        return Err(DbError::File("The database is already protected.".into()));
    }
    if mode == Mode::Password && password.is_none_or(|p| p.chars().count() < MIN_PASSWORD) {
        return Err(DbError::File(format!(
            "The password needs at least {MIN_PASSWORD} characters."
        )));
    }
    let key = Key::random();
    let recovery = new_recovery();
    let keys = build_keys(mode, password, &key, &recovery)?;

    let tmp = path.with_extension("db.enc");
    let _ = std::fs::remove_file(&tmp);
    let done = (|| -> Result<()> {
        let conn = Connection::open(path)?;
        let tables = table_count(&conn)?;
        let uv: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        conn.execute_batch(&format!(
            "ATTACH DATABASE '{}' AS enc KEY \"x'{}'\"; SELECT sqlcipher_export('enc'); PRAGMA enc.user_version = {uv}; DETACH DATABASE enc;",
            sql_path(&tmp),
            key.hex()
        ))?;
        drop(conn);
        let check = Connection::open(&tmp)?;
        apply_key(&check, Some(&key))?;
        if table_count(&check)? != tables {
            return Err(DbError::File("The encrypted copy did not match.".into()));
        }
        Ok(())
    })();
    if let Err(e) = done {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    // Keys file first: a crash after this leaves a plain database with a stray keys file (harmless).
    save_keys(path, &keys)?;
    std::fs::rename(&tmp, path)?;
    Ok((key, format_recovery(&recovery)))
}

/// Decrypt the database at `path` in place and remove the keys file.
pub fn disable(path: &Path, key: &Key) -> Result<()> {
    let tmp = path.with_extension("db.plain");
    let _ = std::fs::remove_file(&tmp);
    let done = (|| -> Result<()> {
        let conn = Connection::open(path)?;
        apply_key(&conn, Some(key))?;
        let tables = table_count(&conn)?;
        let uv: i64 = conn.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        conn.execute_batch(&format!(
            "ATTACH DATABASE '{}' AS plain KEY ''; SELECT sqlcipher_export('plain'); PRAGMA plain.user_version = {uv}; DETACH DATABASE plain;",
            sql_path(&tmp)
        ))?;
        drop(conn);
        let check = Connection::open(&tmp)?;
        if table_count(&check)? != tables {
            return Err(DbError::File("The decrypted copy did not match.".into()));
        }
        Ok(())
    })();
    if let Err(e) = done {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    std::fs::rename(&tmp, path)?;
    let _ = std::fs::remove_file(keys_path(path));
    Ok(())
}

/// Change how the data key is unlocked (new password, or switch between password and Windows login).
/// The recovery key stays the same. The database file is not touched.
pub fn set_mode(path: &Path, key: &Key, mode: Mode, password: Option<&str>) -> Result<()> {
    if mode == Mode::Password && password.is_none_or(|p| p.chars().count() < MIN_PASSWORD) {
        return Err(DbError::File(format!(
            "The password needs at least {MIN_PASSWORD} characters."
        )));
    }
    let old = load_keys(path)?;
    let mut keys = build_keys(mode, password, key, "unused")?;
    keys.recovery = old.recovery;
    save_keys(path, &keys)
}

/// Delete plain (unencrypted) SQLite files in `dir`: old backups keep the data readable after encryption.
/// Returns how many were deleted. Encrypted files and other files stay.
pub fn remove_plain_backups(dir: &Path) -> usize {
    let Ok(rd) = std::fs::read_dir(dir) else {
        return 0;
    };
    let mut n = 0;
    for entry in rd.flatten() {
        let p = entry.path();
        if p.is_dir() {
            // One folder per database (`backups/<db_id>/`).
            n += remove_plain_backups(&p);
            continue;
        }
        let is_db = p.extension().is_some_and(|e| e == "db");
        if is_db && !is_encrypted(&p) && has_plain_header(&p) && std::fs::remove_file(&p).is_ok() {
            n += 1;
        }
    }
    n
}

fn has_plain_header(path: &Path) -> bool {
    let mut head = [0u8; 16];
    std::fs::File::open(path)
        .and_then(|mut f| f.read_exact(&mut head))
        .is_ok()
        && &head == PLAIN_HEADER
}

// ---- keys file -------------------------------------------------------------

fn build_keys(mode: Mode, password: Option<&str>, key: &Key, recovery: &str) -> Result<KeyFile> {
    let (password_w, windows) = match mode {
        Mode::Password => (
            Some(wrap_key(password.unwrap_or("").as_bytes(), key)?),
            None,
        ),
        Mode::Windows => (None, Some(hex(&dpapi_protect(&key.0)?))),
    };
    Ok(KeyFile {
        v: 1,
        mode: match mode {
            Mode::Password => "password",
            Mode::Windows => "windows",
        }
        .into(),
        password: password_w,
        recovery: wrap_key(recovery.as_bytes(), key)?,
        windows,
    })
}

fn load_keys(path: &Path) -> Result<KeyFile> {
    let text = std::fs::read_to_string(keys_path(path)).map_err(|_| {
        DbError::File(
            "The keys file next to the database is missing. Restore it from a backup, or use the recovery key with a copy of it."
                .into(),
        )
    })?;
    serde_json::from_str(&text).map_err(|_| DbError::File("The keys file is damaged.".into()))
}

fn save_keys(path: &Path, keys: &KeyFile) -> Result<()> {
    let target = keys_path(path);
    let part = target.with_extension("keys.part");
    let text = serde_json::to_string_pretty(keys)
        .map_err(|_| DbError::File("Could not write the keys file.".into()))?;
    std::fs::write(&part, text)?;
    std::fs::rename(&part, target)?;
    Ok(())
}

fn kdf(secret: &[u8], salt: &[u8]) -> Result<[u8; 32]> {
    let params = Params::new(19_456, 2, 1, Some(32)).map_err(|_| DbError::WrongKey)?;
    let mut out = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
        .hash_password_into(secret, salt, &mut out)
        .map_err(|_| DbError::WrongKey)?;
    Ok(out)
}

fn wrap_key(secret: &[u8], key: &Key) -> Result<Wrapped> {
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 24];
    OsRng.fill_bytes(&mut salt);
    OsRng.fill_bytes(&mut nonce);
    let kek = kdf(secret, &salt)?;
    let ct = XChaCha20Poly1305::new((&kek).into())
        .encrypt(XNonce::from_slice(&nonce), key.0.as_slice())
        .map_err(|_| DbError::File("Could not protect the key.".into()))?;
    Ok(Wrapped {
        salt: hex(&salt),
        nonce: hex(&nonce),
        ct: hex(&ct),
    })
}

fn unwrap_key(secret: &[u8], w: &Wrapped) -> Result<Key> {
    let kek = kdf(secret, &unhex(&w.salt)?)?;
    let raw = XChaCha20Poly1305::new((&kek).into())
        .decrypt(
            XNonce::from_slice(&unhex(&w.nonce)?),
            unhex(&w.ct)?.as_slice(),
        )
        .map_err(|_| DbError::WrongKey)?;
    <[u8; 32]>::try_from(raw.as_slice())
        .map(Key)
        .map_err(|_| DbError::WrongKey)
}

// ---- recovery key ----------------------------------------------------------

/// 24 letters and digits (120 bits), no separators.
fn new_recovery() -> String {
    let mut raw = [0u8; 15];
    OsRng.fill_bytes(&mut raw);
    let mut out = String::with_capacity(24);
    let (mut acc, mut bits) = (0u32, 0u32);
    for b in raw {
        acc = (acc << 8) | u32::from(b);
        bits += 8;
        while bits >= 5 {
            bits -= 5;
            out.push(B32[((acc >> bits) & 31) as usize] as char);
        }
    }
    out
}

/// `ABCD-EFGH-...` for showing and printing.
fn format_recovery(raw: &str) -> String {
    raw.as_bytes()
        .chunks(4)
        .map(|c| String::from_utf8_lossy(c).into_owned())
        .collect::<Vec<_>>()
        .join("-")
}

/// Accepts lower case, spaces and dashes; maps the look-alikes 0, 1 and 8 to O, I and B.
fn normalize_recovery(text: &str) -> String {
    text.chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .map(|c| match c.to_ascii_uppercase() {
            '0' => 'O',
            '1' => 'I',
            '8' => 'B',
            other => other,
        })
        .collect()
}

// ---- helpers ---------------------------------------------------------------

fn table_count(conn: &Connection) -> Result<i64> {
    Ok(conn.query_row("SELECT count(*) FROM sqlite_master", [], |r| r.get(0))?)
}

fn sql_path(p: &Path) -> String {
    p.to_string_lossy().replace('\'', "''")
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn unhex(s: &str) -> Result<Vec<u8>> {
    if !s.len().is_multiple_of(2) || !s.is_ascii() {
        return Err(DbError::File("The keys file is damaged.".into()));
    }
    (0..s.len() / 2)
        .map(|i| u8::from_str_radix(&s[2 * i..2 * i + 2], 16))
        .collect::<std::result::Result<Vec<u8>, _>>()
        .map_err(|_| DbError::File("The keys file is damaged.".into()))
}

// ---- Windows login (DPAPI) -------------------------------------------------

#[cfg(windows)]
fn dpapi_protect(data: &[u8]) -> Result<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CryptProtectData};
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    // SAFETY: `input` points at `data` for the call; the output blob is freed with LocalFree.
    unsafe {
        let ok = CryptProtectData(
            &input,
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            0,
            &mut out,
        );
        if ok == 0 {
            return Err(DbError::File("Windows could not protect the key.".into()));
        }
        let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData as _);
        Ok(bytes)
    }
}

#[cfg(windows)]
fn dpapi_unprotect(data: &[u8]) -> Result<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CRYPT_INTEGER_BLOB, CryptUnprotectData};
    let input = CRYPT_INTEGER_BLOB {
        cbData: data.len() as u32,
        pbData: data.as_ptr() as *mut u8,
    };
    let mut out = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    // SAFETY: as in `dpapi_protect`.
    unsafe {
        let ok = CryptUnprotectData(
            &input,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null(),
            std::ptr::null(),
            0,
            &mut out,
        );
        if ok == 0 {
            return Err(DbError::WrongKey);
        }
        let bytes = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData as _);
        Ok(bytes)
    }
}

#[cfg(not(windows))]
fn dpapi_protect(_data: &[u8]) -> Result<Vec<u8>> {
    Err(DbError::File(
        "Windows login protection works on Windows only.".into(),
    ))
}

#[cfg(not(windows))]
fn dpapi_unprotect(_data: &[u8]) -> Result<Vec<u8>> {
    Err(DbError::File(
        "Windows login protection works on Windows only.".into(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Db;

    fn plain_db(dir: &Path) -> PathBuf {
        let path = dir.join("tinkerbell.db");
        let db = Db::open(&path).unwrap();
        db.meta_set("probe", "hello").unwrap();
        path
    }

    #[test]
    fn enable_locks_the_file_and_unlock_opens_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = plain_db(dir.path());
        let (_, recovery) = enable(&path, Mode::Password, Some("correct horse")).unwrap();
        assert_eq!(recovery.len(), 29);
        assert!(is_encrypted(&path));
        assert_eq!(status(&path).unwrap(), Protection::Password);
        assert!(matches!(Db::open(&path), Err(DbError::Locked)));
        let key = unlock(&path, Credential::Password("correct horse")).unwrap();
        let db = Db::open_keyed(&path, Some(&key)).unwrap();
        assert!(db.is_encrypted());
        assert_eq!(db.meta_get("probe").unwrap().as_deref(), Some("hello"));
    }

    #[test]
    fn wrong_password_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let path = plain_db(dir.path());
        enable(&path, Mode::Password, Some("correct horse")).unwrap();
        assert!(matches!(
            unlock(&path, Credential::Password("wrong horse!")),
            Err(DbError::WrongKey)
        ));
    }

    #[test]
    fn short_password_is_refused_and_nothing_changes() {
        let dir = tempfile::tempdir().unwrap();
        let path = plain_db(dir.path());
        assert!(enable(&path, Mode::Password, Some("short")).is_err());
        assert!(!is_encrypted(&path));
        assert!(!keys_path(&path).exists());
    }

    #[test]
    fn recovery_key_opens_even_typed_loosely() {
        let dir = tempfile::tempdir().unwrap();
        let path = plain_db(dir.path());
        let (_, recovery) = enable(&path, Mode::Password, Some("correct horse")).unwrap();
        let loose = recovery.to_lowercase().replace('-', " ");
        let key = unlock(&path, Credential::Recovery(&loose)).unwrap();
        assert!(Db::open_keyed(&path, Some(&key)).is_ok());
        assert!(matches!(
            unlock(&path, Credential::Recovery("AAAA-AAAA-AAAA-AAAA-AAAA-AAAA")),
            Err(DbError::WrongKey)
        ));
    }

    #[test]
    fn new_password_replaces_the_old_and_recovery_still_works() {
        let dir = tempfile::tempdir().unwrap();
        let path = plain_db(dir.path());
        let (_, recovery) = enable(&path, Mode::Password, Some("correct horse")).unwrap();
        let key = unlock(&path, Credential::Password("correct horse")).unwrap();
        set_mode(&path, &key, Mode::Password, Some("battery staple")).unwrap();
        assert!(unlock(&path, Credential::Password("correct horse")).is_err());
        assert!(unlock(&path, Credential::Password("battery staple")).is_ok());
        assert!(unlock(&path, Credential::Recovery(&recovery)).is_ok());
    }

    #[test]
    fn disable_gives_back_a_plain_database_with_the_data() {
        let dir = tempfile::tempdir().unwrap();
        let path = plain_db(dir.path());
        enable(&path, Mode::Password, Some("correct horse")).unwrap();
        let key = unlock(&path, Credential::Password("correct horse")).unwrap();
        disable(&path, &key).unwrap();
        assert!(!is_encrypted(&path));
        assert!(!keys_path(&path).exists());
        assert_eq!(status(&path).unwrap(), Protection::Off);
        let db = Db::open(&path).unwrap();
        assert_eq!(db.meta_get("probe").unwrap().as_deref(), Some("hello"));
    }

    #[test]
    fn backups_of_an_encrypted_database_stay_encrypted() {
        let dir = tempfile::tempdir().unwrap();
        let path = plain_db(dir.path());
        enable(&path, Mode::Password, Some("correct horse")).unwrap();
        let key = unlock(&path, Credential::Password("correct horse")).unwrap();
        let db = Db::open_keyed(&path, Some(&key)).unwrap();
        let copy = dir.path().join("copy.db");
        db.backup_to(&copy).unwrap();
        assert!(is_encrypted(&copy));
        let reopened = Db::open_keyed(&copy, Some(&key)).unwrap();
        assert_eq!(
            reopened.meta_get("probe").unwrap().as_deref(),
            Some("hello")
        );
    }

    #[test]
    fn plain_backups_are_removed_and_encrypted_ones_stay() {
        let dir = tempfile::tempdir().unwrap();
        let plain = plain_db(dir.path());
        let backups = dir.path().join("backups");
        std::fs::create_dir_all(&backups).unwrap();
        std::fs::copy(&plain, backups.join("tinkerbell-2026-11-20.db")).unwrap();
        std::fs::write(backups.join("notes.txt"), "keep").unwrap();
        enable(&plain, Mode::Password, Some("correct horse")).unwrap();
        std::fs::copy(&plain, backups.join("tinkerbell-2026-11-21.db")).unwrap();
        assert_eq!(remove_plain_backups(&backups), 1);
        assert!(backups.join("tinkerbell-2026-11-21.db").exists());
        assert!(backups.join("notes.txt").exists());
    }

    #[cfg(not(windows))]
    #[test]
    fn windows_login_mode_says_so_off_windows() {
        let dir = tempfile::tempdir().unwrap();
        let path = plain_db(dir.path());
        assert!(enable(&path, Mode::Windows, None).is_err());
        assert!(!is_encrypted(&path));
    }

    #[test]
    fn recovery_key_format() {
        let raw = new_recovery();
        assert_eq!(raw.len(), 24);
        assert_eq!(normalize_recovery(&format_recovery(&raw)), raw);
    }
}
