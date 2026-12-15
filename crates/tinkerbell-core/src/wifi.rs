//! SY1: authenticated local transport. No sockets or UI in the core. The pairing secret is
//! random, not a password. Directional HKDF keys, authenticated routing and durable counters
//! make frames useless to other partners and reject replays across restarts.
use crate::{
    Db, DbError,
    db::Result,
    sync::SyncMessage,
    sync_file::{hex, unhex},
};
use chacha20poly1305::{
    XChaCha20Poly1305, XNonce,
    aead::{Aead, KeyInit, OsRng, Payload, rand_core::RngCore},
};
use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{collections::BTreeMap, io::Read, path::Path};

pub const CHUNK: usize = 192 * 1024;
pub const MAX_FRAME: usize = CHUNK * 4;
pub const SERVICE: &str = "_tinkerbell._tcp.local.";
const MAX_COUNTER: u64 = 9_007_199_254_740_991; // JS safe integer
fn fail(s: &str) -> DbError {
    DbError::File(s.into())
}
pub fn random_secret() -> String {
    let mut b = [0; 32];
    OsRng.fill_bytes(&mut b);
    hex(&b)
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Frame {
    pub v: u8,
    pub from: String,
    pub to: String,
    pub counter: u64,
    pub nonce: String,
    pub data: String,
}
fn aad(f: &Frame) -> String {
    format!("tb-wifi-v1|{}|{}|{}", f.from, f.to, f.counter)
}
fn key(secret: &str, from: &str, to: &str) -> Result<[u8; 32]> {
    let secret = unhex(secret)
        .filter(|b| b.len() == 32)
        .ok_or_else(|| fail("Invalid pairing key."))?;
    let mut k = [0; 32];
    Hkdf::<Sha256>::new(Some(b"tinkerbell-wifi-v1"), &secret)
        .expand(format!("{from}|{to}").as_bytes(), &mut k)
        .map_err(|_| fail("Invalid pairing key."))?;
    Ok(k)
}
pub fn seal(secret: &str, from: &str, to: &str, counter: u64, body: &Value) -> Result<Frame> {
    if counter == 0 || counter > MAX_COUNTER {
        return Err(fail("Pair again: the sync counter is exhausted."));
    }
    let mut n = [0; 24];
    OsRng.fill_bytes(&mut n);
    let mut f = Frame {
        v: 1,
        from: from.into(),
        to: to.into(),
        counter,
        nonce: hex(&n),
        data: String::new(),
    };
    let plain = serde_json::to_vec(body).map_err(|_| fail("Invalid Wi-Fi message."))?;
    f.data = hex(&XChaCha20Poly1305::new((&key(secret, from, to)?).into())
        .encrypt(
            XNonce::from_slice(&n),
            Payload {
                msg: &plain,
                aad: aad(&f).as_bytes(),
            },
        )
        .map_err(|_| fail("Could not seal Wi-Fi message."))?);
    Ok(f)
}
pub fn open(secret: &str, f: &Frame, from: &str, to: &str, seen: u64) -> Result<Value> {
    if f.v != 1 || f.from != from || f.to != to || f.counter <= seen || f.counter > MAX_COUNTER {
        return Err(fail("Pairing is no longer valid. Pair again."));
    }
    let n = unhex(&f.nonce)
        .filter(|n| n.len() == 24)
        .ok_or_else(|| fail("Invalid Wi-Fi message."))?;
    let data = unhex(&f.data).ok_or_else(|| fail("Invalid Wi-Fi message."))?;
    let plain = XChaCha20Poly1305::new((&key(secret, from, to)?).into())
        .decrypt(
            XNonce::from_slice(&n),
            Payload {
                msg: &data,
                aad: aad(f).as_bytes(),
            },
        )
        .map_err(|_| fail("Wi-Fi message could not be authenticated."))?;
    serde_json::from_slice(&plain).map_err(|_| fail("Invalid Wi-Fi message."))
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Peer {
    pub secret: String,
    pub name: String,
    pub sent: u64,
    pub received: u64,
}
#[derive(Clone, Serialize, Deserialize)]
pub struct Pending {
    pub secret: String,
    pub expires: i64,
}
#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Config {
    pub enabled: bool,
    pub peers: BTreeMap<String, Peer>,
    pub pending: Option<Pending>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct FileMeta {
    pub uid: String,
    pub entry: String,
    pub name: String,
    pub media_type: String,
    pub size: i64,
    pub sha256: String,
    pub origin_device: String,
    pub added_at: i64,
    pub deleted_at: Option<i64>,
}
fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 80 && id.bytes().all(|c| c.is_ascii_alphanumeric() || c == b'-')
}
fn parse<T: serde::de::DeserializeOwned>(v: Value) -> Result<T> {
    serde_json::from_value(v).map_err(|_| fail("Invalid Wi-Fi message."))
}

impl Db {
    pub fn wifi_config(&self) -> Result<Config> {
        match self.meta_get("wifi_config")? {
            Some(s) => serde_json::from_str(&s).map_err(|_| {
                fail("Wi-Fi settings cannot be read. Turn Wi-Fi sync off and pair again.")
            }),
            None => Ok(Config::default()),
        }
    }
    pub fn wifi_save(&self, c: &Config) -> Result<()> {
        self.writable()?;
        self.meta_set(
            "wifi_config",
            &serde_json::to_string(c).map_err(|_| fail("Could not save Wi-Fi settings."))?,
        )
    }
    pub fn wifi_enable(&self, on: bool) -> Result<()> {
        let mut c = if on {
            self.wifi_config()?
        } else {
            Config::default()
        };
        c.enabled = on;
        if !on {
            c.peers.clear();
            c.pending = None;
        }
        self.wifi_save(&c)
    }
    pub fn wifi_pair_code(&self) -> Result<String> {
        let mut c = self.wifi_config()?;
        if !c.enabled {
            return Err(fail("Turn Wi-Fi sync on first."));
        }
        let secret = random_secret();
        c.pending = Some(Pending {
            secret: secret.clone(),
            expires: self.now() + 300,
        });
        self.wifi_save(&c)?;
        Ok(secret)
    }
    pub fn wifi_manifest(&self, partner: &str) -> Result<Vec<FileMeta>> {
        let mut out = Vec::new();
        for id in self.sync_linked_ids()? {
            if !self.sync_is_linked(partner, id)? {
                continue;
            }
            let uid = self.sync_entry_uid(id)?;
            let mut stmt = self
                .conn
                .prepare("SELECT uid FROM attachment WHERE entry_id=?1")?;
            let ids = stmt
                .query_map([id], |r| r.get::<_, String>(0))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            for id in ids {
                let a = self.attachment(&id)?;
                out.push(FileMeta {
                    uid: a.uid,
                    entry: uid.clone(),
                    name: a.name,
                    media_type: a.media_type,
                    size: a.size,
                    sha256: a.sha256,
                    origin_device: a.origin_device,
                    added_at: a.added_at,
                    deleted_at: a.deleted_at,
                });
            }
        }
        Ok(out)
    }
    fn wifi_linked_file(&self, partner: &str, m: &FileMeta) -> Result<i64> {
        if !valid_id(&m.uid)
            || m.sha256.len() != 64
            || !m.sha256.bytes().all(|c| c.is_ascii_hexdigit())
            || m.size < 0
            || m.name.len() > 512
            || m.media_type.len() > 256
        {
            return Err(fail("Invalid attachment metadata."));
        }
        let id = self.sync_entry_id(&m.entry)?.ok_or(DbError::NotFound)?;
        if !self.sync_is_linked(partner, id)? {
            return Err(DbError::NotFound);
        }
        if let Ok(a) = self.attachment(&m.uid)
            && (a.entry_id != id || a.sha256 != m.sha256 || a.size != m.size)
        {
            return Err(fail("Attachment identity does not match."));
        }
        Ok(id)
    }
    fn wifi_body(&self, partner: &str, b: &Value, data: &Path) -> Result<Value> {
        match b["op"].as_str().unwrap_or("") {
            "ping" => Ok(json!({"request":self.meta_get("wifi_request")?.unwrap_or_default()})),
            "pair" => {
                self.sync_note_peer(partner, b["name"].as_str().unwrap_or("Phone"))?;
                Ok(json!({"paired":true,"name":self.sync_device_name()?}))
            }
            "sync" => {
                let msg: SyncMessage = parse(b["message"].clone())?;
                if msg.device != partner {
                    return Err(fail("Wrong sync partner."));
                }
                let report = self.sync_receive(&msg)?;
                let files: Vec<FileMeta> = parse(b["attachments"].clone())?;
                let mut need = Vec::new();
                let seen_key = format!("wifi_attachment_seen:{partner}");
                let mut seen: BTreeMap<String, bool> = self
                    .meta_get(&seen_key)?
                    .and_then(|s| serde_json::from_str(&s).ok())
                    .unwrap_or_default();
                for m in files {
                    self.wifi_linked_file(partner, &m)?;
                    let deleted = m.deleted_at.is_some();
                    if let Ok(a) = self.attachment(&m.uid) {
                        if deleted && a.deleted_at.is_none() && seen.get(&m.uid) != Some(&true) {
                            self.remove_attachment(&m.uid)?;
                        }
                        if !deleted && a.deleted_at.is_some() && seen.get(&m.uid) == Some(&true) {
                            self.restore_attachment(&m.uid)?;
                        }
                    } else if !deleted {
                        need.push(m.clone());
                    }
                    seen.insert(m.uid, deleted);
                }
                self.meta_set(
                    &seen_key,
                    &serde_json::to_string(&seen)
                        .map_err(|_| fail("Could not save attachment state."))?,
                )?;
                self.sync_link_outbox(partner)?;
                Ok(
                    json!({"message":self.sync_make(partner)?,"report":report,"attachments":self.wifi_manifest(partner)?,"need":need}),
                )
            }
            "get" => {
                let uid = b["uid"].as_str().ok_or(DbError::NotFound)?;
                let a = self.attachment(uid)?;
                if !self.sync_is_linked(partner, a.entry_id)? || a.deleted_at.is_some() {
                    return Err(DbError::NotFound);
                }
                let offset = b["offset"]
                    .as_u64()
                    .ok_or_else(|| fail("Invalid file offset."))?;
                Ok(json!({"bytes":hex(&self.attachment_range(data,uid,offset,CHUNK)?)}))
            }
            "put" => {
                let m: FileMeta = parse(b["file"].clone())?;
                let id = self.wifi_linked_file(partner, &m)?;
                if self.attachment(&m.uid).is_ok() {
                    return Ok(json!({"complete":true}));
                }
                let index = b["index"]
                    .as_u64()
                    .ok_or_else(|| fail("Invalid file offset."))?;
                let bytes = unhex(b["bytes"].as_str().unwrap_or(""))
                    .filter(|v| v.len() <= CHUNK)
                    .ok_or_else(|| fail("Invalid file chunk."))?;
                let offset = index
                    .checked_mul(CHUNK as u64)
                    .ok_or_else(|| fail("Invalid file offset."))?;
                if offset > m.size as u64
                    || bytes.len() as u64 != ((m.size as u64 - offset).min(CHUNK as u64))
                {
                    return Err(fail("Invalid file chunk length."));
                }
                // Stored chunks are sealed, including while database protection is on. No plaintext temporary file.
                let root = data.join("wifi-incoming").join(partner).join(&m.uid);
                std::fs::create_dir_all(&root)?;
                let c = self.wifi_config()?;
                let secret = &c.peers.get(partner).ok_or(DbError::NotFound)?.secret;
                let stored = seal(
                    secret,
                    partner,
                    &self.sync_device_id()?,
                    index + 1,
                    &json!({"bytes":hex(&bytes)}),
                )?;
                std::fs::write(
                    root.join(index.to_string()),
                    serde_json::to_vec(&stored).map_err(|_| fail("Could not save file chunk."))?,
                )?;
                let count = (m.size as u64).div_ceil(CHUNK as u64).max(1);
                if (0..count).any(|i| !root.join(i.to_string()).is_file()) {
                    return Ok(json!({"complete":false}));
                }
                let reader = Chunks {
                    root: root.clone(),
                    secret: secret.clone(),
                    from: partner.into(),
                    to: self.sync_device_id()?,
                    index: 0,
                    count,
                    current: std::io::Cursor::new(Vec::new()),
                    hash: Sha256::new(),
                    size: 0,
                    expected: m.clone(),
                    checked: false,
                };
                let tx = self.atomic()?;
                let a = self.add_attachment(data, id, &m.name, &m.media_type, reader)?;
                self.conn.execute(
                    "UPDATE attachment SET uid=?1,origin_device=?2,added_at=?3 WHERE uid=?4",
                    rusqlite::params![m.uid, m.origin_device, m.added_at, a.uid],
                )?;
                tx.commit()?;
                let _ = std::fs::remove_dir_all(root);
                Ok(json!({"complete":true}))
            }
            "forget" => Ok(json!({"forgotten":true})),
            _ => Err(fail("Unknown Wi-Fi operation.")),
        }
    }
    /// A frame is accepted only after authentication. Counters are saved before side effects, and
    /// responses get a fresh durable counter even if a previous response was lost. Retrying sync is safe.
    pub fn wifi_receive(&self, f: &Frame, data: &Path) -> Result<Frame> {
        self.wifi_receive_changed(f, data).map(|(f, _)| f)
    }
    pub fn wifi_receive_changed(&self, f: &Frame, data: &Path) -> Result<(Frame, bool)> {
        self.writable()?;
        let mut c = self.wifi_config()?;
        if !c.enabled || !valid_id(&f.from) {
            return Err(fail("Wi-Fi pairing is off. Use QR or pair again."));
        }
        let me = self.sync_device_id()?;
        let known = c.peers.get(&f.from).cloned().and_then(|p| {
            open(&p.secret, f, &f.from, &me, p.received)
                .ok()
                .map(|b| (p, b))
        });
        let (peer, b, is_new) = if let Some((p, b)) = known {
            (p, b, false)
        } else {
            let pending = c
                .pending
                .as_ref()
                .filter(|p| p.expires >= self.now())
                .ok_or_else(|| {
                    fail("Pairing expired or no longer valid. Show a new pairing QR.")
                })?;
            let peer = Peer {
                secret: pending.secret.clone(),
                ..Peer::default()
            };
            let body = open(&peer.secret, f, &f.from, &me, 0)?;
            if body["op"] != "pair" {
                return Err(fail("Pair this device first."));
            }
            (peer, body, true)
        };
        let mut peer = peer;
        peer.received = f.counter;
        peer.sent += 1;
        peer.name = b["name"].as_str().unwrap_or(&peer.name).to_string();
        c.peers.insert(f.from.clone(), peer.clone());
        if is_new {
            c.pending = None;
        }
        self.wifi_save(&c)?;
        let result = match self.wifi_body(&f.from, &b, data) {
            Ok(v) => v,
            Err(e) => json!({"error":e.to_string()}),
        };
        if b["op"] == "forget" {
            c.peers.remove(&f.from);
            self.wifi_save(&c)?;
            let _ = std::fs::remove_dir_all(data.join("wifi-incoming").join(&f.from));
        }
        let changed = matches!(b["op"].as_str(), Some("sync" | "put"));
        Ok((
            seal(&peer.secret, &me, &f.from, peer.sent, &result)?,
            changed,
        ))
    }
}
/// Reads authenticated stored chunks as a stream and checks content before EOF can publish it.
struct Chunks {
    root: std::path::PathBuf,
    secret: String,
    from: String,
    to: String,
    index: u64,
    count: u64,
    current: std::io::Cursor<Vec<u8>>,
    hash: Sha256,
    size: u64,
    expected: FileMeta,
    checked: bool,
}
impl Read for Chunks {
    fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
        if out.is_empty() {
            return Ok(0);
        }
        loop {
            let n = self.current.read(out)?;
            if n > 0 {
                self.hash.update(&out[..n]);
                self.size += n as u64;
                return Ok(n);
            }
            if self.index == self.count {
                if !self.checked {
                    self.checked = true;
                    if hex(&self.hash.clone().finalize()) != self.expected.sha256
                        || self.size != self.expected.size as u64
                    {
                        return Err(std::io::Error::other(
                            "Attachment hash or size does not match.",
                        ));
                    }
                }
                return Ok(0);
            }
            let text = std::fs::read(self.root.join(self.index.to_string()))?;
            let frame: Frame = serde_json::from_slice(&text)?;
            let v = open(&self.secret, &frame, &self.from, &self.to, self.index)
                .map_err(|e| std::io::Error::other(e.to_string()))?;
            self.index += 1;
            self.current = std::io::Cursor::new(
                unhex(v["bytes"].as_str().unwrap_or(""))
                    .ok_or_else(|| std::io::Error::other("Invalid file chunk."))?,
            );
        }
    }
}
