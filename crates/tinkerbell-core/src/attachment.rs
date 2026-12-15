//! Content-addressed attachments. Only metadata is read by lists.
//!
//! A stable, random content key lives inside the database (envelope encryption).
//! Protecting the database protects that key; changing its SQLCipher key does not
//! invalidate retained backups. Files and thumbnails are always sealed, even when
//! database protection is off. Copy the whole data folder when moving a backup.
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

use chacha20poly1305::aead::{Aead, KeyInit, OsRng, rand_core::RngCore};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rusqlite::{OptionalExtension, params};
use serde::Serialize;
use sha2::{Digest, Sha256};

use crate::db::{Db, DbError, Result};

const MAGIC: &[u8; 5] = b"TBAT1";
const CHUNK: usize = 1024 * 1024;
const RETAIN: i64 = 14 * 86400;

#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct Attachment {
    pub uid: String,
    pub entry_id: i64,
    pub name: String,
    pub media_type: String,
    pub size: i64,
    pub sha256: String,
    pub origin_device: String,
    pub added_at: i64,
    pub deleted_at: Option<i64>,
}

fn map(r: &rusqlite::Row<'_>) -> rusqlite::Result<Attachment> {
    Ok(Attachment {
        uid: r.get(0)?,
        entry_id: r.get(1)?,
        name: r.get(2)?,
        media_type: r.get(3)?,
        size: r.get(4)?,
        sha256: r.get(5)?,
        origin_device: r.get(6)?,
        added_at: r.get(7)?,
        deleted_at: r.get(8)?,
    })
}
const COLS: &str = "uid,entry_id,name,media_type,size,sha256,origin_device,added_at,deleted_at";
fn failure() -> DbError {
    DbError::File(
        "The attachment is incomplete or damaged. Restore it from a copy of the data folder."
            .into(),
    )
}
fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}
pub fn new_token() -> String {
    let mut b = [0u8; 16];
    OsRng.fill_bytes(&mut b);
    hex(&b)
}
fn valid_hash(hash: &str) -> bool {
    hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Removes path components and control characters from untrusted file names.
pub fn safe_name(name: &str) -> String {
    let name = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = name
        .chars()
        .filter(|c| !c.is_control() && !"<>:\"|?*".contains(*c))
        .collect();
    let clean = clean.trim_matches([' ', '.']);
    let mut name = if clean.is_empty() {
        "attachment".into()
    } else {
        clean.to_string()
    };
    if name.chars().count() > 180 {
        let ext = name
            .rsplit_once('.')
            .map(|(_, e)| e)
            .filter(|e| e.len() <= 16)
            .map(str::to_string);
        name = name.chars().take(160).collect();
        if let Some(ext) = ext {
            name.push('.');
            name.push_str(&ext);
        }
    }
    let stem = name.split('.').next().unwrap_or("").to_ascii_uppercase();
    if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CLOCK$")
        || (stem.len() == 4
            && (stem.starts_with("COM") || stem.starts_with("LPT"))
            && matches!(stem.as_bytes()[3], b'1'..=b'9'))
    {
        name.insert(0, '_');
    }
    name
}

impl Db {
    pub fn add_attachment_files(
        &self,
        data: &Path,
        id: i64,
        paths: &[PathBuf],
    ) -> Result<Vec<Attachment>> {
        self.writable()?;
        // Persist the content key before a batch savepoint: an orphan from a
        // rolled-back metadata batch must never be reused under a different key.
        self.attachment_key()?;
        let tx = self.atomic()?;
        let rows = paths
            .iter()
            .map(|p| self.add_attachment_file(data, id, p))
            .collect::<Result<Vec<_>>>()?;
        tx.commit()?;
        Ok(rows)
    }
    pub fn attachments(&self, entry_id: i64) -> Result<Vec<Attachment>> {
        self.get_entry(entry_id)?;
        let mut q=self.conn.prepare(&format!("SELECT {COLS} FROM attachment WHERE entry_id=?1 AND deleted_at IS NULL ORDER BY added_at,uid"))?;
        Ok(q.query_map([entry_id], map)?
            .collect::<std::result::Result<_, _>>()?)
    }
    pub fn attachment(&self, uid: &str) -> Result<Attachment> {
        self.conn
            .query_row(
                &format!("SELECT {COLS} FROM attachment WHERE uid=?1"),
                [uid],
                map,
            )
            .optional()?
            .ok_or(DbError::NotFound)
    }
    pub fn attachment_counts(&self) -> Result<std::collections::HashMap<i64, i64>> {
        let mut q = self.conn.prepare(
            "SELECT entry_id,count(*) FROM attachment WHERE deleted_at IS NULL GROUP BY entry_id",
        )?;
        Ok(q.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?
            .collect::<std::result::Result<_, _>>()?)
    }
    pub fn attachment_count(&self, entry_id: i64) -> Result<i64> {
        Ok(self.conn.query_row(
            "SELECT count(*) FROM attachment WHERE entry_id=?1 AND deleted_at IS NULL",
            [entry_id],
            |r| r.get(0),
        )?)
    }
    pub fn remove_attachment(&self, uid: &str) -> Result<()> {
        self.writable()?;
        let a = self.attachment(uid)?;
        if self.get_entry(a.entry_id)?.deleted_at.is_some() {
            return Err(DbError::NotFound);
        }
        let tx = self.atomic()?;
        if self.conn.execute(
            "UPDATE attachment SET deleted_at=?2 WHERE uid=?1 AND deleted_at IS NULL",
            params![uid, self.now()],
        )? > 0
        {
            self.log(a.entry_id, "attachment", Some(&a.name), None)?;
            self.touch(a.entry_id)?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn restore_attachment(&self, uid: &str) -> Result<()> {
        self.writable()?;
        let a = self.attachment(uid)?;
        let tx = self.atomic()?;
        if self.conn.execute(
            "UPDATE attachment SET deleted_at=NULL WHERE uid=?1 AND deleted_at IS NOT NULL",
            [uid],
        )? > 0
        {
            self.log(a.entry_id, "attachment", None, Some(&a.name))?;
            self.touch(a.entry_id)?;
        }
        tx.commit()?;
        Ok(())
    }
    fn attachment_device_id(&self) -> Result<String> {
        if let Some(id) = self.meta_get("device_id")? {
            return Ok(id);
        }
        let id = crate::db::new_uuid_v4();
        self.meta_set("device_id", &id)?;
        Ok(id)
    }
    fn attachment_key(&self) -> Result<[u8; 32]> {
        let s = match self.meta_get("attachment_key")? {
            Some(s) => s,
            None => {
                self.writable()?;
                let mut key = [0u8; 32];
                OsRng.fill_bytes(&mut key);
                let s = hex(&key);
                self.meta_set("attachment_key", &s)?;
                s
            }
        };
        if !valid_hash(&s) {
            return Err(failure());
        }
        let mut key = [0u8; 32];
        for (i, b) in key.iter_mut().enumerate() {
            *b = u8::from_str_radix(&s[i * 2..i * 2 + 2], 16).map_err(|_| failure())?;
        }
        Ok(key)
    }
    /// Storage is scoped by database ID: independent databases never share content keys.
    fn attachment_root(&self, data: &Path, kind: &str) -> Result<PathBuf> {
        let id = self.database_id()?.ok_or(DbError::ReadOnly)?;
        if id.is_empty() || !id.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-') {
            return Err(failure());
        }
        let key_id = hex(&Sha256::digest(self.attachment_key()?));
        Ok(data.join(kind).join(id).join(&key_id[..16]))
    }
    pub fn add_attachment(
        &self,
        data: &Path,
        entry_id: i64,
        name: &str,
        media_type: &str,
        input: impl Read,
    ) -> Result<Attachment> {
        self.writable()?;
        if self.get_entry(entry_id)?.deleted_at.is_some() {
            return Err(DbError::NotFound);
        }
        let key = self.attachment_key()?;
        let root = self.attachment_root(data, "attachments")?;
        std::fs::create_dir_all(&root)?;
        let staging = root.join(format!(".{}.part", new_token()));
        let result = (|| {
            let file = private_file(&staging)?;
            let (hash, size) = seal(input, file, &key)?;
            std::fs::OpenOptions::new()
                .write(true)
                .open(&staging)?
                .sync_all()?;
            let target = root.join(&hash);
            // Publish without ever overwriting another complete copy.
            if !target.exists() {
                std::fs::hard_link(&staging, &target)?;
                #[cfg(unix)]
                std::fs::File::open(&root)?.sync_all()?;
            }
            let a = Attachment {
                uid: new_token(),
                entry_id,
                name: safe_name(name),
                media_type: media_type.into(),
                size,
                sha256: hash,
                origin_device: self.attachment_device_id()?,
                added_at: self.now(),
                deleted_at: None,
            };
            let tx = self.atomic()?;
            self.conn.execute("INSERT INTO attachment (uid,entry_id,name,media_type,size,sha256,origin_device,added_at) VALUES (?1,?2,?3,?4,?5,?6,?7,?8)",
                params![a.uid,a.entry_id,a.name,a.media_type,a.size,a.sha256,a.origin_device,a.added_at])?;
            self.log(entry_id, "attachment", None, Some(&a.name))?;
            self.touch(entry_id)?;
            tx.commit()?;
            Ok(a)
        })();
        let _ = std::fs::remove_file(staging);
        result
    }
    pub fn add_attachment_file(
        &self,
        data: &Path,
        entry_id: i64,
        path: &Path,
    ) -> Result<Attachment> {
        let name = path
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("attachment");
        self.add_attachment(
            data,
            entry_id,
            name,
            media_type(name),
            std::fs::File::open(path)?,
        )
    }
    /// Decrypt only on an explicit Open, Open with or Share, into app-owned temporary storage.
    pub fn materialize_attachment(&self, data: &Path, uid: &str) -> Result<PathBuf> {
        let a = self.attachment(uid)?;
        if a.deleted_at.is_some() {
            return Err(DbError::NotFound);
        }
        let dir = data.join("tmp").join(new_token());
        std::fs::create_dir_all(&dir)?;
        let path = dir.join(safe_name(&a.name));
        let result = (|| {
            let out = private_file(&path)?;
            self.read_attachment(data, &a, out)?;
            Ok(path)
        })();
        if result.is_err() {
            let _ = std::fs::remove_dir_all(dir);
        }
        result
    }
    fn read_attachment(&self, data: &Path, a: &Attachment, out: impl Write) -> Result<()> {
        if !valid_hash(&a.sha256) {
            return Err(failure());
        }
        let path = self.attachment_root(data, "attachments")?.join(&a.sha256);
        let (hash, size) = unseal(std::fs::File::open(path)?, out, &self.attachment_key()?)?;
        if hash != a.sha256 || size != a.size {
            return Err(failure());
        }
        Ok(())
    }
    /// Bounded transport read. Authenticate only intersecting sealed blocks; the receiver
    /// verifies the complete SHA-256 before publication. Skipped blocks need no plaintext copy.
    pub fn attachment_range(
        &self,
        data: &Path,
        uid: &str,
        offset: u64,
        limit: usize,
    ) -> Result<Vec<u8>> {
        let a = self.attachment(uid)?;
        if a.size < 0
            || offset > a.size as u64
            || limit > crate::wifi::CHUNK
            || !valid_hash(&a.sha256)
        {
            return Err(failure());
        }
        let mut input =
            std::fs::File::open(self.attachment_root(data, "attachments")?.join(&a.sha256))?;
        let mut magic = [0; 5];
        input.read_exact(&mut magic)?;
        if &magic != MAGIC {
            return Err(failure());
        }
        let mut prefix = [0; 16];
        input.read_exact(&mut prefix)?;
        let cipher = XChaCha20Poly1305::new((&self.attachment_key()?).into());
        let mut out = Vec::new();
        let mut position = 0u64;
        let mut index = 0;
        let wanted = limit.min((a.size as u64 - offset) as usize);
        while out.len() < wanted {
            let mut len = [0; 4];
            input.read_exact(&mut len)?;
            let len = u32::from_le_bytes(len) as usize;
            if !(17..=CHUNK + 16).contains(&len) {
                return Err(failure());
            }
            let plain_len = (len - 16) as u64;
            if position + plain_len > a.size as u64 {
                return Err(failure());
            }
            if position + plain_len <= offset {
                input.seek(SeekFrom::Current(len as i64))?;
            } else {
                let mut ct = vec![0; len];
                input.read_exact(&mut ct)?;
                let bytes = cipher
                    .decrypt(XNonce::from_slice(&nonce(&prefix, index)), ct.as_slice())
                    .map_err(|_| failure())?;
                let skip = offset.saturating_sub(position) as usize;
                let take = (wanted - out.len()).min(bytes.len() - skip);
                out.extend_from_slice(&bytes[skip..skip + take]);
            }
            position += plain_len;
            index += 1;
        }
        Ok(out)
    }
    /// Lazy, bounded image decoding. Thumbnails are sealed with the same stable content key.
    pub fn attachment_preview(&self, data: &Path, uid: &str) -> Result<Vec<u8>> {
        let a = self.attachment(uid)?;
        if a.deleted_at.is_some() || !a.media_type.starts_with("image/") {
            return Err(DbError::NotFound);
        }
        if !valid_hash(&a.sha256) {
            return Err(failure());
        }
        let root = self.attachment_root(data, "thumbs")?;
        let path = root.join(&a.sha256);
        let key = self.attachment_key()?;
        if path.exists() {
            let mut out = Vec::new();
            unseal(std::fs::File::open(path)?, &mut out, &key)?;
            return Ok(out);
        }
        // Decode from a temporary file, so a large original is never copied into UI memory.
        let temp = self.materialize_attachment(data, uid)?;
        let result = (|| {
            let mut reader = image::ImageReader::open(&temp)?.with_guessed_format()?;
            let mut limits = image::Limits::default();
            limits.max_alloc = Some(128 * 1024 * 1024);
            limits.max_image_width = Some(16000);
            limits.max_image_height = Some(16000);
            reader.limits(limits);
            let img = reader
                .decode()
                .map_err(|_| {
                    DbError::File("This image cannot be previewed. Use Open instead.".into())
                })?
                .thumbnail(360, 240);
            let mut png = std::io::Cursor::new(Vec::new());
            img.write_to(&mut png, image::ImageFormat::Png)
                .map_err(|_| failure())?;
            let bytes = png.into_inner();
            std::fs::create_dir_all(&root)?;
            let staging = root.join(format!(".{}.part", new_token()));
            let result = (|| {
                seal(bytes.as_slice(), private_file(&staging)?, &key)?;
                if !path.exists() {
                    std::fs::hard_link(&staging, &path)?;
                }
                Ok(bytes)
            })();
            let _ = std::fs::remove_file(staging);
            result
        })();
        if let Some(dir) = temp.parent() {
            let _ = std::fs::remove_dir_all(dir);
        }
        result
    }
    /// Retain detached files for at least 14 days. Soft-deleted tasks still own their files.
    /// Backups keep metadata and the stable content key; the live store supplies retained bytes.
    pub fn prune_attachments(&self, data: &Path) -> Result<usize> {
        self.writable()?;
        let root = self.attachment_root(data, "attachments")?;
        if !root.exists() {
            return Ok(0);
        }
        let mut removed = 0;
        for file in std::fs::read_dir(&root)? {
            let file = file?;
            let hash = file.file_name().to_string_lossy().into_owned();
            if !valid_hash(&hash) {
                continue;
            }
            let (active,last):(i64,Option<i64>)=self.conn.query_row("SELECT count(CASE WHEN deleted_at IS NULL THEN 1 END),max(deleted_at) FROM attachment WHERE sha256=?1",[&hash],|r|Ok((r.get(0)?,r.get(1)?)))?;
            if active > 0 {
                continue;
            }
            let modified = file
                .metadata()?
                .modified()?
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs() as i64)
                .unwrap_or(self.now());
            if last.unwrap_or(modified) > self.now() - RETAIN {
                continue;
            }
            std::fs::remove_file(file.path())?;
            let _ = std::fs::remove_file(self.attachment_root(data, "thumbs")?.join(&hash));
            // Keep tombstones for sync and give a useful missing-file error on late Undo.
            removed += 1;
        }
        Ok(removed)
    }
}

/// Startup and process exit: only our temporary folder is removed.
pub fn clear_temporary(data: &Path) -> Result<()> {
    let path = data.join("tmp");
    match std::fs::remove_dir_all(path) {
        Ok(()) => Ok(()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e.into()),
    }
}
fn private_file(path: &Path) -> Result<std::fs::File> {
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    Ok(options.open(path)?)
}
fn nonce(prefix: &[u8; 16], index: u64) -> [u8; 24] {
    let mut n = [0; 24];
    n[..16].copy_from_slice(prefix);
    n[16..].copy_from_slice(&index.to_le_bytes());
    n
}
fn seal(mut input: impl Read, mut out: impl Write, key: &[u8; 32]) -> Result<(String, i64)> {
    let cipher = XChaCha20Poly1305::new(key.into());
    let mut prefix = [0; 16];
    OsRng.fill_bytes(&mut prefix);
    out.write_all(MAGIC)?;
    out.write_all(&prefix)?;
    let mut hash = Sha256::new();
    let mut size = 0;
    let mut index = 0;
    let mut buf = vec![0; CHUNK];
    loop {
        let n = input.read(&mut buf)?;
        let ct = cipher
            .encrypt(XNonce::from_slice(&nonce(&prefix, index)), &buf[..n])
            .map_err(|_| failure())?;
        out.write_all(&(ct.len() as u32).to_le_bytes())?;
        out.write_all(&ct)?;
        hash.update(&buf[..n]);
        size += n as i64;
        index += 1;
        if n == 0 {
            break;
        }
    }
    out.flush()?;
    Ok((hex(&hash.finalize()), size))
}
fn unseal(mut input: impl Read, mut out: impl Write, key: &[u8; 32]) -> Result<(String, i64)> {
    let mut magic = [0; 5];
    input.read_exact(&mut magic)?;
    if &magic != MAGIC {
        return Err(failure());
    }
    let mut prefix = [0; 16];
    input.read_exact(&mut prefix)?;
    let cipher = XChaCha20Poly1305::new(key.into());
    let mut hash = Sha256::new();
    let mut size = 0;
    let mut index = 0;
    loop {
        let mut len = [0; 4];
        input.read_exact(&mut len)?;
        let len = u32::from_le_bytes(len) as usize;
        if !(16..=CHUNK + 16).contains(&len) {
            return Err(failure());
        }
        let mut ct = vec![0; len];
        input.read_exact(&mut ct)?;
        let bytes = cipher
            .decrypt(XNonce::from_slice(&nonce(&prefix, index)), ct.as_slice())
            .map_err(|_| failure())?;
        index += 1;
        if bytes.is_empty() {
            let mut tail = [0];
            if input.read(&mut tail)? != 0 {
                return Err(failure());
            }
            break;
        }
        hash.update(&bytes);
        size += bytes.len() as i64;
        out.write_all(&bytes)?;
    }
    out.flush()?;
    Ok((hex(&hash.finalize()), size))
}
pub fn media_type(name: &str) -> &'static str {
    match name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "pdf" => "application/pdf",
        _ => "application/octet-stream",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::api::dispatch;
    use crate::browse::{List, Sort};
    use crate::crypt::{self, Credential, Mode};
    use serde_json::json;

    fn setup() -> (tempfile::TempDir, Db, i64) {
        let dir = tempfile::tempdir().unwrap();
        let db = Db::open(&dir.path().join("task.db")).unwrap();
        let id = db.create_entry("Read the guide", "test").unwrap();
        (dir, db, id)
    }
    fn add(db: &Db, dir: &Path, id: i64, name: &str, bytes: &[u8]) -> Attachment {
        db.add_attachment(dir, id, name, media_type(name), bytes)
            .unwrap()
    }
    #[test]
    fn deduplicated_streams_keep_independent_links_and_list_counts() {
        let (dir, db, id) = setup();
        let other = db.create_entry("Keep a copy", "test").unwrap();
        let bytes = vec![42u8; CHUNK * 2 + 37];
        let a = add(&db, dir.path(), id, "guide.pdf", &bytes);
        let b = add(&db, dir.path(), other, "copy.pdf", &bytes);
        assert_ne!(a.uid, b.uid);
        assert_eq!(a.sha256, b.sha256);
        let root = db.attachment_root(dir.path(), "attachments").unwrap();
        assert_eq!(std::fs::read_dir(root).unwrap().count(), 1);
        let path = db.materialize_attachment(dir.path(), &a.uid).unwrap();
        assert_eq!(std::fs::read(path).unwrap(), bytes);
        let rows = db.browse(List::All, "", Sort::Created, &[]).unwrap();
        assert!(rows.iter().all(|r| r.attachment_count == 1));
        dispatch(&db, "remove_attachment", json!({"uid":a.uid})).unwrap();
        assert_eq!(db.attachment_count(id).unwrap(), 0);
        assert_eq!(db.attachment_count(other).unwrap(), 1);
        dispatch(&db, "restore_attachment", json!({"uid":a.uid})).unwrap();
        assert_eq!(
            dispatch(&db, "attachments", json!({"id":id}))
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }
    #[test]
    fn damaged_truncated_or_reordered_streams_never_open() {
        let (dir, db, id) = setup();
        let bytes = vec![5u8; CHUNK + 100];
        let a = add(&db, dir.path(), id, "note.bin", &bytes);
        let path = db
            .attachment_root(dir.path(), "attachments")
            .unwrap()
            .join(&a.sha256);
        let original = std::fs::read(&path).unwrap();
        for n in [0, 5, 21, original.len() - 1, original.len() - 20] {
            std::fs::write(&path, &original[..n]).unwrap();
            assert!(db.materialize_attachment(dir.path(), &a.uid).is_err());
        }
        let mut bad = original.clone();
        bad[32] ^= 1;
        std::fs::write(&path, &bad).unwrap();
        assert!(db.materialize_attachment(dir.path(), &a.uid).is_err());
        let mut bad = original.clone();
        bad.extend_from_slice(b"extra");
        std::fs::write(&path, &bad).unwrap();
        assert!(db.materialize_attachment(dir.path(), &a.uid).is_err());
        std::fs::write(&path, &original).unwrap();
        assert!(db.materialize_attachment(dir.path(), &a.uid).is_ok());
        clear_temporary(dir.path()).unwrap();
        assert!(!dir.path().join("tmp").exists());
    }
    #[test]
    fn empty_files_and_untrusted_names_work_without_path_traversal() {
        let (dir, db, id) = setup();
        let a = add(&db, dir.path(), id, "../../tiny.txt", b"");
        assert_eq!(a.name, "tiny.txt");
        assert_eq!(a.size, 0);
        let path = db.materialize_attachment(dir.path(), &a.uid).unwrap();
        assert!(path.starts_with(dir.path().join("tmp")));
        assert_eq!(std::fs::read(path).unwrap(), b"");
        assert_eq!(safe_name("C:\\folder\\file.txt"), "file.txt");
        assert_eq!(safe_name("..."), "attachment");
        db.conn
            .execute(
                "UPDATE attachment SET sha256='../escape' WHERE uid=?1",
                [a.uid],
            )
            .unwrap();
        let a = db.attachments(id).unwrap().pop().unwrap();
        assert!(db.materialize_attachment(dir.path(), &a.uid).is_err());
    }
    #[test]
    fn failed_batch_publishes_no_metadata_and_retry_reuses_the_content_key() {
        let (dir, db, id) = setup();
        let good = dir.path().join("readme.txt");
        std::fs::write(&good, b"hello").unwrap();
        assert!(
            db.add_attachment_files(dir.path(), id, &[good, dir.path().join("absent")])
                .is_err()
        );
        assert!(db.attachments(id).unwrap().is_empty());
        // The orphan is sealed; a retry must not reuse it under a new key.
        let a = add(&db, dir.path(), id, "retry.txt", b"hello");
        assert_eq!(
            std::fs::read(db.materialize_attachment(dir.path(), &a.uid).unwrap()).unwrap(),
            b"hello"
        );
    }
    #[test]
    fn retention_waits_for_last_link_and_preserves_deleted_tasks() {
        let (dir, mut db, id) = setup();
        db.set_clock(|| 2_000_000_000);
        let other = db.create_entry("Second copy", "test").unwrap();
        let a = add(&db, dir.path(), id, "note.txt", b"retained");
        let b = add(&db, dir.path(), other, "note.txt", b"retained");
        db.remove_attachment(&a.uid).unwrap();
        db.set_clock(|| 2_000_000_000 + RETAIN + 1);
        assert_eq!(db.prune_attachments(dir.path()).unwrap(), 0);
        db.delete_entry(other).unwrap();
        assert_eq!(db.prune_attachments(dir.path()).unwrap(), 0);
        db.restore_entry(other).unwrap();
        db.remove_attachment(&b.uid).unwrap();
        db.set_clock(|| 2_000_000_000 + RETAIN * 2);
        assert_eq!(db.prune_attachments(dir.path()).unwrap(), 0);
        db.set_clock(|| 2_000_000_000 + RETAIN * 2 + 2);
        assert_eq!(db.prune_attachments(dir.path()).unwrap(), 1);
    }
    #[test]
    fn thumbnails_are_lazy_bounded_and_sealed() {
        let (dir, db, id) = setup();
        let img = image::RgbImage::new(720, 480);
        let mut bytes = std::io::Cursor::new(Vec::new());
        img.write_to(&mut bytes, image::ImageFormat::Png).unwrap();
        let a = add(&db, dir.path(), id, "photo.png", &bytes.into_inner());
        let root = db.attachment_root(dir.path(), "thumbs").unwrap();
        assert!(!root.exists());
        let png = db.attachment_preview(dir.path(), &a.uid).unwrap();
        let thumb = image::load_from_memory(&png).unwrap();
        assert_eq!((thumb.width(), thumb.height()), (360, 240));
        let sealed = std::fs::read(root.join(&a.sha256)).unwrap();
        assert!(sealed.starts_with(MAGIC));
        assert_eq!(db.attachment_preview(dir.path(), &a.uid).unwrap(), png);
        assert_eq!(
            std::fs::read_dir(dir.path().join("tmp")).unwrap().count(),
            0
        );
    }
    #[test]
    fn protection_changes_and_old_backups_keep_content_readable() {
        let (dir, db, id) = setup();
        let path = dir.path().join("task.db");
        let a = add(
            &db,
            dir.path(),
            id,
            "guide.txt",
            b"keep across protection changes",
        );
        let plain = dir.path().join("before.db");
        db.backup_to(&plain).unwrap();
        drop(db);
        let (key, _) = crypt::enable(&path, Mode::Password, Some("example password")).unwrap();
        let db = Db::open_keyed(&path, Some(&key)).unwrap();
        let protected = dir.path().join("protected.db");
        db.backup_to(&protected).unwrap();
        std::fs::copy(crypt::keys_path(&path), crypt::keys_path(&protected)).unwrap();
        drop(db);
        crypt::disable(&path, &key).unwrap();
        crypt::enable(&path, Mode::Password, Some("different password")).unwrap();
        let k = crypt::unlock(&protected, Credential::Password("example password")).unwrap();
        for old in [
            Db::open(&plain).unwrap(),
            Db::open_keyed(&protected, Some(&k)).unwrap(),
        ] {
            let p = old.materialize_attachment(dir.path(), &a.uid).unwrap();
            assert_eq!(std::fs::read(p).unwrap(), b"keep across protection changes");
        }
    }
    #[test]
    fn separate_databases_do_not_share_content_or_keys() {
        let (dir, a, id) = setup();
        let b = Db::open(&dir.path().join("other.db")).unwrap();
        let other = b.create_entry("Other", "test").unwrap();
        let x = add(&a, dir.path(), id, "note.txt", b"same");
        let y = add(&b, dir.path(), other, "note.txt", b"same");
        let xa = a.attachment_root(dir.path(), "attachments").unwrap();
        let yb = b.attachment_root(dir.path(), "attachments").unwrap();
        assert_ne!(xa, yb);
        assert_ne!(a.attachment_key().unwrap(), b.attachment_key().unwrap());
        assert_eq!(x.sha256, y.sha256);
    }
}
