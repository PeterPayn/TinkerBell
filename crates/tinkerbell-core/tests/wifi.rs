use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use tinkerbell_core::{
    Db,
    sync::SyncMessage,
    sync_file::hex,
    wifi::{self, FileMeta, Frame},
};

fn setup() -> (Db, String, String, String, tempfile::TempDir) {
    let db = Db::open_in_memory().unwrap();
    db.wifi_enable(true).unwrap();
    let me = db.sync_device_id().unwrap();
    let key = db.wifi_pair_code().unwrap();
    (
        db,
        me,
        "phone-test".into(),
        key,
        tempfile::tempdir().unwrap(),
    )
}
fn exchange(
    db: &Db,
    me: &str,
    phone: &str,
    key: &str,
    n: u64,
    b: Value,
    data: &std::path::Path,
) -> Value {
    let frame = wifi::seal(key, phone, me, n, &b).unwrap();
    let reply = db.wifi_receive(&frame, data).unwrap();
    wifi::open(key, &reply, me, phone, 0).unwrap()
}
fn pair(db: &Db, me: &str, p: &str, k: &str, data: &std::path::Path) {
    assert_eq!(
        exchange(
            db,
            me,
            p,
            k,
            1,
            json!({"op":"pair","name":"Test phone"}),
            data
        )["paired"],
        true
    );
}
#[test]
fn shared_js_frame_opens_with_rust_and_rust_answers_open() {
    let v: Value = serde_json::from_str(include_str!("../../../tools/wifi-cases.json")).unwrap();
    let f: Frame = serde_json::from_value(v["frame"].clone()).unwrap();
    let key = v["secret"].as_str().unwrap();
    assert_eq!(wifi::open(key, &f, &f.from, &f.to, 0).unwrap(), v["body"]);
    let reply = wifi::seal(key, &f.to, &f.from, 2, &v["body"]).unwrap();
    assert_eq!(
        wifi::open(key, &reply, &f.to, &f.from, 0).unwrap(),
        v["body"]
    );
    assert!(wifi::open(key, &f, &f.from, &f.to, 1).is_err());
}
#[test]
fn off_expired_wrong_key_wrong_route_and_replay_are_rejected() {
    let (mut db, me, p, k, data) = setup();
    let f = wifi::seal(&k, &p, &me, 1, &json!({"op":"pair"})).unwrap();
    db.set_clock(|| 0); // Pending is valid here.
    let mut bad = f.clone();
    bad.data.replace_range(..2, "00");
    assert!(db.wifi_receive(&bad, data.path()).is_err());
    let other = wifi::seal(&wifi::random_secret(), &p, &me, 1, &json!({"op":"pair"})).unwrap();
    assert!(db.wifi_receive(&other, data.path()).is_err());
    assert!(db.wifi_config().unwrap().peers.is_empty());
    pair(&db, &me, &p, &k, data.path());
    assert!(db.wifi_receive(&f, data.path()).is_err());
    db.wifi_enable(false).unwrap();
    assert!(db.wifi_receive(&f, data.path()).is_err());
    assert!(db.wifi_config().unwrap().peers.is_empty());
    db.wifi_enable(true).unwrap();
    let secret = db.wifi_pair_code().unwrap();
    db.set_clock(|| i64::MAX - 1000);
    let f = wifi::seal(&secret, "another-phone", &me, 1, &json!({"op":"pair"})).unwrap();
    assert!(db.wifi_receive(&f, data.path()).is_err());
}
#[test]
fn counters_survive_database_restart_and_pairing_is_one_use() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tasks.db");
    let (me, k) = {
        let db = Db::open(&path).unwrap();
        db.wifi_enable(true).unwrap();
        let me = db.sync_device_id().unwrap();
        let k = db.wifi_pair_code().unwrap();
        pair(&db, &me, "phone-one", &k, dir.path());
        (me, k)
    };
    let db = Db::open(&path).unwrap();
    let f = wifi::seal(&k, "phone-one", &me, 1, &json!({"op":"ping"})).unwrap();
    assert!(db.wifi_receive(&f, dir.path()).is_err());
    let f = wifi::seal(&k, "phone-two", &me, 1, &json!({"op":"pair"})).unwrap();
    assert!(db.wifi_receive(&f, dir.path()).is_err());
    assert!(
        exchange(
            &db,
            &me,
            "phone-one",
            &k,
            2,
            json!({"op":"ping"}),
            dir.path()
        )["request"]
            .is_string()
    );
}
#[test]
fn task_roundtrip_and_file_chunks_are_idempotent_verified_and_sealed_at_rest() {
    let (db, me, p, k, data) = setup();
    pair(&db, &me, &p, &k, data.path());
    let phone = Db::open_in_memory().unwrap();
    let id = phone.create_entry("Read a book", "test").unwrap();
    phone.sync_link(&me, id).unwrap();
    let mut msg = phone.sync_make(&me).unwrap();
    msg.device = p.clone();
    let b = json!({"op":"sync","message":msg,"attachments":[]});
    let r = exchange(&db, &me, &p, &k, 2, b.clone(), data.path());
    assert_eq!(r["report"]["created"], 1);
    let r = exchange(&db, &me, &p, &k, 3, b, data.path());
    assert_eq!(r["report"]["created"], 0);
    let back: SyncMessage = serde_json::from_value(r["message"].clone()).unwrap();
    phone.sync_receive(&back).unwrap();
    let content = vec![42u8; wifi::CHUNK + 23];
    let m = FileMeta {
        uid: "file-one".into(),
        entry: phone.sync_entry_uid(id).unwrap(),
        name: "pages.pdf".into(),
        media_type: "application/pdf".into(),
        size: content.len() as i64,
        sha256: hex(&Sha256::digest(&content)),
        origin_device: p.clone(),
        added_at: 100,
        deleted_at: None,
    };
    let put = |counter, index, bytes: &[u8]| {
        exchange(
            &db,
            &me,
            &p,
            &k,
            counter,
            json!({"op":"put","file":m,"index":index,"bytes":hex(bytes)}),
            data.path(),
        )
    };
    assert_eq!(put(4, 0, &content[..wifi::CHUNK])["complete"], false);
    let stored = std::fs::read(
        data.path()
            .join("wifi-incoming")
            .join(&p)
            .join(&m.uid)
            .join("0"),
    )
    .unwrap();
    assert!(!String::from_utf8_lossy(&stored).contains("pages.pdf"));
    assert_eq!(put(5, 1, &content[wifi::CHUNK..])["complete"], true);
    assert_eq!(put(6, 1, &content[wifi::CHUNK..])["complete"], true);
    let entry = db.sync_entry_id(&m.entry).unwrap().unwrap();
    assert_eq!(db.attachments(entry).unwrap().len(), 1);
    let r = exchange(
        &db,
        &me,
        &p,
        &k,
        7,
        json!({"op":"get","uid":m.uid,"offset":wifi::CHUNK}),
        data.path(),
    );
    assert_eq!(r["bytes"], hex(&content[wifi::CHUNK..]));
    // Same identity cannot attach different bytes or move between tasks.
    let mut bad = m.clone();
    bad.sha256 = "00".repeat(32);
    assert!(
        exchange(
            &db,
            &me,
            &p,
            &k,
            8,
            json!({"op":"put","file":bad,"index":0,"bytes":""}),
            data.path()
        )["error"]
            .is_string()
    );
    let mut corrupt = m.clone();
    corrupt.uid = "file-corrupt".into();
    corrupt.size = 1;
    assert!(
        exchange(
            &db,
            &me,
            &p,
            &k,
            9,
            json!({"op":"put","file":corrupt,"index":0,"bytes":"00"}),
            data.path()
        )["error"]
            .is_string()
    );
    assert!(db.attachment("file-corrupt").is_err());
    assert_eq!(db.attachments(entry).unwrap().len(), 1);
    let mut removed = m.clone();
    removed.deleted_at = Some(1000);
    let message = phone.sync_make(&me).unwrap();
    let message = serde_json::to_value(message).unwrap();
    // Use the JSON message directly so its authenticated sender matches the simulated phone.
    let mut message = message;
    message["device"] = json!(p);
    let _ = exchange(
        &db,
        &me,
        &p,
        &k,
        10,
        json!({"op":"sync","message":message,"attachments":[removed]}),
        data.path(),
    );
    assert!(db.attachment(&m.uid).unwrap().deleted_at.is_some());
}

#[test]
fn a_fresh_pairing_qr_replaces_a_lost_key_without_resetting_other_peers() {
    let (db, me, p, key, data) = setup();
    pair(&db, &me, &p, &key, data.path());
    let replacement = db.wifi_pair_code().unwrap();
    pair(&db, &me, &p, &replacement, data.path());
    let stale = wifi::seal(&key, &p, &me, 2, &json!({"op":"ping"})).unwrap();
    assert!(db.wifi_receive(&stale, data.path()).is_err());
    assert_eq!(db.wifi_config().unwrap().peers[&p].secret, replacement);
    let other = db.wifi_pair_code().unwrap();
    pair(&db, &me, "phone-two", &other, data.path());
    assert_eq!(db.wifi_config().unwrap().peers.len(), 2);
    exchange(
        &db,
        &me,
        &p,
        &replacement,
        2,
        json!({"op":"forget"}),
        data.path(),
    );
    assert_eq!(db.wifi_config().unwrap().peers.len(), 1);
    assert!(db.wifi_config().unwrap().peers.contains_key("phone-two"));
}

#[test]
fn rust_generated_frames_are_opened_by_the_actual_phone_module() {
    use std::{
        io::Write,
        process::{Command, Stdio},
    };
    let key = "ab".repeat(32);
    let body = json!({"op":"sync","text":"Test café"});
    let frame = wifi::seal(&key, "pc-test", "phone-test", 9, &body).unwrap();
    let mut child = Command::new("node")
        .args([
            "--input-type=module",
            "-e",
            r#"
        import {readFileSync} from 'node:fs';
        import {openFrame} from './phone/wifi.js';
        const v=JSON.parse(readFileSync(0,'utf8'));
        process.stdout.write(JSON.stringify(openFrame(v.key,v.frame,'pc-test','phone-test',0)));
    "#,
        ])
        .current_dir(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../.."))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    child
        .stdin
        .take()
        .unwrap()
        .write_all(json!({"key":key,"frame":frame}).to_string().as_bytes())
        .unwrap();
    let result = child.wait_with_output().unwrap();
    assert!(result.status.success());
    assert_eq!(
        serde_json::from_slice::<Value>(&result.stdout).unwrap(),
        body
    );
}

#[test]
fn ranges_cross_encrypted_block_boundaries_without_plaintext_files() {
    let (db, _, _, _, data) = setup();
    let id = db.create_entry("Read the guide", "test").unwrap();
    let bytes = (0..1_200_000).map(|i| (i % 251) as u8).collect::<Vec<_>>();
    let a = db
        .add_attachment(
            data.path(),
            id,
            "guide.pdf",
            "application/pdf",
            bytes.as_slice(),
        )
        .unwrap();
    let start = 1_048_570;
    assert_eq!(
        db.attachment_range(data.path(), &a.uid, start, wifi::CHUNK)
            .unwrap(),
        bytes[start as usize..]
    );
    assert!(
        db.attachment_range(data.path(), &a.uid, bytes.len() as u64, wifi::CHUNK)
            .unwrap()
            .is_empty()
    );
    assert!(
        db.attachment_range(data.path(), &a.uid, bytes.len() as u64 + 1, wifi::CHUNK)
            .is_err()
    );
    assert!(!data.path().join("tmp").exists());
}
