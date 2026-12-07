use serde_json::{Value, json};
use tinkerbell_core::Db;
use tinkerbell_core::api::{ApiError, dispatch};

/// A new database without the seeded ToPhone tag (migration 019), so tag lists start empty.
fn db() -> Db {
    let mut db = Db::open_in_memory().unwrap();
    db.set_clock(|| 1_000);
    for t in db.list_tags().unwrap() {
        db.delete_tag(t.id).unwrap();
    }
    db
}

fn call(db: &Db, name: &str, args: Value) -> Value {
    dispatch(db, name, args).unwrap()
}

#[test]
fn create_list_and_status_round_trip() {
    let db = db();
    let e = call(&db, "create_entry", json!({"text": "Call Christian"}));
    assert_eq!(e["text"], "Call Christian");
    assert_eq!(e["status"], "open");
    assert_eq!(e["source"], "spark");
    assert_eq!(e["created_at"], 1_000);

    let id = e["id"].as_i64().unwrap();
    let e = call(&db, "set_status", json!({"id": id, "status": "waiting"}));
    assert_eq!(e["status"], "waiting");

    let open = call(&db, "list_entries", json!({"status": "open"}));
    assert_eq!(open.as_array().unwrap().len(), 0);
    let all = call(&db, "list_entries", Value::Null);
    assert_eq!(all.as_array().unwrap().len(), 1);
    assert_eq!(call(&db, "now", Value::Null), 1_000);
}

#[test]
fn patch_distinguishes_missing_from_null() {
    let db = db();
    let id = call(&db, "create_entry", json!({"text": "a"}))["id"]
        .as_i64()
        .unwrap();
    let e = call(
        &db,
        "update_entry",
        json!({"id": id, "patch": {"handed_to": "Eva", "description": "x"}}),
    );
    assert_eq!(e["handed_to"], "Eva");

    // Missing key: handed_to stays. Null: it is cleared.
    let e = call(
        &db,
        "update_entry",
        json!({"id": id, "patch": {"private": true}}),
    );
    assert_eq!(e["handed_to"], "Eva");
    let e = call(
        &db,
        "update_entry",
        json!({"id": id, "patch": {"handed_to": null}}),
    );
    assert_eq!(e["handed_to"], Value::Null);
    assert_eq!(e["private"], true);
}

#[test]
fn tags_attach_and_query() {
    let db = db();
    let work = call(&db, "create_tag", json!({"name": "work"}));
    let spec = call(&db, "create_tag", json!({"name": "spec"}));
    let e = call(&db, "create_entry", json!({"text": "Write spec"}));
    call(
        &db,
        "attach_tag",
        json!({"entry_id": e["id"], "tag_id": spec["id"]}),
    );

    let tags = call(&db, "tags_of_entry", json!({"entry_id": e["id"]}));
    assert_eq!(tags[0]["name"], "spec");
    let none = call(&db, "entries_with_tag", json!({"tag_id": work["id"]}));
    assert_eq!(none.as_array().unwrap().len(), 0);
    let one = call(&db, "entries_with_tag", json!({"tag_id": spec["id"]}));
    assert_eq!(one.as_array().unwrap().len(), 1);
}

#[test]
fn errors_are_typed() {
    let db = db();
    assert!(matches!(
        dispatch(&db, "nope", Value::Null),
        Err(ApiError::UnknownCommand(_))
    ));
    assert!(matches!(
        dispatch(&db, "get_entry", json!({"id": "x"})),
        Err(ApiError::BadArgs { .. })
    ));
    assert!(matches!(
        dispatch(&db, "create_entry", json!({"text": "  "})),
        Err(ApiError::Db(_))
    ));
}

#[test]
fn bar_entry_inbox_flag_follows_tags() {
    let db = db();
    let plain = call(&db, "create_entry", json!({"text": "loose thought"}));
    assert_eq!(plain["inbox"], true);

    let tag = call(&db, "create_tag", json!({"name": "work"}));
    let tagged = call(
        &db,
        "create_entry",
        json!({"text": "sorted thought", "tag_ids": [tag["id"]], "private": true}),
    );
    assert_eq!(tagged["inbox"], false);
    assert_eq!(tagged["private"], true);
    let id = tagged["id"].as_i64().unwrap();
    let tags = call(&db, "tags_of_entry", json!({"entry_id": id}));
    assert_eq!(tags.as_array().unwrap().len(), 1);

    // A bad tag writes nothing.
    assert!(dispatch(&db, "create_entry", json!({"text": "x", "tag_ids": [999]})).is_err());
    assert_eq!(
        call(&db, "list_entries", Value::Null)
            .as_array()
            .unwrap()
            .len(),
        2
    );
}

#[test]
fn recent_entries_are_newest_first_with_current_text() {
    let db = db();
    let a = call(&db, "create_entry", json!({"text": "first"}));
    call(&db, "create_entry", json!({"text": "second"}));
    call(&db, "create_entry", json!({"text": "third"}));
    call(
        &db,
        "update_entry",
        json!({"id": a["id"], "patch": {"text": "first fixed"}}),
    );
    let gone = call(&db, "create_entry", json!({"text": "gone"}));
    call(&db, "delete_entry", json!({"id": gone["id"]}));

    let recent = call(&db, "recent_entries", json!({"limit": 3}));
    let texts: Vec<&str> = recent
        .as_array()
        .unwrap()
        .iter()
        .map(|e| e["text"].as_str().unwrap())
        .collect();
    assert_eq!(texts, ["third", "second", "first fixed"]);
}

#[test]
fn chips_are_pinned_first_then_most_used_max_eight() {
    let db = db();
    let mut ids = vec![];
    for n in 0..10 {
        let t = call(&db, "create_tag", json!({"name": format!("t{n}")}));
        ids.push(t["id"].as_i64().unwrap());
    }
    // t3 used twice, t5 once, t9 pinned but never used.
    for text in ["a", "b"] {
        call(
            &db,
            "create_entry",
            json!({"text": text, "tag_ids": [ids[3]]}),
        );
    }
    call(
        &db,
        "create_entry",
        json!({"text": "c", "tag_ids": [ids[5]]}),
    );
    call(&db, "set_tag_pinned", json!({"id": ids[9], "pinned": true}));

    let chips = call(&db, "chip_tags", Value::Null);
    let names: Vec<&str> = chips
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(names.len(), 8);
    assert_eq!(&names[..3], ["t9", "t3", "t5"]);
}

#[test]
fn find_tags_puts_prefix_matches_first_and_ignores_case() {
    let db = db();
    for n in ["Workshop", "homework", "work", "Plans"] {
        call(&db, "create_tag", json!({"name": n}));
    }
    let found = call(&db, "find_tags", json!({"text": "WORK"}));
    let names: Vec<&str> = found
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, ["work", "Workshop", "homework"]);
    // Wildcard characters are plain text.
    assert!(
        call(&db, "find_tags", json!({"text": "%"}))
            .as_array()
            .unwrap()
            .is_empty()
    );
    // Empty text lists tags.
    assert_eq!(
        call(&db, "find_tags", json!({})).as_array().unwrap().len(),
        4
    );
}

#[test]
fn find_or_create_tag_reuses_a_name_in_any_case() {
    let db = db();
    let a = call(&db, "find_or_create_tag", json!({"name": " Work "}));
    let b = call(&db, "find_or_create_tag", json!({"name": "work"}));
    assert_eq!(a["id"], b["id"]);
    assert_eq!(a["name"], "Work");
    assert_eq!(
        call(&db, "list_tags", Value::Null)
            .as_array()
            .unwrap()
            .len(),
        1
    );
    assert!(dispatch(&db, "find_or_create_tag", json!({"name": "  "})).is_err());
}

#[test]
fn inbox_toggle_keeps_a_tagged_entry_in_the_inbox() {
    let db = db();
    let tag = call(&db, "create_tag", json!({"name": "work"}));
    let kept = call(
        &db,
        "create_entry",
        json!({"text": "unsure", "tag_ids": [tag["id"]], "inbox": true}),
    );
    assert_eq!(kept["inbox"], true);
    let id = kept["id"].as_i64().unwrap();
    assert_eq!(
        call(&db, "tags_of_entry", json!({"entry_id": id}))
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn browse_lists_search_sort_and_private() {
    let db = db();
    let a = call(&db, "create_entry", json!({"text": "Alpha report"}))["id"]
        .as_i64()
        .unwrap();
    let b = call(
        &db,
        "create_entry",
        json!({"text": "Beta call", "inbox": true}),
    )["id"]
        .as_i64()
        .unwrap();
    let c = call(
        &db,
        "create_entry",
        json!({"text": "Secret plan", "private": true}),
    )["id"]
        .as_i64()
        .unwrap();
    let t = call(&db, "find_or_create_tag", json!({"name": "Zeta"}))["id"]
        .as_i64()
        .unwrap();
    call(&db, "attach_tag", json!({"entry_id": a, "tag_id": t}));
    call(&db, "set_status", json!({"id": b, "status": "waiting"}));

    let n = |v: Value| v.as_array().unwrap().len();
    assert_eq!(n(call(&db, "browse", json!({"list": "open"}))), 2);
    assert_eq!(n(call(&db, "browse", json!({"list": "waiting"}))), 1);
    assert_eq!(n(call(&db, "browse", json!({"list": "inbox"}))), 3);
    assert_eq!(n(call(&db, "browse", Value::Null)), 3);

    let found = call(&db, "browse", json!({"query": "alph"}));
    assert_eq!(found[0]["text"], "Alpha report");
    assert_eq!(found[0]["tags"], json!(["Zeta"]));

    // Tagged entry sorts first by tag; untagged ones last.
    let by_tag = call(&db, "browse", json!({"sort": "tag"}));
    assert_eq!(by_tag[0]["id"], a);

    // Private text never leaves the core.
    let all = call(&db, "browse", Value::Null);
    let secret = all
        .as_array()
        .unwrap()
        .iter()
        .find(|r| r["id"] == c)
        .unwrap();
    assert_eq!(secret["text"], "Private entry");
    assert_eq!(secret["private"], true);

    // Done list: closed within 30 days only.
    call(&db, "set_status", json!({"id": a, "status": "done"}));
    assert_eq!(n(call(&db, "browse", json!({"list": "done"}))), 1);
}

#[test]
fn detail_hand_off_delete_and_restore() {
    let db = db();
    let id = call(&db, "create_entry", json!({"text": "Ask Sam"}))["id"]
        .as_i64()
        .unwrap();
    let t = call(&db, "find_or_create_tag", json!({"name": "Work"}))["id"]
        .as_i64()
        .unwrap();
    call(&db, "attach_tag", json!({"entry_id": id, "tag_id": t}));

    let d = call(&db, "detail", json!({"id": id}));
    assert_eq!(d["text"], "Ask Sam");
    assert_eq!(d["tags"][0]["name"], "Work");

    // Handing off sets Waiting; taking back reopens and clears the fields.
    let e = call(
        &db,
        "hand_off",
        json!({"id": id, "to": " Sam ", "follow_up_at": 5000}),
    );
    assert_eq!(e["status"], "waiting");
    assert_eq!(e["handed_to"], "Sam");
    assert_eq!(e["follow_up_at"], 5000);
    let e = call(&db, "take_back", json!({"id": id}));
    assert_eq!(e["status"], "open");
    assert!(e["handed_to"].is_null() && e["follow_up_at"].is_null());

    // Delete hides it from every list and parks it in Deleted; restore brings it back.
    call(&db, "delete_entry", json!({"id": id}));
    let n = |v: Value| v.as_array().unwrap().len();
    assert_eq!(n(call(&db, "browse", json!({"list": "all"}))), 0);
    assert_eq!(n(call(&db, "browse", json!({"list": "deleted"}))), 1);
    call(&db, "restore_entry", json!({"id": id}));
    assert_eq!(n(call(&db, "browse", json!({"list": "deleted"}))), 0);
    assert_eq!(n(call(&db, "browse", json!({"list": "all"}))), 1);

    // One row by id, from any list, with its tags.
    let r = call(&db, "row", json!({"id": id}));
    assert_eq!(r["id"], id);
    assert!(r["tags"].is_array());

    // History saw the hand-off, status changes and delete.
    let h = call(&db, "history", json!({"id": id}));
    let fields: Vec<&str> = h
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["field"].as_str().unwrap())
        .collect();
    assert!(fields.contains(&"handed_to") && fields.contains(&"deleted_at"));

    // A private entry's text is withheld in the detail too.
    let p = call(
        &db,
        "create_entry",
        json!({"text": "Hidden", "private": true}),
    )["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        call(&db, "detail", json!({"id": p}))["text"],
        "Private entry"
    );
}

#[test]
fn tag_counts_and_colors_and_tag_filter() {
    let db = db();
    let id = |v: &Value| v["id"].clone();
    let work = call(&db, "create_tag", json!({"name": "Work"}));
    let proj = call(&db, "create_tag", json!({"name": "Proj"}));
    let other = call(&db, "create_tag", json!({"name": "Home"}));
    call(
        &db,
        "set_tag_color",
        json!({"id": id(&work), "color": "#aa0000"}),
    );
    let e1 = call(
        &db,
        "create_entry",
        json!({"text": "one", "tag_ids": [id(&proj)]}),
    );
    let e2 = call(
        &db,
        "create_entry",
        json!({"text": "two", "tag_ids": [id(&work), id(&other)]}),
    );
    let _ = (e1, e2);

    let tree = call(&db, "tag_counts", Value::Null);
    let node = |name: &str| {
        tree.as_array()
            .unwrap()
            .iter()
            .find(|t| t["name"] == name)
            .unwrap()
            .clone()
    };
    assert_eq!(node("Work")["count"], 1);
    assert_eq!(node("Proj")["count"], 1);
    assert_eq!(node("Work")["color"], "#aa0000");
    assert_eq!(node("Home")["color"], "#80C896"); // N7: stored default

    let n = |v: Value| v.as_array().unwrap().len();
    assert_eq!(n(call(&db, "browse", json!({"tag_ids": [id(&work)]}))), 1);
    assert_eq!(n(call(&db, "browse", json!({"tag_ids": [id(&proj)]}))), 1);
    assert_eq!(
        n(call(
            &db,
            "browse",
            json!({"tag_ids": [id(&work), id(&other)]})
        )),
        1
    );
}

#[test]
fn tag_delete_restore_and_bad_color() {
    let db = db();
    let a = call(&db, "create_tag", json!({"name": "A"}));
    let b = call(&db, "create_tag", json!({"name": "B"}));
    assert!(dispatch(&db, "set_tag_color", json!({"id": a["id"], "color": "red"})).is_err());

    call(&db, "delete_tag", json!({"id": b["id"]}));
    let left = call(&db, "tag_counts", Value::Null);
    assert_eq!(left.as_array().unwrap().len(), 1);
    // The name is free while B is deleted; restoring fails while it is taken.
    call(&db, "create_tag", json!({"name": "b"}));
    assert!(dispatch(&db, "restore_tag", json!({"id": b["id"]})).is_err());
}

#[test]
fn import_file_through_the_api() {
    let db = db();
    let r = call(
        &db,
        "import_file",
        json!({"name": "x.txt", "content": "a\nb\na"}),
    );
    assert_eq!(r, json!({"added": 2, "skipped": 1, "failed": 0}));
    let err = dispatch(&db, "import_file", json!({"name": "x.exe", "content": "a"}));
    assert!(err.is_err());
}

#[test]
fn reveal_returns_text_only_for_private_entries() {
    let db = db();
    let p = call(
        &db,
        "create_entry",
        json!({"text": "Secret plan", "private": true}),
    )["id"]
        .as_i64()
        .unwrap();
    let open = call(&db, "create_entry", json!({"text": "Plain"}))["id"]
        .as_i64()
        .unwrap();

    let r = call(&db, "reveal", json!({"id": p}));
    assert_eq!(r["text"], "Secret plan");

    assert!(dispatch(&db, "reveal", json!({"id": open})).is_err());

    // Lists and detail still withhold it; search finds it by its real text.
    let rows = call(
        &db,
        "browse",
        json!({"list": "all", "query": "Secret", "sort": "created", "tag_ids": []}),
    );
    assert_eq!(rows.as_array().unwrap().len(), 1);
    assert_eq!(rows[0]["text"], "Private entry");
    assert_eq!(
        call(&db, "detail", json!({"id": p}))["text"],
        "Private entry"
    );
}

#[test]
fn review_brief_and_goto_commands() {
    let db = db();
    call(&db, "create_entry", json!({"text": "Check wording"}));
    // A new untagged entry is in the Inbox, so it needs review.
    assert_eq!(call(&db, "review_count", json!({})), 1);
    let rows = call(&db, "review", json!({}));
    assert_eq!(rows[0]["reason"], "inbox");

    let b = call(&db, "brief", json!({"today_end": 2_000, "soon_end": 9_000}));
    assert_eq!(b["due"].as_array().unwrap().len(), 0);

    let day = json!({"today": "2026-11-18", "hour": 9});
    assert_eq!(call(&db, "brief_due", day.clone()), true);
    call(
        &db,
        "brief_answer",
        json!({"today": "2026-11-18", "answer": "not_today"}),
    );
    assert_eq!(call(&db, "brief_due", day), false);
    assert!(matches!(
        dispatch(&db, "brief_answer", json!({"today": "2026-11-18"})),
        Err(ApiError::BadArgs { .. })
    ));

    call(&db, "goto_set", json!({"target": "brief"}));
    assert_eq!(call(&db, "goto_take", json!({})), "brief");
    assert_eq!(call(&db, "goto_take", json!({})), Value::Null);
}

#[test]
fn chips_after_pinned_go_by_latest_use_then_by_count() {
    use std::sync::atomic::{AtomicI64, Ordering};
    static NOW: AtomicI64 = AtomicI64::new(1_000);
    let mut db = Db::open_in_memory().unwrap();
    db.set_clock(|| NOW.load(Ordering::SeqCst));
    let mut ids = vec![];
    for n in ["old-busy", "new-once", "mid", "unused"] {
        let t = call(&db, "create_tag", json!({"name": n}));
        ids.push(t["id"].as_i64().unwrap());
    }
    // old-busy: three entries early. mid: one entry. new-once: one entry, last.
    for (at, tag) in [(1_000, 0), (1_001, 0), (1_002, 0), (2_000, 2), (3_000, 1)] {
        NOW.store(at, Ordering::SeqCst);
        call(
            &db,
            "create_entry",
            json!({"text": "x", "tag_ids": [ids[tag]]}),
        );
    }
    let chips = call(&db, "chip_tags", Value::Null);
    let names: Vec<&str> = chips
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .filter(|n| *n != "ToPhone") // seeded by migration 019, never used here
        .collect();
    assert_eq!(names, ["new-once", "mid", "old-busy", "unused"]);
}

#[test]
fn due_and_follow_up_come_in_with_the_entry() {
    let db = db();
    let e = call(
        &db,
        "create_entry",
        json!({"text": "ring back", "follow_up_at": 5_000}),
    );
    assert_eq!(e["follow_up_at"], 5_000);
    let d = call(
        &db,
        "parse_due",
        json!({"spec": "fri", "today": "2026-11-18"}),
    );
    assert_eq!(d, "2026-11-20");
    let d = call(
        &db,
        "parse_due",
        json!({"spec": "soon", "today": "2026-11-18"}),
    );
    assert_eq!(d, Value::Null);
}

#[test]
fn important_and_due_entries_go_to_the_top() {
    let db = db();
    let plain = call(&db, "create_entry", json!({"text": "plain"}));
    let important = call(
        &db,
        "create_entry",
        json!({"text": "important", "important": true}),
    );
    let urgent = call(
        &db,
        "create_entry",
        json!({"text": "urgent", "important": true, "follow_up_at": 1}),
    );
    assert_eq!(important["important"], true);
    assert_eq!(plain["important"], false);
    // Newest first would give [important, plain]; the due important one leads.
    let rows = call(&db, "browse", json!({"list": "all"}));
    let texts: Vec<&str> = rows
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["text"].as_str().unwrap())
        .collect();
    assert_eq!(texts[0], "urgent");
    assert_eq!(urgent["important"], true);
    // Important without a due date does not jump the queue.
    assert_eq!(texts[1], "important");
}

#[test]
fn sidebar_counts_follow_the_selected_status() {
    let db = db();
    let tag = call(&db, "create_tag", json!({"name": "Work"}));
    let t = tag["id"].clone();
    let person = call(&db, "find_or_create_person", json!({"name": "Anna"}));
    let p = person["id"].clone();
    let open = call(&db, "create_entry", json!({"text": "a", "tag_ids": [t]}));
    let done = call(&db, "create_entry", json!({"text": "b", "tag_ids": [t]}));
    let gone = call(&db, "create_entry", json!({"text": "c", "tag_ids": [t]}));
    for e in [&open, &done, &gone] {
        call(
            &db,
            "attach_person",
            json!({"entry_id": e["id"], "person_id": p}),
        );
    }
    call(
        &db,
        "set_status",
        json!({"id": done["id"], "status": "done"}),
    );
    call(&db, "delete_entry", json!({"id": gone["id"]}));
    let tag_count = |list: Value| call(&db, "tag_counts", list)[0]["count"].as_i64().unwrap();
    let person_count = |list: Value| {
        call(&db, "person_counts", list)[0]["count"]
            .as_i64()
            .unwrap()
    };
    assert_eq!(tag_count(json!({"list": "all"})), 1);
    assert_eq!(person_count(json!({"list": "all"})), 1);
    assert_eq!(tag_count(json!({"list": "done"})), 1);
    assert_eq!(person_count(json!({"list": "deleted"})), 1);
    assert_eq!(tag_count(json!({"list": "waiting"})), 0);
}

#[test]
fn phone_lines_are_imported_once_and_keep_their_time() {
    let db = db();
    let first = call(
        &db,
        "create_entry",
        json!({"text": "call Frank", "source": "phone", "phone_id": "abcd1234", "phone_created": 1000}),
    );
    assert_eq!(first["created_at"], 1000);
    assert_eq!(first["source"], "phone");
    let seen = call(&db, "phone_seen", json!({"ids": ["abcd1234", "other000"]}));
    assert_eq!(seen, json!(["abcd1234"]));
    // The same phone id cannot be imported a second time, and nothing is left behind.
    let before = call(&db, "list_entries", json!({}))
        .as_array()
        .map(Vec::len);
    assert!(
        dispatch(
            &db,
            "create_entry",
            json!({"text": "again", "source": "phone", "phone_id": "abcd1234", "phone_created": 1000}),
        )
        .is_err()
    );
    assert_eq!(
        call(&db, "list_entries", json!({}))
            .as_array()
            .map(Vec::len),
        before
    );
}

#[test]
fn hidden_tags_and_persons_leave_the_chips_but_stay_typeable() {
    let db = db();
    let keep = call(&db, "create_tag", json!({"name": "keep"}));
    let gone = call(&db, "create_tag", json!({"name": "gone"}));
    let gone_id = gone["id"].as_i64().unwrap();
    assert_eq!(gone["hidden"], json!(false));

    let hidden = call(
        &db,
        "set_tag_hidden",
        json!({"id": gone_id, "hidden": true}),
    );
    assert_eq!(hidden["hidden"], json!(true));
    let chips = call(&db, "chip_tags", Value::Null);
    let names: Vec<&str> = chips
        .as_array()
        .unwrap()
        .iter()
        .map(|t| t["name"].as_str().unwrap())
        .collect();
    assert_eq!(names, [keep["name"].as_str().unwrap()]);
    // Typing still finds it.
    let found = call(&db, "find_tags", json!({"text": "gon"}));
    assert_eq!(found.as_array().unwrap().len(), 1);
    // The tag tree still lists it, flagged, with its count.
    let tree = call(&db, "tag_counts", Value::Null);
    assert!(
        tree.as_array()
            .unwrap()
            .iter()
            .any(|t| t["hidden"] == json!(true))
    );

    let shown = call(
        &db,
        "set_tag_hidden",
        json!({"id": gone_id, "hidden": false}),
    );
    assert_eq!(shown["hidden"], json!(false));
    assert_eq!(
        call(&db, "chip_tags", Value::Null)
            .as_array()
            .unwrap()
            .len(),
        2
    );

    let p = call(&db, "find_or_create_person", json!({"name": "Ann"}));
    let pid = p["id"].as_i64().unwrap();
    let hp = call(&db, "set_person_hidden", json!({"id": pid, "hidden": true}));
    assert_eq!(hp["hidden"], json!(true));
    let persons = call(&db, "list_persons", Value::Null);
    assert_eq!(persons[0]["hidden"], json!(true));
    assert!(
        call(&db, "chip_persons", Value::Null)
            .as_array()
            .unwrap()
            .is_empty()
    );
    assert_eq!(
        call(&db, "find_persons", json!({"text": "An"}))
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn folders_group_tags_and_persons_and_deleting_keeps_the_members() {
    let db = db();
    let work = call(&db, "create_folder", json!({"kind": "tag", "name": "Work"}));
    let wid = work["id"].as_i64().unwrap();
    assert_eq!(work["collapsed"], json!(false));
    // Same name again (any case) in the same kind is refused; another kind is fine.
    assert!(dispatch(&db, "create_folder", json!({"kind": "tag", "name": "work"})).is_err());
    let people = call(
        &db,
        "create_folder",
        json!({"kind": "person", "name": "Work"}),
    );
    let pid = people["id"].as_i64().unwrap();

    let a = call(&db, "create_tag", json!({"name": "a"}))["id"]
        .as_i64()
        .unwrap();
    let b = call(&db, "create_tag", json!({"name": "b"}))["id"]
        .as_i64()
        .unwrap();
    let ann = call(&db, "find_or_create_person", json!({"name": "Ann"}))["id"]
        .as_i64()
        .unwrap();
    assert_eq!(
        call(&db, "set_tag_folder", json!({"id": a, "folder_id": wid}))["folder_id"],
        wid
    );
    call(&db, "set_tag_folder", json!({"id": b, "folder_id": wid}));
    // A tag cannot go into a person folder and the other way round.
    assert!(dispatch(&db, "set_tag_folder", json!({"id": a, "folder_id": pid})).is_err());
    assert!(
        dispatch(
            &db,
            "set_person_folder",
            json!({"id": ann, "folder_id": wid})
        )
        .is_err()
    );
    call(
        &db,
        "set_person_folder",
        json!({"id": ann, "folder_id": pid}),
    );

    // One entry with both tags counts once; the person folder counts it too.
    let e = call(&db, "create_entry", json!({"text": "x"}))["id"]
        .as_i64()
        .unwrap();
    call(&db, "attach_tag", json!({"entry_id": e, "tag_id": a}));
    call(&db, "attach_tag", json!({"entry_id": e, "tag_id": b}));
    call(
        &db,
        "attach_person",
        json!({"entry_id": e, "person_id": ann}),
    );
    let nodes = call(&db, "folder_nodes", json!({"kind": "tag"}));
    assert_eq!(nodes.as_array().unwrap().len(), 1);
    assert_eq!(nodes[0]["count"], 1);
    let pnodes = call(&db, "folder_nodes", json!({"kind": "person"}));
    assert_eq!(pnodes[0]["count"], 1);
    // The count follows the selected status.
    call(&db, "set_status", json!({"id": e, "status": "done"}));
    let done = call(&db, "folder_nodes", json!({"kind": "tag", "list": "open"}));
    assert_eq!(done[0]["count"], 0);

    // Open and closed is stored; rename works.
    assert_eq!(
        call(
            &db,
            "set_folder_collapsed",
            json!({"id": wid, "collapsed": true})
        )["collapsed"],
        true
    );
    assert_eq!(
        call(&db, "rename_folder", json!({"id": wid, "name": "Projects"}))["name"],
        "Projects"
    );

    // Deleting the folder sends the members back to the top; the tags live on.
    call(&db, "delete_folder", json!({"id": wid}));
    let tags = call(&db, "list_tags", Value::Null);
    assert_eq!(tags.as_array().unwrap().len(), 2);
    assert!(
        tags.as_array()
            .unwrap()
            .iter()
            .all(|t| t["folder_id"].is_null())
    );
    assert_eq!(
        call(&db, "folder_nodes", json!({"kind": "tag"}))
            .as_array()
            .unwrap()
            .len(),
        0
    );
    // Undo: restore, then refile.
    call(&db, "restore_folder", json!({"id": wid}));
    call(&db, "set_tag_folder", json!({"id": a, "folder_id": wid}));
    let filed = call(&db, "list_tags", Value::Null);
    assert!(
        filed
            .as_array()
            .unwrap()
            .iter()
            .any(|t| t["id"] == a && t["folder_id"] == wid)
    );
}

#[test]
fn folders_reorder_within_their_kind() {
    let db = db();
    let ids: Vec<i64> = ["one", "two", "three"]
        .iter()
        .map(|n| {
            call(&db, "create_folder", json!({"kind": "tag", "name": n}))["id"]
                .as_i64()
                .unwrap()
        })
        .collect();
    call(
        &db,
        "reorder_folder",
        json!({"id": ids[2], "target_id": ids[0], "after": false}),
    );
    let names: Vec<String> = call(&db, "folder_nodes", json!({"kind": "tag"}))
        .as_array()
        .unwrap()
        .iter()
        .map(|f| f["name"].as_str().unwrap().to_string())
        .collect();
    assert_eq!(names, ["three", "one", "two"]);
    let other = call(&db, "create_folder", json!({"kind": "person", "name": "p"}))["id"]
        .as_i64()
        .unwrap();
    assert!(
        dispatch(
            &db,
            "reorder_folder",
            json!({"id": other, "target_id": ids[0], "after": true})
        )
        .is_err()
    );
}

#[test]
fn a_folder_filter_matches_any_of_its_tags_and_combines_with_the_other_filters() {
    let db = db();
    let f = call(&db, "create_folder", json!({"kind": "tag", "name": "Work"}))["id"]
        .as_i64()
        .unwrap();
    let a = call(&db, "create_tag", json!({"name": "a"}))["id"]
        .as_i64()
        .unwrap();
    let b = call(&db, "create_tag", json!({"name": "b"}))["id"]
        .as_i64()
        .unwrap();
    let outside = call(&db, "create_tag", json!({"name": "c"}))["id"]
        .as_i64()
        .unwrap();
    for t in [a, b] {
        call(&db, "set_tag_folder", json!({"id": t, "folder_id": f}));
    }
    let make = |text: &str, tags: &[i64]| {
        let e = call(&db, "create_entry", json!({"text": text}))["id"]
            .as_i64()
            .unwrap();
        for t in tags {
            call(&db, "attach_tag", json!({"entry_id": e, "tag_id": t}));
        }
    };
    make("only a", &[a]);
    make("only b", &[b]);
    make("a and c", &[a, outside]);
    make("outside", &[outside]);
    make("none", &[]);
    let texts = |args: Value| -> Vec<String> {
        let mut v: Vec<String> = call(&db, "browse", args)
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["text"].as_str().unwrap().to_string())
            .collect();
        v.sort();
        v
    };
    // Any tag in the folder.
    assert_eq!(
        texts(json!({"tag_folder_ids": [f]})),
        ["a and c", "only a", "only b"]
    );
    // Together with a tag filter (AND).
    assert_eq!(
        texts(json!({"tag_folder_ids": [f], "tag_ids": [outside]})),
        ["a and c"]
    );
    // An empty folder matches nothing.
    let empty = call(
        &db,
        "create_folder",
        json!({"kind": "tag", "name": "Empty"}),
    )["id"]
        .as_i64()
        .unwrap();
    assert!(texts(json!({"tag_folder_ids": [empty]})).is_empty());
}

#[test]
fn a_folder_can_be_hidden_and_shown_again() {
    let db = db();
    let f = call(&db, "create_folder", json!({"kind": "tag", "name": "Work"}));
    let id = f["id"].as_i64().unwrap();
    assert_eq!(f["hidden"], json!(false));
    let hidden = call(&db, "set_folder_hidden", json!({"id": id, "hidden": true}));
    assert_eq!(hidden["hidden"], json!(true));
    let nodes = call(&db, "folder_nodes", json!({"kind": "tag", "list": "all"}));
    assert_eq!(nodes[0]["hidden"], json!(true));
    let shown = call(&db, "set_folder_hidden", json!({"id": id, "hidden": false}));
    assert_eq!(shown["hidden"], json!(false));
}

#[test]
fn saved_view_commands_round_trip() {
    let db = db();
    let tag = call(&db, "create_tag", json!({"name": "work"}));
    let tag_id = tag["id"].as_i64().unwrap();
    let v = call(
        &db,
        "create_view",
        json!({"name": "Work open", "list": "open", "tag_ids": [tag_id]}),
    );
    assert_eq!(v["name"], "Work open");
    assert_eq!(v["list"], "open");
    assert_eq!(v["tag_ids"], json!([tag_id]));
    assert_eq!(v["person_ids"], json!([]));

    let id = v["id"].as_i64().unwrap();
    let v = call(&db, "update_view", json!({"id": id, "list": "waiting"}));
    assert_eq!(v["list"], "waiting");
    assert_eq!(v["tag_ids"], json!([]));
    let v = call(&db, "rename_view", json!({"id": id, "name": "Later"}));
    assert_eq!(v["name"], "Later");

    call(&db, "delete_view", json!({"id": id}));
    assert_eq!(call(&db, "list_views", Value::Null), json!([]));
    call(&db, "restore_view", json!({"id": id}));
    assert_eq!(
        call(&db, "list_views", Value::Null)
            .as_array()
            .unwrap()
            .len(),
        1
    );
}

#[test]
fn snapshot_undo_preserves_schedule_and_rolls_back_bad_restore() {
    let db = db();
    let id = db.create_entry("original", "test").unwrap();
    let tag = db.create_tag("undo tag").unwrap();
    db.attach_tag(id, tag).unwrap();
    let schedule = db
        .set_recurrence(id, crate_rule("monday"), "2026-11-24")
        .unwrap()
        .unwrap();
    let before = db.get_entry(id).unwrap();
    let snapshot = json!({
        "status": before.status, "private": before.private, "inbox": before.inbox,
        "important": before.important, "follow_up_at": before.follow_up_at,
        "snooze_until": before.snooze_until, "snooze_never": before.snooze_never,
        "handed_to": before.handed_to, "timing_at": before.timing_at,
        "closed_at": before.closed_at, "deleted_at": before.deleted_at,
        "tags": [tag], "persons": [], "schedule": schedule
    });
    db.set_recurrence(id, crate_rule("daily"), "2026-12-03")
        .unwrap();
    db.detach_tag(id, tag).unwrap();
    db.update_entry(
        id,
        &tinkerbell_core::entry::EntryPatch {
            text: Some("edited".into()),
            important: Some(true),
            ..Default::default()
        },
    )
    .unwrap();
    let expected = db.entry_snapshot(id).unwrap();
    let mut invalid = snapshot.clone();
    invalid["schedule"]["next_date"] = json!("invalid");
    assert!(
        dispatch(
            &db,
            "restore_entry",
            json!({"id": id, "snapshot": invalid, "expected": expected}),
        )
        .is_err()
    );
    assert!(db.get_entry(id).unwrap().important);
    assert!(db.tags_of_entry(id).unwrap().is_empty());
    call(
        &db,
        "restore_entry",
        json!({"id": id, "snapshot": snapshot, "expected": expected}),
    );
    assert_eq!(db.schedule_of_entry(id).unwrap().unwrap(), schedule);
    assert_eq!(db.get_entry(id).unwrap().text, "edited");
    assert!(!db.get_entry(id).unwrap().important);
    assert_eq!(db.tags_of_entry(id).unwrap()[0].id, tag);
    assert_eq!(db.get_tag(tag).unwrap().use_count, 1);
    assert!(
        dispatch(
            &db,
            "restore_entry",
            json!({"id": id, "snapshot": snapshot, "expected": expected}),
        )
        .is_err()
    );
}

fn crate_rule(spec: &str) -> Option<tinkerbell_core::recurrence::Rule> {
    tinkerbell_core::recurrence::Rule::parse(spec, "2026-11-24")
}

/// RF3: every failure carries a short code the UI maps to a plain sentence.
#[test]
fn failures_carry_codes() {
    let db = db();
    let code = |name: &str, args: Value| dispatch(&db, name, args).unwrap_err().code();
    assert_eq!(code("no_such_command", Value::Null), "unknown_command");
    assert_eq!(code("create_entry", json!({"text": 5})), "bad_args");
    assert_eq!(code("create_entry", json!({"text": "  "})), "empty_text");
    assert_eq!(code("get_entry", json!({"id": 9999})), "not_found");
    call(&db, "create_tag", json!({"name": "Work"}));
    assert_eq!(code("create_tag", json!({"name": "work"})), "duplicate_tag");
    assert_eq!(
        code("create_tag", json!({"name": "important"})),
        "system_tag"
    );

    let failure = dispatch(&db, "get_entry", json!({"id": 9999}))
        .unwrap_err()
        .to_json();
    assert_eq!(failure["code"], "not_found");
    assert!(failure["message"].is_string());
}

#[test]
fn find_bar_matches_tag_names_and_hash_means_tag_only() {
    let db = db();
    let mk = |text: &str| {
        call(&db, "create_entry", json!({"text": text}))["id"]
            .as_i64()
            .unwrap()
    };
    let a = mk("Water the plants");
    let b = mk("Abcd lunch plan");
    let c = mk("Plain note");
    let t = call(&db, "find_or_create_tag", json!({"name": "ABCD"}))["id"]
        .as_i64()
        .unwrap();
    call(&db, "attach_tag", json!({"entry_id": a, "tag_id": t}));
    let ids = |q: &str| -> Vec<i64> {
        call(&db, "browse", json!({"list": "all", "query": q}))
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["id"].as_i64().unwrap())
            .collect()
    };
    // A plain word finds the tag carrier and the text match.
    let plain = ids("abcd");
    assert!(plain.contains(&a) && plain.contains(&b) && !plain.contains(&c));
    // "#" means tag only.
    assert_eq!(ids("#abcd"), vec![a]);
    assert_eq!(ids("#AbCd"), vec![a]);
    // A tag matches by its whole name, not a prefix.
    assert!(ids("#ab").is_empty());
    // Every word must match.
    assert_eq!(ids("#abcd water"), vec![a]);
    assert!(ids("#abcd lunch").is_empty());
    // A lone "#" does not hide everything.
    assert_eq!(ids("#").len(), 3);
}

#[test]
fn snoozing_a_review_entry_takes_it_out_of_review() {
    let db = db();
    let id = call(
        &db,
        "create_entry",
        json!({"text": "From the phone", "inbox": true}),
    )["id"]
        .as_i64()
        .unwrap();
    let in_inbox = |db: &Db| {
        call(db, "browse", json!({"list": "inbox"}))
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["id"].as_i64() == Some(id))
    };
    assert!(in_inbox(&db));
    // Editing the text alone keeps it in Review.
    call(
        &db,
        "update_entry",
        json!({"id": id, "patch": {"text": "From the phone 2"}}),
    );
    assert!(in_inbox(&db));
    // A snooze sorts it out.
    call(
        &db,
        "update_entry",
        json!({"id": id, "patch": {"snooze_until": 5_000}}),
    );
    assert!(!in_inbox(&db));
}

/// AP4: Spark's capture lands whole or not at all, and nests in the steps that are atomic alone.
#[test]
fn capture_is_one_write() {
    let db = db();
    let rule = serde_json::to_value(crate_rule("daily").unwrap()).unwrap();
    let e = call(
        &db,
        "create_entry",
        json!({"text": "Water the plants", "repeat": rule, "today": "2026-11-24", "description": "the big ones"}),
    );
    let id = e["id"].as_i64().unwrap();
    let got = db.get_entry(id).unwrap();
    assert_eq!(got.description, "the big ones");
    assert!(
        db.schedule_of_entry(id).unwrap().is_some(),
        "the repeat is part of the same write"
    );

    // A repeat without a date fails, and the entry is not left behind.
    let before = call(&db, "list_entries", Value::Null)
        .as_array()
        .unwrap()
        .len();
    assert!(
        dispatch(
            &db,
            "create_entry",
            json!({"text": "Half a capture", "repeat": rule})
        )
        .is_err()
    );
    let after = call(&db, "list_entries", Value::Null)
        .as_array()
        .unwrap()
        .len();
    assert_eq!(before, after, "a failed capture writes nothing");
}

/// AP10, `docs/ui-ux.md` "Filters" (confirmed 2026-12-07): tag and person filters add up (AND),
/// the status is one more filter, and All open is open or waiting, never done or deleted.
#[test]
fn ui_rule_filters_add_up_and_all_open_is_open() {
    let db = db();
    let id = |v: Value| v["id"].as_i64().unwrap();
    let tag = id(call(&db, "find_or_create_tag", json!({"name": "Garden"})));
    let other = id(call(&db, "find_or_create_tag", json!({"name": "Kitchen"})));
    let ann = id(call(&db, "find_or_create_person", json!({"name": "Ann"})));
    let make = |text: &str, tags: &[i64], people: &[i64]| {
        let e = id(call(&db, "create_entry", json!({"text": text})));
        for t in tags {
            call(&db, "attach_tag", json!({"entry_id": e, "tag_id": t}));
        }
        for p in people {
            call(&db, "attach_person", json!({"entry_id": e, "person_id": p}));
        }
        e
    };
    let both = make("Plant the roses", &[tag], &[ann]);
    let tag_only = make("Rake the leaves", &[tag], &[]);
    let person_only = make("Call about the fence", &[], &[ann]);
    let two_tags = make("Fix the tap by the herbs", &[tag, other], &[ann]);
    let waiting = make("Wait for the seeds", &[tag], &[ann]);
    call(
        &db,
        "set_status",
        json!({"id": waiting, "status": "waiting"}),
    );
    let done = make("Water the lawn", &[tag], &[ann]);
    call(&db, "set_status", json!({"id": done, "status": "done"}));
    let gone = make("Paint the shed", &[tag], &[ann]);
    call(&db, "delete_entry", json!({"id": gone}));

    let ids = |args: Value| -> Vec<i64> {
        let mut v: Vec<i64> = call(&db, "browse", args)
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["id"].as_i64().unwrap())
            .collect();
        v.sort();
        v
    };
    // Tag AND person: only entries that have both.
    assert_eq!(
        ids(json!({"list": "all", "tag_ids": [tag], "person_ids": [ann]})),
        vec![both, two_tags, waiting]
    );
    // Two tags AND: only the entry with both.
    assert_eq!(
        ids(json!({"list": "all", "tag_ids": [tag, other]})),
        vec![two_tags]
    );
    // The status narrows further.
    assert_eq!(
        ids(json!({"list": "waiting", "tag_ids": [tag], "person_ids": [ann]})),
        vec![waiting]
    );
    // All open: open and waiting, never done or deleted.
    assert_eq!(
        ids(json!({"list": "all"})),
        vec![both, tag_only, person_only, two_tags, waiting]
    );
}
