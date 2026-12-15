//! Sync file (SY2): the sync message (PF2) carried by one file in a folder the user picks, for example a synced cloud
//! folder. Opt-in: nothing happens until a file and a sync code are set. See `docs/phone-capture.md`, "Sync file".
//!
//! The file is JSON: `{"tinkerbell_sync":1,"sections":{"<device id>":{"counter":N,"nonce":hex,"data":hex}}}`.
//! Each device owns one section and rewrites only that one. A section is sealed (AES-256-GCM, key from the sync code
//! with PBKDF2-HMAC-SHA256, the device id and counter as associated data) and holds `{name, to: {partner: message}}`.
//! The sealing is plain WebCrypto on the phone, so `phone/syncfile.js` writes and reads the same bytes. The counter
//! goes up with every write: a section that comes back with a lower counter than we wrote was lost to the cloud app,
//! and the run writes it again (every run writes the full current message, so nothing needs repair logic).

use std::collections::BTreeMap;
use std::path::Path;

use aes_gcm::aead::{Aead, KeyInit, OsRng, Payload, rand_core::RngCore};
use aes_gcm::{Aes256Gcm, Nonce};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use crate::db::{Db, DbError, Result};
use crate::sync::SyncMessage;

pub const FILE_VERSION: u32 = 1;
const ITERATIONS: u32 = 100_000;
const SALT: &[u8] = b"tinkerbell-sync-file-v1";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Section {
    pub counter: u64,
    pub nonce: String,
    pub data: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SyncFile {
    pub tinkerbell_sync: u32,
    pub sections: BTreeMap<String, Section>,
}

/// What a section holds once opened: the writer's name and one message per partner it knows.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SectionBody {
    pub name: String,
    pub to: BTreeMap<String, SyncMessage>,
}

/// What a run did, in numbers the screens turn into plain words.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct FileReport {
    /// Devices whose newer section was read.
    pub read: usize,
    pub created: usize,
    pub updated: usize,
    pub deleted: usize,
    pub conflicts: usize,
    /// Sections that could not be opened (another sync code).
    pub unreadable: usize,
    /// Our last write was missing or older in the file; it was written again.
    pub rewritten: bool,
    /// Copies the cloud app made after a clash (`name (conflict).json`) that were merged in and removed.
    pub copies: usize,
    pub hint: bool,
}

fn hmac(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k = [0u8; 64];
    if key.len() > 64 {
        k[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let mut inner = Sha256::new();
    inner.update(k.map(|b| b ^ 0x36));
    inner.update(data);
    let mut outer = Sha256::new();
    outer.update(k.map(|b| b ^ 0x5c));
    outer.update(inner.finalize());
    outer.finalize().into()
}

/// PBKDF2-HMAC-SHA256, one 32-byte block, fixed salt (the phone derives the same key with WebCrypto).
pub fn derive_key(code: &str) -> [u8; 32] {
    let mut msg = SALT.to_vec();
    msg.extend_from_slice(&1u32.to_be_bytes());
    let mut u = hmac(code.as_bytes(), &msg);
    let mut out = u;
    for _ in 1..ITERATIONS {
        u = hmac(code.as_bytes(), &u);
        for (o, x) in out.iter_mut().zip(u) {
            *o ^= x;
        }
    }
    out
}

pub fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

pub fn unhex(s: &str) -> Option<Vec<u8>> {
    if s.len() & 1 == 1 || !s.is_ascii() {
        return None;
    }
    (0..s.len())
        .step_by(2)
        .map(|i| u8::from_str_radix(&s[i..i + 2], 16).ok())
        .collect()
}

fn aad(device: &str, counter: u64) -> Vec<u8> {
    format!("{device}|{counter}").into_bytes()
}

pub fn seal(key: &[u8; 32], device: &str, counter: u64, body: &SectionBody) -> Result<Section> {
    let mut nonce = [0u8; 12];
    OsRng.fill_bytes(&mut nonce);
    let plain = serde_json::to_vec(body).map_err(|e| DbError::File(e.to_string()))?;
    let aad = aad(device, counter);
    let data = Aes256Gcm::new(key.into())
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &plain,
                aad: &aad,
            },
        )
        .map_err(|_| DbError::File("could not seal the sync file".into()))?;
    Ok(Section {
        counter,
        nonce: hex(&nonce),
        data: hex(&data),
    })
}

/// `None` when the section does not open: another sync code, or a damaged file.
pub fn open(key: &[u8; 32], device: &str, s: &Section) -> Option<SectionBody> {
    let nonce = unhex(&s.nonce).filter(|n| n.len() == 12)?;
    let data = unhex(&s.data)?;
    let aad = aad(device, s.counter);
    let plain = Aes256Gcm::new(key.into())
        .decrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: &data,
                aad: &aad,
            },
        )
        .ok()?;
    serde_json::from_slice(&plain).ok()
}

pub fn parse(text: &str) -> Result<SyncFile> {
    if text.trim().is_empty() {
        return Ok(SyncFile {
            tinkerbell_sync: FILE_VERSION,
            ..Default::default()
        });
    }
    let f: SyncFile = serde_json::from_str(text)
        .map_err(|_| DbError::File("This is not a TinkerBell sync file.".into()))?;
    if f.tinkerbell_sync > FILE_VERSION {
        return Err(DbError::File(
            "This sync file is from a newer TinkerBell. Update this app.".into(),
        ));
    }
    Ok(f)
}

/// The newer section per device wins (a copy left by the cloud app can carry a newer one).
fn merge_files(into: &mut SyncFile, other: SyncFile) {
    for (dev, s) in other.sections {
        match into.sections.get(&dev) {
            Some(have) if have.counter >= s.counter => {}
            _ => {
                into.sections.insert(dev, s);
            }
        }
    }
}

/// Cloud apps keep both sides of a clash as `name (conflict ...).ext` next to the file.
fn conflict_copies(path: &Path) -> Vec<std::path::PathBuf> {
    let (Some(dir), Some(stem)) = (path.parent(), path.file_stem().and_then(|s| s.to_str())) else {
        return Vec::new();
    };
    let ext = path.extension().and_then(|s| s.to_str());
    let Ok(rd) = std::fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut out: Vec<_> = rd
        .flatten()
        .map(|e| e.path())
        .filter(|p| p != path && p.is_file())
        .filter(|p| p.extension().and_then(|s| s.to_str()) == ext)
        .filter(|p| {
            let n = p.file_stem().and_then(|s| s.to_str()).unwrap_or("");
            n.starts_with(stem) && n.len() > stem.len() && n.to_lowercase().contains("conflict")
        })
        .collect();
    out.sort();
    out
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct SyncFileSetting {
    pub path: String,
    pub code: String,
    pub last: Option<i64>,
}

impl Db {
    /// One round with the sync file: read what the other devices wrote, then write this device's section.
    /// Opt-in: the caller only runs it when the user set a file and a code.
    pub fn sync_file_run(&self, path: &Path, code: &str) -> Result<FileReport> {
        self.writable()?;
        if code.trim().is_empty() {
            return Err(DbError::File("Set a sync code first.".into()));
        }
        let me = self.sync_device_id()?;
        let key = derive_key(code);
        let mut report = FileReport::default();

        let mut file = match std::fs::read_to_string(path) {
            Ok(t) => parse(&t)?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => parse("")?,
            Err(e) => {
                return Err(DbError::File(format!(
                    "The sync file cannot be opened ({e}). If it is in a cloud folder, mark it as available offline in your cloud app."
                )));
            }
        };
        file.tinkerbell_sync = FILE_VERSION;
        let mut merged = Vec::new();
        for p in conflict_copies(path) {
            if let Some(other) = std::fs::read_to_string(&p)
                .ok()
                .and_then(|t| parse(&t).ok())
            {
                merge_files(&mut file, other);
                merged.push(p);
            }
        }

        let written: u64 = self
            .meta_get("sync_file_written")?
            .and_then(|v| v.parse().ok())
            .unwrap_or(0);
        let mine = file.sections.get(&me).map(|s| s.counter).unwrap_or(0);
        report.rewritten = written > 0 && mine < written;

        let mut partners = Vec::new();
        for (dev, s) in &file.sections {
            if dev == &me {
                continue;
            }
            let Some(p) = open(&key, dev, s) else {
                report.unreadable += 1;
                continue;
            };
            self.sync_note_partner(dev, &p.name)?;
            partners.push(dev.clone());
            let seen_key = format!("sync_file_seen:{dev}");
            let seen: u64 = self
                .meta_get(&seen_key)?
                .and_then(|v| v.parse().ok())
                .unwrap_or(0);
            if s.counter <= seen {
                continue;
            }
            report.read += 1;
            if let Some(msg) = p.to.get(&me) {
                let r = self.sync_receive(msg)?;
                report.created += r.created;
                report.updated += r.updated;
                report.deleted += r.deleted;
                report.conflicts += r.conflicts;
                report.hint |= r.hint;
            }
            self.meta_set(&seen_key, &s.counter.to_string())?;
        }

        let mut to = BTreeMap::new();
        for dev in &partners {
            self.sync_link_outbox(dev)?;
            to.insert(dev.clone(), self.sync_make(dev)?);
        }
        let counter = mine.max(written) + 1;
        let section = seal(
            &key,
            &me,
            counter,
            &SectionBody {
                name: self.sync_device_name()?,
                to,
            },
        )?;
        file.sections.insert(me, section);

        let text = serde_json::to_string_pretty(&file).map_err(|e| DbError::File(e.to_string()))?;
        let tmp = path.with_extension("tmp");
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, path)?;
        for p in merged {
            if std::fs::remove_file(&p).is_ok() {
                report.copies += 1;
            }
        }
        self.meta_set("sync_file_written", &counter.to_string())?;
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        self.meta_set("sync_file_last", &now.to_string())?;
        Ok(report)
    }

    /// The opt-in setting: file path and sync code, plus when the last run finished.
    pub fn sync_file_get(&self) -> Result<SyncFileSetting> {
        Ok(SyncFileSetting {
            path: self.meta_get("sync_file_path")?.unwrap_or_default(),
            code: self.meta_get("sync_file_code")?.unwrap_or_default(),
            last: self
                .meta_get("sync_file_last")?
                .and_then(|v| v.parse().ok()),
        })
    }

    /// An empty path turns the sync file off and forgets the code.
    pub fn sync_file_set(&self, path: &str, code: &str) -> Result<()> {
        self.writable()?;
        let off = path.trim().is_empty();
        self.meta_set("sync_file_path", path.trim())?;
        self.meta_set("sync_file_code", if off { "" } else { code })
    }
}
