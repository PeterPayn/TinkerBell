//! Sync file (SY2): one file, one sealed section per device, read and written by both sides.

use std::path::Path;
use tinkerbell_core::Db;
use tinkerbell_core::sync_file::{self, SyncFile, derive_key, hex};

const CODE: &str = "correct horse";

fn pair() -> (Db, Db) {
    (Db::open_in_memory().unwrap(), Db::open_in_memory().unwrap())
}

fn read(path: &Path) -> SyncFile {
    sync_file::parse(&std::fs::read_to_string(path).unwrap()).unwrap()
}

/// Makes a task on `a`, marks it for the other device.
fn to_phone(a: &Db, text: &str) -> i64 {
    let id = a.create_entry(text, "test").unwrap();
    let tag = a.find_or_create_tag("ToPhone").unwrap();
    a.attach_tag(id, tag.id).unwrap();
    id
}

#[test]
fn two_devices_meet_through_the_file_and_changes_travel_both_ways() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tinkerbell-sync.json");
    let (a, b) = pair();
    let ai = a.sync_device_id().unwrap();
    let id = to_phone(&a, "Water the plants");

    // A writes first and finds nobody. B finds A and writes its own section.
    let r = a.sync_file_run(&path, CODE).unwrap();
    assert_eq!((r.read, r.created), (0, 0));
    let r = b.sync_file_run(&path, CODE).unwrap();
    assert_eq!((r.read, r.created), (1, 0));
    assert_eq!(read(&path).sections.len(), 2);

    // A now knows B and puts the task into its section for B.
    a.sync_file_run(&path, CODE).unwrap();
    let r = b.sync_file_run(&path, CODE).unwrap();
    assert_eq!(r.created, 1);
    let bid = b
        .sync_entry_id(&a.sync_entry_uid(id).unwrap())
        .unwrap()
        .unwrap();
    assert_eq!(b.get_entry(bid).unwrap().text, "Water the plants");

    // Reading the same section again changes nothing.
    let r = b.sync_file_run(&path, CODE).unwrap();
    assert_eq!((r.read, r.created, r.updated), (0, 0, 0));

    // A reads B's answer (B's summary is the ack), then B edits the task and A picks it up with the next run.
    a.sync_file_run(&path, CODE).unwrap();
    b.update_entry(
        bid,
        &tinkerbell_core::entry::EntryPatch {
            text: Some("Water the ferns".into()),
            ..Default::default()
        },
    )
    .unwrap();
    b.sync_file_run(&path, CODE).unwrap();
    let r = a.sync_file_run(&path, CODE).unwrap();
    assert_eq!(r.updated, 1);
    assert_eq!(a.get_entry(id).unwrap().text, "Water the ferns");
    assert!(a.sync_peer().unwrap().is_some_and(|p| p.id != ai));
}

#[test]
fn another_sync_code_reads_nothing_and_keeps_the_other_section() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("s.json");
    let (a, b) = pair();
    a.sync_file_run(&path, CODE).unwrap();
    let r = b.sync_file_run(&path, "other code").unwrap();
    assert_eq!((r.read, r.unreadable), (0, 1));
    let f = read(&path);
    assert_eq!(f.sections.len(), 2);
    // A can still read its own section and B's, which is under the other code.
    let r = a.sync_file_run(&path, CODE).unwrap();
    assert_eq!(r.unreadable, 1);
}

#[test]
fn a_write_lost_to_the_cloud_app_is_written_again() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("s.json");
    let (a, b) = pair();
    let ai = a.sync_device_id().unwrap();
    a.sync_file_run(&path, CODE).unwrap();
    b.sync_file_run(&path, CODE).unwrap();
    let first = read(&path).sections[&ai].counter;

    // The cloud app brings back an old file without A's section.
    let mut f = read(&path);
    f.sections.remove(&ai);
    std::fs::write(&path, serde_json::to_string(&f).unwrap()).unwrap();

    let r = a.sync_file_run(&path, CODE).unwrap();
    assert!(r.rewritten);
    assert!(read(&path).sections[&ai].counter > first);
    // A normal run afterwards is not a repair.
    assert!(!a.sync_file_run(&path, CODE).unwrap().rewritten);
}

#[test]
fn conflict_copies_are_merged_and_removed() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("s.json");
    let copy = dir.path().join("s (conflict copy).json");
    let (a, b) = pair();
    let bi = b.sync_device_id().unwrap();
    a.sync_file_run(&path, CODE).unwrap();
    // B wrote into a copy the cloud app made next to the file.
    b.sync_file_run(&copy, CODE).unwrap();
    assert!(copy.exists());
    let r = a.sync_file_run(&path, CODE).unwrap();
    assert_eq!((r.copies, r.read), (1, 1));
    assert!(!copy.exists());
    assert!(read(&path).sections.contains_key(&bi));
}

#[test]
fn bad_files_and_empty_codes_say_why() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("s.json");
    let a = Db::open_in_memory().unwrap();
    std::fs::write(&path, "hello").unwrap();
    let e = a.sync_file_run(&path, CODE).unwrap_err().to_string();
    assert!(e.contains("not a TinkerBell sync file"), "{e}");
    assert_eq!(std::fs::read_to_string(&path).unwrap(), "hello");
    let e = a.sync_file_run(&path, " ").unwrap_err().to_string();
    assert!(e.contains("sync code"), "{e}");
}

#[test]
fn the_setting_is_opt_in_and_off_forgets_the_code() {
    let a = Db::open_in_memory().unwrap();
    assert_eq!(a.sync_file_get().unwrap().path, "");
    a.sync_file_set("/x/s.json", CODE).unwrap();
    assert_eq!(a.sync_file_get().unwrap().code, CODE);
    a.sync_file_set("", CODE).unwrap();
    let s = a.sync_file_get().unwrap();
    assert_eq!((s.path.as_str(), s.code.as_str()), ("", ""));
}

#[test]
fn sealing_matches_the_shared_fixture() {
    let cases: serde_json::Value =
        serde_json::from_str(include_str!("../../../tools/sync-cases.json")).unwrap();
    let c = &cases["file"];
    let key = derive_key(c["code"].as_str().unwrap());
    assert_eq!(hex(&key), c["key"].as_str().unwrap());
    let s: sync_file::Section = serde_json::from_value(c["section"].clone()).unwrap();
    let body = sync_file::open(&key, c["device"].as_str().unwrap(), &s).unwrap();
    assert_eq!(body.name, c["name"].as_str().unwrap());
    // Wrong device id or counter does not open it.
    assert!(sync_file::open(&key, "someone-else", &s).is_none());
}
