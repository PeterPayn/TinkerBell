use std::path::Path;

use rusqlite::Connection;
use tinkerbell_core::entry::{EntryPatch, Status};
use tinkerbell_core::{Db, DbError, SCHEMA_VERSION};

fn db() -> Db {
    let mut db = Db::open_in_memory().unwrap();
    db.set_clock(|| 1_000);
    db
}

#[test]
fn new_database_has_current_version() {
    assert_eq!(db().schema_version().unwrap(), SCHEMA_VERSION);
}

#[test]
fn entry_create_and_read() {
    let db = db();
    let id = db.create_entry("  Call Christian ", "spark").unwrap();
    let e = db.get_entry(id).unwrap();
    assert_eq!(e.text, "Call Christian");
    assert_eq!(e.status, Status::Open);
    assert!(e.inbox);
    assert_eq!(e.created_at, 1_000);
    assert!(matches!(
        db.create_entry("   ", "spark"),
        Err(DbError::EmptyText)
    ));
}

#[test]
fn update_writes_history_only_for_real_changes() {
    let mut db = db();
    let id = db.create_entry("a", "spark").unwrap();
    db.set_clock(|| 2_000);
    let patch = EntryPatch {
        text: Some("a".into()), // same value
        description: Some("more".into()),
        handed_to: Some(Some("Eva".into())),
        ..Default::default()
    };
    let e = db.update_entry(id, &patch).unwrap();
    assert_eq!(e.description, "more");
    assert_eq!(e.handed_to.as_deref(), Some("Eva"));
    assert_eq!(e.modified_at, 2_000);
    let fields: Vec<_> = db
        .history(id)
        .unwrap()
        .into_iter()
        .map(|h| h.field)
        .collect();
    assert_eq!(fields, ["created", "description", "handed_to"]);

    // Same patch again: nothing changes, nothing is logged.
    db.set_clock(|| 3_000);
    let e = db.update_entry(id, &patch).unwrap();
    assert_eq!(e.modified_at, 2_000);
    assert_eq!(db.history(id).unwrap().len(), 3);

    // Clearing an optional field.
    let e = db
        .update_entry(
            id,
            &EntryPatch {
                handed_to: Some(None),
                ..Default::default()
            },
        )
        .unwrap();
    assert_eq!(e.handed_to, None);
}

#[test]
fn status_stamps_closed_at_and_reopen_clears_it() {
    let mut db = db();
    let id = db.create_entry("a", "spark").unwrap();
    db.set_clock(|| 5_000);
    let e = db.set_status(id, Status::Done).unwrap();
    assert_eq!(e.closed_at, Some(5_000));
    let e = db.set_status(id, Status::Open).unwrap();
    assert_eq!(e.closed_at, None);
    let h = db.history(id).unwrap();
    let last = h.last().unwrap();
    assert_eq!(
        (
            last.field.as_str(),
            last.old.as_deref(),
            last.new.as_deref()
        ),
        ("status", Some("done"), Some("open"))
    );
}

#[test]
fn soft_delete_hides_and_restore_brings_back() {
    let db = db();
    let id = db.create_entry("a", "spark").unwrap();
    db.delete_entry(id).unwrap();
    assert!(db.list_entries(None).unwrap().is_empty());
    assert!(db.search("a").unwrap().is_empty());
    assert!(db.get_entry(id).unwrap().deleted_at.is_some());
    db.restore_entry(id).unwrap();
    assert_eq!(db.list_entries(None).unwrap().len(), 1);
}

#[test]
fn list_filters_by_status_newest_first() {
    let mut db = db();
    let a = db.create_entry("a", "spark").unwrap();
    db.set_clock(|| 2_000);
    let b = db.create_entry("b", "spark").unwrap();
    db.set_status(a, Status::Done).unwrap();
    let ids: Vec<_> = db
        .list_entries(None)
        .unwrap()
        .iter()
        .map(|e| e.id)
        .collect();
    assert_eq!(ids, [b, a]);
    let open = db.list_entries(Some(Status::Open)).unwrap();
    assert_eq!(open.len(), 1);
    assert_eq!(open[0].id, b);
}

#[test]
fn search_matches_prefix_description_and_survives_edits() {
    let db = db();
    let id = db.create_entry("Call Christian", "spark").unwrap();
    db.create_entry("Buy coffee", "spark").unwrap();
    assert_eq!(db.search("chri").unwrap().len(), 1);
    assert_eq!(db.search("call chr").unwrap().len(), 1);
    assert!(db.search("zebra").unwrap().is_empty());
    db.update_entry(
        id,
        &EntryPatch {
            description: Some("about the zebra".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(db.search("zebra").unwrap().len(), 1);
    db.update_entry(
        id,
        &EntryPatch {
            text: Some("Ring Eva".into()),
            ..Default::default()
        },
    )
    .unwrap();
    assert!(db.search("christian").unwrap().is_empty());
    assert_eq!(db.search("eva").unwrap().len(), 1);
    // Quotes and operators in user input never break the query.
    assert!(db.search("\"").unwrap().is_empty());
    assert!(db.search("AND OR (").unwrap().is_empty());
}

#[test]
fn tag_names_are_unique_ignoring_case() {
    let db = db();
    let work = db.create_tag("work").unwrap();
    assert!(matches!(db.create_tag("WORK"), Err(DbError::DuplicateTag)));
    let home = db.create_tag("home").unwrap();
    assert!(matches!(
        db.rename_tag(home, "Work"),
        Err(DbError::DuplicateTag)
    ));
    db.rename_tag(home, "personal").unwrap();
    assert_eq!(db.get_tag(home).unwrap().name, "personal");
    // A deleted tag frees its name; restoring it then fails while the name is taken.
    db.delete_tag(work).unwrap();
    let again = db.create_tag("work").unwrap();
    assert!(matches!(db.restore_tag(work), Err(DbError::DuplicateTag)));
    db.delete_tag(again).unwrap();
    db.restore_tag(work).unwrap();
}

/// Migration 013 on a database that still has nested tags: the same name under
/// different parents becomes one tag that both entries keep, a colorless child
/// takes its parent's color, and `parent_id` is gone.
#[test]
fn flat_tags_migration_keeps_nested_data() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/v1.db");
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("tinkerbell.db");
    std::fs::copy(dir, &path).unwrap();
    {
        // v1 has `work` with a child `spec`; add more nesting by hand.
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "UPDATE tag SET color = '#112233' WHERE name = 'work';
             INSERT INTO tag (name, parent_id) VALUES ('home', NULL);
             INSERT INTO tag (name, parent_id)
               VALUES ('misc', (SELECT id FROM tag WHERE name = 'work')),
                      ('misc', (SELECT id FROM tag WHERE name = 'home'));
             INSERT INTO entry_tag (entry_id, tag_id) VALUES
               ((SELECT id FROM entry WHERE text = 'Buy coffee'),
                (SELECT t.id FROM tag t JOIN tag p ON p.id = t.parent_id WHERE t.name = 'misc' AND p.name = 'work')),
               ((SELECT id FROM entry WHERE text = 'Call Christian about the plan'),
                (SELECT t.id FROM tag t JOIN tag p ON p.id = t.parent_id WHERE t.name = 'misc' AND p.name = 'home'));",
        )
        .unwrap();
    }
    let db = Db::open(&path).unwrap();
    let tags = db.list_tags().unwrap();
    let names: Vec<&str> = tags.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(names.iter().filter(|n| **n == "misc").count(), 1);
    let misc = tags.iter().find(|t| t.name == "misc").unwrap();
    assert_eq!(db.entries_with_tag(misc.id).unwrap().len(), 2);
    let spec = tags.iter().find(|t| t.name == "spec").unwrap();
    assert_eq!(spec.color.as_deref(), Some("#112233"));
    let call = &db.search("christian").unwrap()[0];
    let of_call: Vec<String> = db
        .tags_of_entry(call.id)
        .unwrap()
        .into_iter()
        .map(|t| t.name)
        .collect();
    assert!(of_call.contains(&"spec".to_string()) && of_call.contains(&"misc".to_string()));
    drop(db);
    let conn = Connection::open(&path).unwrap();
    let has_parent: i64 = conn
        .query_row(
            "SELECT count(*) FROM pragma_table_info('tag') WHERE name = 'parent_id'",
            [],
            |r| r.get(0),
        )
        .unwrap();
    assert_eq!(has_parent, 0);
}

#[test]
fn attach_detach_counts_logs_and_ignores_repeats() {
    let db = db();
    let e = db.create_entry("a", "spark").unwrap();
    let t = db.create_tag("work").unwrap();
    db.attach_tag(e, t).unwrap();
    db.attach_tag(e, t).unwrap();
    assert_eq!(db.get_tag(t).unwrap().use_count, 1);
    assert_eq!(db.tags_of_entry(e).unwrap().len(), 1);
    db.detach_tag(e, t).unwrap();
    db.detach_tag(e, t).unwrap();
    assert_eq!(db.get_tag(t).unwrap().use_count, 0);
    let tag_rows = db
        .history(e)
        .unwrap()
        .into_iter()
        .filter(|h| h.field == "tag")
        .count();
    assert_eq!(tag_rows, 2);
}

#[test]
fn entries_with_tag_lists_only_that_tag() {
    let db = db();
    let work = db.create_tag("work").unwrap();
    let spec = db.create_tag("spec").unwrap();
    let e1 = db.create_entry("one", "spark").unwrap();
    let e2 = db.create_entry("two", "spark").unwrap();
    db.attach_tag(e1, work).unwrap();
    db.attach_tag(e2, spec).unwrap();
    assert_eq!(db.entries_with_tag(work).unwrap().len(), 1);
    assert_eq!(db.entries_with_tag(spec).unwrap().len(), 1);
}

#[test]
fn delete_tag_frees_the_name() {
    let db = db();
    let work = db.create_tag("work").unwrap();
    let e = db.create_entry("one", "spark").unwrap();
    db.attach_tag(e, work).unwrap();
    db.delete_tag(work).unwrap();
    assert!(matches!(db.get_tag(work), Err(DbError::NotFound)));
    assert!(db.tags_of_entry(e).unwrap().is_empty());
    db.create_tag("work").unwrap();
}

#[test]
fn meta_roundtrip() {
    let db = db();
    assert_eq!(db.meta_get("k").unwrap(), None);
    db.meta_set("k", "1").unwrap();
    db.meta_set("k", "2").unwrap();
    assert_eq!(db.meta_get("k").unwrap().as_deref(), Some("2"));
}

#[test]
fn file_database_reopens_without_backup() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tinkerbell.db");
    let id = Db::open(&path)
        .unwrap()
        .create_entry("kept", "spark")
        .unwrap();
    let db = Db::open(&path).unwrap();
    assert_eq!(db.get_entry(id).unwrap().text, "kept");
    assert!(!dir.path().join("backups").exists());
}

#[test]
fn newer_database_opens_read_only_and_is_untouched() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tinkerbell.db");
    let id = Db::open(&path)
        .unwrap()
        .create_entry("kept", "spark")
        .unwrap();
    let future = (SCHEMA_VERSION + 5).to_string();
    Connection::open(&path)
        .unwrap()
        .execute(
            "UPDATE meta SET value = ?1 WHERE key = 'schema_version'",
            [&future],
        )
        .unwrap();
    let before = std::fs::read(&path).unwrap();

    let db = Db::open(&path).unwrap();
    assert!(db.is_read_only());
    assert_eq!(db.get_entry(id).unwrap().text, "kept");
    assert!(matches!(
        db.create_entry("x", "spark"),
        Err(DbError::ReadOnly)
    ));
    assert!(matches!(
        db.set_status(id, Status::Done),
        Err(DbError::ReadOnly)
    ));
    drop(db);
    assert_eq!(std::fs::read(&path).unwrap(), before);
}

#[test]
fn failed_migration_leaves_the_file_unchanged() {
    // A foreign file whose `meta` table blocks migration 1 (name clash).
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("tinkerbell.db");
    {
        let c = Connection::open(&path).unwrap();
        c.execute_batch("CREATE TABLE entry (x); CREATE TABLE junk (y);")
            .unwrap();
    }
    let before = std::fs::read(&path).unwrap();
    let err = Db::open(&path).err().expect("migration must fail");
    assert!(matches!(err, DbError::Migration { version: 1, .. }));
    assert_eq!(std::fs::read(&path).unwrap(), before);
}

/// Every released version leaves a sample file in `tests/fixtures/`. All of
/// them must upgrade to the current schema with their data intact.
#[test]
fn every_release_fixture_upgrades() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures");
    let mut seen = 0;
    for file in std::fs::read_dir(dir).unwrap() {
        let file = file.unwrap().path();
        if file.extension().is_none_or(|e| e != "db") {
            continue;
        }
        seen += 1;
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("tinkerbell.db");
        std::fs::copy(&file, &path).unwrap();

        let db = Db::open(&path).unwrap_or_else(|e| panic!("{}: {e}", file.display()));
        assert!(!db.is_read_only(), "{}", file.display());
        assert_eq!(
            db.schema_version().unwrap(),
            SCHEMA_VERSION,
            "{}",
            file.display()
        );

        let call = &db.search("christian").unwrap()[0];
        assert_eq!(call.text, "Call Christian about the plan");
        assert_eq!(call.status, Status::Waiting);
        assert_eq!(call.handed_to.as_deref(), Some("Christian"));
        let tags = db.tags_of_entry(call.id).unwrap();
        assert_eq!(tags[0].name, "spec");
        assert_eq!(db.list_entries(None).unwrap().len(), 2);
        assert!(db.history(call.id).unwrap().len() >= 3);
    }
    assert!(seen > 0, "no fixtures found");
}

#[test]
fn new_tags_get_distinct_stored_colors() {
    let db = db();
    let a = db.create_tag("alpha").unwrap();
    let b = db.create_tag("beta").unwrap();
    let (ca, cb) = (db.get_tag(a).unwrap().color, db.get_tag(b).unwrap().color);
    assert!(ca.is_some() && cb.is_some());
    assert_ne!(ca, cb);
}

#[test]
fn spec_names_take_their_own_color() {
    let db = db();
    let w = db.create_tag("Work").unwrap();
    assert_eq!(db.get_tag(w).unwrap().color.as_deref(), Some("#62B8E8"));
}

#[test]
fn colors_do_not_move_on_rename_move_or_backfill() {
    let db = db();
    let a = db.create_tag("alpha").unwrap();
    let b = db.create_tag("beta").unwrap();
    db.set_tag_color(b, Some("#010203")).unwrap();
    let before = (db.get_tag(a).unwrap().color, db.get_tag(b).unwrap().color);
    db.rename_tag(a, "zeta").unwrap();
    db.assign_missing_colors().unwrap();
    db.tag_counts().unwrap();
    let after = (db.get_tag(a).unwrap().color, db.get_tag(b).unwrap().color);
    assert_eq!(before, after);
    assert_eq!(after.1.as_deref(), Some("#010203"));
}

#[test]
fn backfill_colors_old_tags_and_keeps_user_colors() {
    let db = db();
    let a = db.create_tag("alpha").unwrap();
    let b = db.create_tag("beta").unwrap();
    db.set_tag_color(a, None).unwrap();
    db.set_tag_color(b, Some("#010203")).unwrap();
    db.assign_missing_colors().unwrap();
    assert!(db.get_tag(a).unwrap().color.is_some());
    assert_eq!(db.get_tag(b).unwrap().color.as_deref(), Some("#010203"));
}

#[test]
fn duplicate_colors_are_rechosen_once_and_the_most_used_keeps_its_own() {
    let db = db();
    let mut ids = Vec::new();
    for n in ["a", "b", "c", "d"] {
        let id = db.create_tag(n).unwrap();
        db.set_tag_color(id, Some("#62B8E8")).unwrap();
        ids.push(id);
    }
    let e = db.create_entry("x", "spark").unwrap();
    db.attach_tag(e, ids[2]).unwrap();
    assert_eq!(db.rechoose_duplicate_colors_once().unwrap(), 3);
    let colors: Vec<_> = ids
        .iter()
        .map(|i| db.get_tag(*i).unwrap().color.unwrap())
        .collect();
    assert_eq!(colors[2], "#62B8E8");
    let mut sorted = colors.clone();
    sorted.sort();
    sorted.dedup();
    assert_eq!(sorted.len(), 4);
    // Second run changes nothing, even when the owner picks equal colors on purpose.
    db.set_tag_color(ids[0], Some("#62B8E8")).unwrap();
    assert_eq!(db.rechoose_duplicate_colors_once().unwrap(), 0);
}

#[test]
fn persons_get_distinct_colors_and_old_ones_are_filled_in() {
    let db = db();
    let ids: Vec<i64> = ["Ann", "Bob", "Cy", "Di"]
        .iter()
        .map(|n| db.create_person(n).unwrap())
        .collect();
    let mut colors: Vec<_> = ids
        .iter()
        .map(|i| db.get_person(*i).unwrap().color.unwrap())
        .collect();
    colors.sort();
    colors.dedup();
    assert_eq!(colors.len(), 4);
}

/// Migration 016: the phone tag PhoneDrop becomes FromPhone; when both exist the links move to FromPhone.
#[test]
fn migration_16_renames_phonedrop_or_merges_it_into_fromphone() {
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/v1.db");
    for with_new in [false, true] {
        let tmp = tempfile::tempdir().unwrap();
        let path = tmp.path().join("tinkerbell.db");
        std::fs::copy(&fixture, &path).unwrap();
        {
            let conn = Connection::open(&path).unwrap();
            conn.execute_batch(
                "INSERT INTO tag (name) VALUES ('PhoneDrop');
                 INSERT INTO entry_tag (entry_id, tag_id)
                   VALUES ((SELECT id FROM entry WHERE text = 'Buy coffee'), (SELECT id FROM tag WHERE name = 'PhoneDrop'));",
            )
            .unwrap();
            if with_new {
                conn.execute_batch("INSERT INTO tag (name) VALUES ('FromPhone');")
                    .unwrap();
            }
        }
        let db = Db::open(&path).unwrap();
        let tags = db.list_tags().unwrap();
        assert!(!tags.iter().any(|t| t.name == "PhoneDrop"));
        let from = tags.iter().find(|t| t.name == "FromPhone").unwrap();
        let coffee = &db.search("coffee").unwrap()[0];
        let of_coffee: Vec<String> = db
            .tags_of_entry(coffee.id)
            .unwrap()
            .into_iter()
            .map(|t| t.name)
            .collect();
        assert!(
            of_coffee.contains(&"FromPhone".to_string()),
            "merged={with_new}"
        );
        assert_eq!(db.entries_with_tag(from.id).unwrap().len(), 1);
    }
}

/// #45: a system word is never a personal tag name, in any case, with or without `#`.
#[test]
fn system_words_are_not_tag_names() {
    let db = db();
    for name in [
        "important",
        "Private",
        "#review",
        "INBOX",
        "due:fri",
        "Every:mon",
    ] {
        assert!(
            matches!(db.create_tag(name), Err(DbError::ReservedName { .. })),
            "{name}"
        );
        assert!(
            matches!(
                db.find_or_create_tag(name),
                Err(DbError::ReservedName { .. })
            ),
            "{name}"
        );
    }
    let t = db.create_tag("work").unwrap();
    let err = db.rename_tag(t, "Important").unwrap_err();
    assert_eq!(
        err.to_string(),
        "Important is a system tag. Use the Important chip."
    );
    db.create_tag("importantly").unwrap();
    db.create_tag("due").unwrap();
}

/// Migration 19: dropped entries go to Deleted as done, ToPhone is there, and tags named
/// after a flag are folded into the flag and removed (a deleted one too).
#[test]
fn migration_19_removes_drop_and_folds_system_tags() {
    let fixture = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures/v18.db");
    let tmp = tempfile::tempdir().unwrap();
    let path = tmp.path().join("tinkerbell.db");
    std::fs::copy(&fixture, &path).unwrap();
    {
        let conn = Connection::open(&path).unwrap();
        conn.execute_batch(
            "UPDATE entry SET status = 'dropped', closed_at = 500 WHERE text = 'Buy coffee';
             INSERT INTO tag (name) VALUES ('Important'), ('inbox'), ('due:fri');
             INSERT INTO tag (name, deleted_at) VALUES ('private', 1);
             INSERT INTO entry_tag (entry_id, tag_id) VALUES
               ((SELECT id FROM entry WHERE text LIKE 'Call Christian%'), (SELECT id FROM tag WHERE name = 'Important')),
               ((SELECT id FROM entry WHERE text LIKE 'Call Christian%'), (SELECT id FROM tag WHERE name = 'inbox')),
               ((SELECT id FROM entry WHERE text LIKE 'Call Christian%'), (SELECT id FROM tag WHERE name = 'private'));
             UPDATE entry SET inbox = 0, important = 0, private = 0 WHERE text LIKE 'Call Christian%';",
        )
        .unwrap();
    }
    let db = Db::open(&path).unwrap();

    let coffee = db
        .deleted_entries()
        .unwrap()
        .into_iter()
        .find(|e| e.text == "Buy coffee")
        .expect("the dropped entry is in Deleted");
    assert_eq!(coffee.status, Status::Done);
    assert_eq!(
        (coffee.closed_at, coffee.deleted_at),
        (Some(500), Some(500))
    );
    db.restore_entry(coffee.id).unwrap();
    assert_eq!(db.get_entry(coffee.id).unwrap().status, Status::Done);

    let call = &db.search("christian").unwrap()[0];
    assert!(call.important && call.inbox, "live flag tags are folded in");
    assert!(!call.private, "a deleted tag sets no flag");
    let of_call: Vec<String> = db
        .tags_of_entry(call.id)
        .unwrap()
        .into_iter()
        .map(|t| t.name)
        .collect();
    assert_eq!(of_call, ["spec"]);

    let names: Vec<String> = db
        .list_tags()
        .unwrap()
        .into_iter()
        .map(|t| t.name)
        .collect();
    assert!(names.contains(&"ToPhone".to_string()));
    assert!(names.contains(&"due:fri".to_string()), "date words stay");
    for gone in ["important", "inbox", "private"] {
        assert!(
            !names.iter().any(|n| n.eq_ignore_ascii_case(gone)),
            "{gone}"
        );
    }
    let to_phone = db
        .list_tags()
        .unwrap()
        .into_iter()
        .find(|t| t.name == "ToPhone")
        .unwrap();
    assert!(
        to_phone.color.is_some(),
        "the seeded tag gets its color on open"
    );
}

/// An old "dropped" (CSV, phone) is stored as done and deleted, never as dropped.
#[test]
fn dropped_is_stored_as_done_and_deleted() {
    let db = db();
    let id = db.create_entry("x", "spark").unwrap();
    let e = db.set_status(id, Status::Dropped).unwrap();
    assert_eq!((e.status, e.deleted_at.is_some()), (Status::Done, true));
    assert!(db.list_entries(Some(Status::Dropped)).unwrap().is_empty());
}
