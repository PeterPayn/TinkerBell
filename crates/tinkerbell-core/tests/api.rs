use serde_json::{Value, json};
use tinkerbell_core::Db;
use tinkerbell_core::api::{ApiError, dispatch};

fn db() -> Db {
    let mut db = Db::open_in_memory().unwrap();
    db.set_clock(|| 1_000);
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
    let spec = call(
        &db,
        "create_tag",
        json!({"name": "spec", "parent_id": work["id"]}),
    );
    let e = call(&db, "create_entry", json!({"text": "Write spec"}));
    call(
        &db,
        "attach_tag",
        json!({"entry_id": e["id"], "tag_id": spec["id"]}),
    );

    let tags = call(&db, "tags_of_entry", json!({"entry_id": e["id"]}));
    assert_eq!(tags[0]["name"], "spec");
    let direct = call(&db, "entries_with_tag", json!({"tag_id": work["id"]}));
    assert_eq!(direct.as_array().unwrap().len(), 0);
    let tree = call(
        &db,
        "entries_with_tag",
        json!({"tag_id": work["id"], "with_children": true}),
    );
    assert_eq!(tree.as_array().unwrap().len(), 1);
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
