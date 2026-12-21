//! Sync engine (PF2): merge rules, linked entries, idempotent apply, conflicts, deletes.

use std::collections::BTreeSet;
use tinkerbell_core::Db;
use tinkerbell_core::entry::{EntryPatch, Status};
use tinkerbell_core::sync::{Fields, fnv, merge3, state_hash};

fn f(text: &str) -> Fields {
    Fields {
        text: text.into(),
        description: String::new(),
        status: "open".into(),
        important: false,
        private: false,
        follow_up_at: None,
        snooze_until: None,
        snooze_never: false,
        handed_to: None,
        tags: BTreeSet::new(),
        people: BTreeSet::new(),
        repeat: String::new(),
    }
}

fn set(items: &[&str]) -> BTreeSet<String> {
    items.iter().map(|s| s.to_string()).collect()
}

#[test]
fn only_one_side_changed_that_side_wins() {
    let base = f("a");
    let mut local = base.clone();
    local.description = "mine".into();
    let mut remote = base.clone();
    remote.text = "theirs".into();
    let m = merge3(Some(&base), &local, &remote);
    assert!(m.conflicts.is_empty());
    assert_eq!(m.fields.text, "theirs");
    assert_eq!(m.fields.description, "mine");
    assert_eq!(m.local_newer, 1);
}

#[test]
fn both_changed_the_same_field_differently_is_a_conflict() {
    let base = f("a");
    let (mut local, mut remote) = (base.clone(), base.clone());
    local.text = "mine".into();
    remote.text = "theirs".into();
    let m = merge3(Some(&base), &local, &remote);
    assert_eq!(m.conflicts.len(), 1);
    assert_eq!(m.conflicts[0].field, "text");
    assert_eq!(m.conflicts[0].remote, "theirs");
    assert_eq!(m.fields.text, "mine");
    // Both changed it to the same value: no conflict.
    remote.text = "mine".into();
    assert!(merge3(Some(&base), &local, &remote).conflicts.is_empty());
}

#[test]
fn tags_merge_per_element_and_never_conflict() {
    let mut base = f("a");
    base.tags = set(&["x", "y"]);
    let mut local = base.clone();
    local.tags = set(&["x", "y", "l"]); // added l
    let mut remote = base.clone();
    remote.tags = set(&["x", "r"]); // removed y, added r
    let m = merge3(Some(&base), &local, &remote);
    assert!(m.conflicts.is_empty());
    assert_eq!(m.fields.tags, set(&["x", "l", "r"]));
    // No base yet: sets are united, nothing is lost.
    assert_eq!(
        merge3(None, &local, &remote).fields.tags,
        set(&["x", "y", "l", "r"])
    );
}

#[test]
fn without_a_base_any_difference_conflicts() {
    let (local, mut remote) = (f("a"), f("a"));
    remote.description = "d".into();
    let m = merge3(None, &local, &remote);
    assert_eq!(m.conflicts.len(), 1);
}

#[test]
fn canon_and_hash_are_fixed() {
    // The phone engine must produce the same bytes (tools/sync-cases.json).
    let mut x = f("Buy milk");
    x.important = true;
    x.follow_up_at = Some(1_700_000_000);
    x.tags = set(&["b", "a"]);
    assert_eq!(
        x.canon(),
        "Buy milk\u{1f}\u{1f}open\u{1f}1\u{1f}0\u{1f}1700000000\u{1f}\u{1f}0\u{1f}\u{1f}a,b\u{1f}\u{1f}"
    );
    assert_eq!(fnv(""), "cbf29ce484222325");
    assert_eq!(state_hash(&x, true), "deleted");
}

fn pair() -> (Db, Db, String, String) {
    let a = Db::open_in_memory().unwrap();
    let b = Db::open_in_memory().unwrap();
    let (ai, bi) = (a.sync_device_id().unwrap(), b.sync_device_id().unwrap());
    assert_ne!(ai, bi);
    (a, b, ai, bi)
}

/// A sends to B, B answers: both now know they agree.
fn exchange(a: &Db, b: &Db, ai: &str, bi: &str) {
    let m = a.sync_make(bi).unwrap();
    b.sync_receive(&m).unwrap();
    let back = b.sync_make(ai).unwrap();
    a.sync_receive(&back).unwrap();
}

#[test]
fn every_row_has_a_uid_and_new_rows_get_one() {
    let (a, ..) = pair();
    let one = a.create_entry("one", "test").unwrap();
    let two = a.create_entry("two", "test").unwrap();
    let (u1, u2) = (
        a.sync_entry_uid(one).unwrap(),
        a.sync_entry_uid(two).unwrap(),
    );
    assert_eq!((u1.len(), u2.len()), (32, 32));
    assert_ne!(u1, u2);
    let t = a.create_tag("home").unwrap();
    a.attach_tag(one, t).unwrap();
    assert!(
        a.sync_fields(one)
            .unwrap()
            .tags
            .iter()
            .all(|u| u.len() == 32)
    );
}

#[test]
fn a_linked_entry_arrives_with_its_tags_and_applying_twice_changes_nothing() {
    let (a, b, _ai, bi) = pair();
    let id = a.create_entry("Call the plumber", "test").unwrap();
    let t = a.create_tag("home").unwrap();
    a.attach_tag(id, t).unwrap();
    a.update_entry(
        id,
        &EntryPatch {
            important: Some(true),
            description: Some("urgent".into()),
            ..Default::default()
        },
    )
    .unwrap();
    a.sync_link(&bi, id).unwrap();

    let m = a.sync_make(&bi).unwrap();
    assert_eq!(m.entries.len(), 1);
    let r = b.sync_receive(&m).unwrap();
    assert_eq!(r.created, 1);

    let uid = &m.entries[0].uid;
    let bid = b.sync_entry_id(uid).unwrap().unwrap();
    let be = b.get_entry(bid).unwrap();
    assert_eq!(
        (be.text.as_str(), be.important, be.description.as_str()),
        ("Call the plumber", true, "urgent")
    );
    assert_eq!(b.tags_of_entry(bid).unwrap().len(), 1);
    assert_eq!(b.tags_of_entry(bid).unwrap()[0].name, "home");

    let before = b.get_entry(bid).unwrap().modified_at;
    let r2 = b.sync_receive(&m).unwrap();
    assert_eq!(
        (r2.created, r2.updated, r2.deleted, r2.conflicts),
        (0, 0, 0, 0)
    );
    assert_eq!(b.get_entry(bid).unwrap().modified_at, before);
    assert_eq!(b.list_entries(None).unwrap().len(), 1);
}

#[test]
fn different_fields_changed_on_each_side_are_both_kept() {
    let (a, b, ai, bi) = pair();
    let id = a.create_entry("Plan trip", "test").unwrap();
    a.sync_link(&bi, id).unwrap();
    exchange(&a, &b, &ai, &bi);
    let uid = a
        .sync_make(&bi)
        .unwrap()
        .summary
        .keys()
        .next()
        .unwrap()
        .clone();
    let bid = b.sync_entry_id(&uid).unwrap().unwrap();

    a.update_entry(
        id,
        &EntryPatch {
            text: Some("Plan the trip".into()),
            ..Default::default()
        },
    )
    .unwrap();
    b.update_entry(
        bid,
        &EntryPatch {
            description: Some("book hotel".into()),
            ..Default::default()
        },
    )
    .unwrap();
    b.set_status(bid, Status::Waiting).unwrap();

    let ma = a.sync_make(&bi).unwrap();
    let mb = b.sync_make(&ai).unwrap();
    b.sync_receive(&ma).unwrap();
    let r = a.sync_receive(&mb).unwrap();
    assert_eq!(r.conflicts, 0);
    // One more round so B also sees A's merged state.
    exchange(&a, &b, &ai, &bi);
    for (db, i) in [(&a, id), (&b, bid)] {
        let e = db.get_entry(i).unwrap();
        assert_eq!(e.text, "Plan the trip");
        assert_eq!(e.description, "book hotel");
        assert_eq!(e.status, Status::Waiting);
    }
}

#[test]
fn a_real_conflict_keeps_our_value_and_is_listed() {
    let (a, b, ai, bi) = pair();
    let id = a.create_entry("Report", "test").unwrap();
    a.sync_link(&bi, id).unwrap();
    exchange(&a, &b, &ai, &bi);
    let uid = a
        .sync_make(&bi)
        .unwrap()
        .summary
        .keys()
        .next()
        .unwrap()
        .clone();
    let bid = b.sync_entry_id(&uid).unwrap().unwrap();

    a.update_entry(
        id,
        &EntryPatch {
            text: Some("Report v2".into()),
            ..Default::default()
        },
    )
    .unwrap();
    b.update_entry(
        bid,
        &EntryPatch {
            text: Some("Report final".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let mb = b.sync_make(&ai).unwrap();
    let r = a.sync_receive(&mb).unwrap();
    assert_eq!(r.conflicts, 1);
    assert_eq!(a.get_entry(id).unwrap().text, "Report v2");
    let open = a.sync_conflicts(&bi).unwrap();
    assert_eq!(
        (open.len(), open[0].field.as_str(), open[0].remote.as_str()),
        (1, "text", "Report final")
    );
    // Again: still one conflict, not two.
    a.sync_receive(&mb).unwrap();
    assert_eq!(a.sync_conflicts(&bi).unwrap().len(), 1);
}

#[test]
fn a_delete_travels_when_the_other_side_did_not_change_it() {
    let (a, b, ai, bi) = pair();
    let id = a.create_entry("Old", "test").unwrap();
    a.sync_link(&bi, id).unwrap();
    exchange(&a, &b, &ai, &bi);
    let uid = a
        .sync_make(&bi)
        .unwrap()
        .summary
        .keys()
        .next()
        .unwrap()
        .clone();
    let bid = b.sync_entry_id(&uid).unwrap().unwrap();

    a.delete_entry(id).unwrap();
    let m = a.sync_make(&bi).unwrap();
    assert!(m.entries[0].deleted);
    let r = b.sync_receive(&m).unwrap();
    assert_eq!(r.deleted, 1);
    assert!(b.get_entry(bid).unwrap().deleted_at.is_some());
}

#[test]
fn a_delete_against_a_change_is_a_conflict() {
    let (a, b, ai, bi) = pair();
    let id = a.create_entry("Keep?", "test").unwrap();
    a.sync_link(&bi, id).unwrap();
    exchange(&a, &b, &ai, &bi);
    let uid = a
        .sync_make(&bi)
        .unwrap()
        .summary
        .keys()
        .next()
        .unwrap()
        .clone();
    let bid = b.sync_entry_id(&uid).unwrap().unwrap();

    a.delete_entry(id).unwrap();
    b.update_entry(
        bid,
        &EntryPatch {
            description: Some("still needed".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let r = b.sync_receive(&a.sync_make(&bi).unwrap()).unwrap();
    assert_eq!(r.conflicts, 1);
    assert!(b.get_entry(bid).unwrap().deleted_at.is_none());
}

#[test]
fn private_entries_stay_home_unless_the_setting_is_on() {
    let (a, _b, _ai, bi) = pair();
    let id = a.create_entry("Secret", "test").unwrap();
    a.update_entry(
        id,
        &EntryPatch {
            private: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    a.sync_link(&bi, id).unwrap();
    assert!(a.sync_make(&bi).unwrap().entries.is_empty());
    a.set_flag("phone_private", true).unwrap();
    assert_eq!(a.sync_make(&bi).unwrap().entries.len(), 1);
}

#[test]
fn the_hint_shows_only_from_three_contradictions() {
    for (n, expect) in [(2, false), (3, true)] {
        let (a, b, ai, bi) = pair();
        let mut ids = Vec::new();
        for i in 0..n {
            let id = a.create_entry(&format!("Task {i}"), "test").unwrap();
            a.sync_link(&bi, id).unwrap();
            ids.push(id);
        }
        exchange(&a, &b, &ai, &bi);
        // A changes the description of each; B, not knowing, changes the status of each and sends its copies.
        for id in &ids {
            a.update_entry(
                *id,
                &EntryPatch {
                    description: Some("newer".into()),
                    ..Default::default()
                },
            )
            .unwrap();
            let uid = a.sync_entry_uid(*id).unwrap();
            let bid = b.sync_entry_id(&uid).unwrap().unwrap();
            b.set_status(bid, Status::Waiting).unwrap();
        }
        let r = a.sync_receive(&b.sync_make(&ai).unwrap()).unwrap();
        assert_eq!((r.behind, r.conflicts, r.hint), (n, 0, expect));
    }
}

/// The shared fixture: the phone engine (`phone/sync.js`) must give the same answers.
#[test]
fn the_shared_fixture_agrees() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../tools/sync-cases.json");
    let v: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap();
    for (input, hash) in v["fnv"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| (p[0].as_str().unwrap(), p[1].as_str().unwrap()))
    {
        assert_eq!(fnv(input), hash, "fnv of {input:?}");
    }
    for c in v["canon"].as_array().unwrap() {
        let fields: Fields = serde_json::from_value(c["fields"].clone()).unwrap();
        assert_eq!(fields.canon(), c["canon"].as_str().unwrap());
        assert_eq!(state_hash(&fields, false), c["hash"].as_str().unwrap());
    }
    for c in v["merge"].as_array().unwrap() {
        let name = c["name"].as_str().unwrap();
        let base: Option<Fields> = serde_json::from_value(c["base"].clone()).unwrap();
        let (local, remote): (Fields, Fields) = (
            serde_json::from_value(c["local"].clone()).unwrap(),
            serde_json::from_value(c["remote"].clone()).unwrap(),
        );
        let m = merge3(base.as_ref(), &local, &remote);
        let want: Fields = serde_json::from_value(c["merged"].clone()).unwrap();
        assert_eq!(m.fields, want, "{name}");
        let got: Vec<(String, String)> = m
            .conflicts
            .iter()
            .map(|x| (x.field.clone(), x.remote.clone()))
            .collect();
        let exp: Vec<(String, String)> = c["conflicts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|x| {
                (
                    x["field"].as_str().unwrap().into(),
                    x["remote"].as_str().unwrap().into(),
                )
            })
            .collect();
        assert_eq!(got, exp, "{name}");
        assert_eq!(
            m.local_newer as u64,
            c["local_newer"].as_u64().unwrap(),
            "{name}"
        );
    }
}

#[test]
fn repeat_schedules_travel_and_ending_one_travels_too() {
    use tinkerbell_core::recurrence::{Kind, Rule};
    let (a, b, ai, bi) = pair();
    let id = a.create_entry("Water plants", "test").unwrap();
    let weekly = Rule {
        kind: Kind::Weekly,
        weekday: Some(3),
        month_day: None,
    };
    a.set_recurrence(id, Some(weekly), "2026-12-15").unwrap();
    a.sync_link(&bi, id).unwrap();
    exchange(&a, &b, &ai, &bi);
    let bid = b
        .sync_entry_id(&a.sync_entry_uid(id).unwrap())
        .unwrap()
        .unwrap();
    assert_eq!(b.sync_fields(bid).unwrap().repeat, "weekly:3");
    assert!(b.schedule_of_entry(bid).unwrap().is_some());

    b.set_recurrence(bid, None, "2026-12-15").unwrap();
    exchange(&b, &a, &bi, &ai);
    assert!(a.schedule_of_entry(id).unwrap().is_none());
}

fn clash() -> (Db, Db, String, String, String, i64, i64) {
    let (a, b, ai, bi) = pair();
    let id = a.create_entry("Plan trip", "test").unwrap();
    a.sync_link(&bi, id).unwrap();
    exchange(&a, &b, &ai, &bi);
    let uid = a.sync_entry_uid(id).unwrap();
    let bid = b.sync_entry_id(&uid).unwrap().unwrap();
    let text = |t: &str| EntryPatch {
        text: Some(t.into()),
        ..Default::default()
    };
    a.update_entry(id, &text("A text")).unwrap();
    b.update_entry(bid, &text("B text")).unwrap();
    let r = b.sync_receive(&a.sync_make(&bi).unwrap()).unwrap();
    assert_eq!(r.conflicts, 1);
    assert_eq!(b.sync_conflicts(&ai).unwrap().len(), 1);
    (a, b, ai, bi, uid, id, bid)
}

#[test]
fn keep_mine_makes_the_partner_take_the_value() {
    let (a, b, ai, _bi, uid, id, _bid) = clash();
    b.sync_resolve(&ai, &uid, "text", false).unwrap();
    assert!(b.sync_conflicts(&ai).unwrap().is_empty());
    let back = b.sync_make(&ai).unwrap();
    assert_eq!(back.entries.len(), 1);
    assert_eq!(back.entries[0].decided, vec!["text".to_string()]);
    let r = a.sync_receive(&back).unwrap();
    assert_eq!(r.conflicts, 0);
    assert_eq!(a.get_entry(id).unwrap().text, "B text");
    // Applying the same message again changes nothing.
    let again = a.sync_receive(&back).unwrap();
    assert_eq!((again.updated, again.conflicts), (0, 0));
}

#[test]
fn take_theirs_changes_this_side_only() {
    let (_a, b, ai, _bi, uid, _id, bid) = clash();
    b.sync_resolve(&ai, &uid, "text", true).unwrap();
    assert!(b.sync_conflicts(&ai).unwrap().is_empty());
    assert_eq!(b.get_entry(bid).unwrap().text, "A text");
}

#[test]
fn send_links_the_to_phone_entries_and_remove_from_phone_ends_it() {
    let (a, _b, _ai, bi) = pair();
    let tag = a.find_or_create_tag("ToPhone").unwrap();
    let id = a.create_entry("Pack the bag", "test").unwrap();
    a.create_entry("Not for the phone", "test").unwrap();
    a.attach_tag(id, tag.id).unwrap();
    assert_eq!(a.sync_link_outbox(&bi).unwrap(), 1);
    assert_eq!(a.sync_linked_ids().unwrap(), vec![id]);
    assert_eq!(a.sync_make(&bi).unwrap().entries.len(), 1);

    a.sync_remove_from_phone(id).unwrap();
    assert!(a.sync_linked_ids().unwrap().is_empty());
    assert!(a.tags_of_entry(id).unwrap().is_empty());
    assert_eq!(a.sync_link_outbox(&bi).unwrap(), 0);
}

#[test]
fn the_last_sender_is_the_peer() {
    let (a, b, ai, bi) = pair();
    assert!(b.sync_peer().unwrap().is_none());
    let id = a.create_entry("x", "test").unwrap();
    a.sync_link(&bi, id).unwrap();
    b.sync_receive(&a.sync_make(&bi).unwrap()).unwrap();
    let peer = b.sync_peer().unwrap().unwrap();
    assert_eq!(peer.id, ai);
    assert!(peer.last_received.is_some());
}

#[test]
fn an_announced_phone_becomes_the_peer_without_a_message() {
    let (a, _b, _ai, bi) = pair();
    a.sync_note_peer(&bi, "Phone").unwrap();
    let p = a.sync_peer().unwrap().unwrap();
    assert_eq!((p.id.as_str(), p.name.as_str()), (bi.as_str(), "Phone"));
    a.sync_note_peer(&a.sync_device_id().unwrap(), "me")
        .unwrap();
    assert_eq!(a.sync_peer().unwrap().unwrap().id, bi);
}

/// Owner bug 2026-12-21: a task imported from the phone in an older transfer was never linked, so a delete on the PC
/// never reached the phone and the phone mark showed nothing. The phone now names its line id; the PC adopts the entry.
fn imported(db: &Db, phone_id: &str, text: &str) -> i64 {
    db.import_phone_line(&tinkerbell_core::phone::PhoneLineImport {
        phone_id: phone_id.into(),
        text: text.into(),
        tag_ids: vec![],
        person_ids: vec![],
        private: false,
        inbox: true,
        important: false,
        follow_up_at: None,
        repeat: None,
        today: None,
        created: 0,
        done_at: None,
        deleted: false,
        state: Some("open".into()),
        note: None,
    })
    .unwrap()
}

fn from_phone(db: &Db, uid: &str, phone_id: &str, id: i64) -> tinkerbell_core::sync::SyncMessage {
    let fields = db.sync_fields(id).unwrap();
    let hash = state_hash(&fields, false);
    tinkerbell_core::sync::SyncMessage {
        v: 7,
        device: "phone-1".into(),
        name: "Phone".into(),
        sent_at: 1,
        folders: vec![],
        tags: vec![],
        people: vec![],
        entries: vec![tinkerbell_core::sync::EntryState {
            uid: uid.into(),
            deleted: false,
            at: 1,
            fields,
            decided: vec![],
            phone_id: Some(phone_id.into()),
        }],
        summary: [(uid.to_string(), hash)].into_iter().collect(),
        one_way: vec![],
        left: vec![],
    }
}

#[test]
fn an_imported_phone_task_is_adopted_and_linked_not_copied() {
    let db = Db::open_in_memory().unwrap();
    let id = imported(&db, "line0001", "Water the plants");
    db.sync_receive(&from_phone(&db, "uid-phone-1", "line0001", id))
        .unwrap();
    assert_eq!(db.sync_entry_id("uid-phone-1").unwrap(), Some(id));
    assert!(db.sync_linked_ids().unwrap().contains(&id));
    // Sending again changes nothing: no copy appears.
    let r = db
        .sync_receive(&from_phone(&db, "uid-phone-1", "line0001", id))
        .unwrap();
    assert_eq!(r.created, 0);
}

#[test]
fn a_task_deleted_on_the_pc_before_the_adoption_is_deleted_on_the_phone() {
    let db = Db::open_in_memory().unwrap();
    let id = imported(&db, "line0002", "Old errand");
    let msg = from_phone(&db, "uid-phone-2", "line0002", id);
    db.delete_entry(id).unwrap();
    db.sync_receive(&msg).unwrap();
    let back = db.sync_make("phone-1").unwrap();
    let e = back
        .entries
        .iter()
        .find(|e| e.uid == "uid-phone-2")
        .expect("the delete is sent");
    assert!(e.deleted);
}

#[test]
fn a_delete_after_the_adoption_travels() {
    let db = Db::open_in_memory().unwrap();
    let id = imported(&db, "line0003", "Call back");
    db.sync_receive(&from_phone(&db, "uid-phone-3", "line0003", id))
        .unwrap();
    db.delete_entry(id).unwrap();
    let back = db.sync_make("phone-1").unwrap();
    assert!(
        back.entries
            .iter()
            .any(|e| e.uid == "uid-phone-3" && e.deleted)
    );
}

#[test]
fn a_one_way_task_shows_as_to_phone_and_a_change_here_is_pending() {
    let db = Db::open_in_memory().unwrap();
    let id = imported(&db, "line0004", "Read the manual");
    let mut m = from_phone(&db, "uid-phone-4", "line0004", id);
    m.one_way = vec!["uid-phone-4".into()];
    db.sync_receive(&m).unwrap();
    let st = db.sync_states().unwrap();
    assert_eq!(st.iter().find(|s| s.id == id).unwrap().state, "to_phone");
    db.update_entry(
        id,
        &EntryPatch {
            text: Some("Read the new manual".into()),
            ..Default::default()
        },
    )
    .unwrap();
    let st = db.sync_states().unwrap();
    assert_eq!(st.iter().find(|s| s.id == id).unwrap().state, "pending");
}

#[test]
fn a_task_taken_off_the_phone_stays_off_and_the_phone_is_told() {
    let db = Db::open_in_memory().unwrap();
    let id = imported(&db, "line0005", "Fix the shelf");
    db.sync_receive(&from_phone(&db, "uid-phone-5", "line0005", id))
        .unwrap();
    db.sync_remove_from_phone(id).unwrap();
    // The phone sends it again (it links its own tasks): nothing is taken in, no copy is made.
    let r = db
        .sync_receive(&from_phone(&db, "uid-phone-5", "line0005", id))
        .unwrap();
    assert_eq!(r.created, 0);
    assert!(!db.sync_linked_ids().unwrap().contains(&id));
    assert_eq!(
        db.sync_make("phone-1").unwrap().left,
        vec!["uid-phone-5".to_string()]
    );
    // Put back: it is linked and no longer listed as left.
    db.sync_link("phone-1", id).unwrap();
    assert!(db.sync_make("phone-1").unwrap().left.is_empty());
}
