//! The TypeScript types of the API are generated from the Rust structs (RF3).
//!
//! `ui/src/lib/api.gen.ts` is the output. This test fails when the file is stale.
//! Regenerate with `UPDATE_BINDINGS=1 cargo test -p tinkerbell-core --test bindings`.

use tinkerbell_core::attachment::Attachment;
use ts_rs::TS;

use tinkerbell_core::batch::BatchOperation;
use tinkerbell_core::browse::{List, Row, Sort};
use tinkerbell_core::celebrate::Celebrated;
use tinkerbell_core::detail::{Detail, Revealed};
use tinkerbell_core::entry::{Entry, EntryPatch, HistoryRow, Status};
use tinkerbell_core::folder::{Folder, FolderNode};
use tinkerbell_core::import::ImportReport;
use tinkerbell_core::llm_batch::{BatchEntry, BatchReport, LastBatch};
use tinkerbell_core::person::{Person, PersonCount};
use tinkerbell_core::phone::{OutEntry, OutLine, OutName, Outbox, PhoneLineImport};
use tinkerbell_core::recurrence::{Kind, PileUp, Rule, Schedule};
use tinkerbell_core::review::{Brief, BriefAnswer, BriefWindow, Reason, ReviewRow};
use tinkerbell_core::tag::{Tag, TagNode};
use tinkerbell_core::view::{SavedView, ViewSpec};

fn generated() -> String {
    let decls = [
        Attachment::decl(),
        Status::decl(),
        Entry::decl(),
        EntryPatch::decl(),
        HistoryRow::decl(),
        BatchOperation::decl(),
        List::decl(),
        Sort::decl(),
        Row::decl(),
        BriefWindow::decl(),
        Reason::decl(),
        ReviewRow::decl(),
        Brief::decl(),
        BriefAnswer::decl(),
        Tag::decl(),
        TagNode::decl(),
        Folder::decl(),
        FolderNode::decl(),
        ViewSpec::decl(),
        SavedView::decl(),
        Person::decl(),
        PersonCount::decl(),
        Kind::decl(),
        Rule::decl(),
        Schedule::decl(),
        PileUp::decl(),
        Detail::decl(),
        Revealed::decl(),
        ImportReport::decl(),
        Celebrated::decl(),
        OutName::decl(),
        OutEntry::decl(),
        OutLine::decl(),
        Outbox::decl(),
        PhoneLineImport::decl(),
        BatchEntry::decl(),
        BatchReport::decl(),
        LastBatch::decl(),
    ];
    let mut out = String::from(
        "// Generated from the Rust structs by `cargo test -p tinkerbell-core --test bindings`.\n\
         // Do not edit. Regenerate: UPDATE_BINDINGS=1 cargo test -p tinkerbell-core --test bindings\n\n",
    );
    for d in decls {
        out.push_str("export ");
        out.push_str(&tidy(&d));
        out.push_str("\n\n");
    }
    out
}

/// JSON numbers are plain numbers in the UI (every id and time fits in 2^53), doc comments
/// stay in Rust, and a patch field that is absent is simply left out.
fn tidy(decl: &str) -> String {
    let mut s = decl
        .replace("bigint", "number")
        .replace(" | null | null", " | null");
    while let (Some(a), Some(b)) = (s.find("/**"), s.find("*/")) {
        s.replace_range(a..b + 2, "");
    }
    let s = s.replace("\n\n", "\n");
    let s: String = s
        .lines()
        .map(str::trim_end)
        .filter(|l| !l.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    if s.starts_with("type EntryPatch ") {
        return s
            .replace(": string |", "?: string |")
            .replace(": boolean |", "?: boolean |")
            .replace(": number |", "?: number |");
    }
    s
}

#[test]
fn api_gen_ts_is_current() {
    let path = concat!(env!("CARGO_MANIFEST_DIR"), "/../../ui/src/lib/api.gen.ts");
    let want = generated();
    if std::env::var("UPDATE_BINDINGS").is_ok() {
        std::fs::write(path, &want).unwrap();
        return;
    }
    let have = std::fs::read_to_string(path).unwrap_or_default();
    assert_eq!(
        have, want,
        "ui/src/lib/api.gen.ts is stale. Run: UPDATE_BINDINGS=1 cargo test -p tinkerbell-core --test bindings"
    );
}
