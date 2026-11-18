//! Writes the sample database of the current schema version.
//!
//! Run at release time and commit the result:
//! `cargo run -p tinkerbell-core --example make_fixture -- crates/tinkerbell-core/tests/fixtures/v1.db`
//!
//! The upgrade test opens every file in `tests/fixtures/` with the newest code.
//! Keep the sample rows below stable, so one check fits every version.

use std::path::PathBuf;

use tinkerbell_core::Db;
use tinkerbell_core::entry::{EntryPatch, Status};

fn main() {
    let path = PathBuf::from(
        std::env::args()
            .nth(1)
            .expect("usage: make_fixture <file.db>"),
    );
    let _ = std::fs::remove_file(&path);
    let mut db = Db::open(&path).expect("create database");
    db.set_clock(|| 1_700_000_000);

    let call = db
        .create_entry("Call Christian about the spec", "spark")
        .unwrap();
    db.update_entry(
        call,
        &EntryPatch {
            handed_to: Some(Some("Christian".into())),
            description: Some("Asked him to confirm the scope.".into()),
            ..Default::default()
        },
    )
    .unwrap();
    db.set_status(call, Status::Waiting).unwrap();
    db.create_entry("Buy coffee", "spark").unwrap();

    let work = db.create_tag("work", None).unwrap();
    let spec = db.create_tag("spec", Some(work)).unwrap();
    db.attach_tag(call, spec).unwrap();
    println!(
        "wrote {} (schema v{})",
        path.display(),
        db.schema_version().unwrap()
    );
}
