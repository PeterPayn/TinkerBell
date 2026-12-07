//! Two-way sync with the phone (`docs/phone-capture.md`, "Two-way sync").
//!
//! One rule decides every task the phone sends: if only one side changed it
//! since the two last agreed, that side wins. The laptop knows its side by the
//! entry's `modified_at`: later than the agreed point means the laptop changed
//! it. If both sides changed it and the two versions differ, it is a conflict
//! and the user decides. Clocks on both sides are trusted.

use std::collections::HashMap;

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::db::{Db, Result};
use crate::entry::{EntryPatch, Status};

/// What a task looks like to the phone. For a phone-made line only `text`,
/// `state` and `note` count (`full` is false): its tags stay as imported.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Version {
    pub text: String,
    /// `open`, `waiting`, `done`, or `dropped` from an old phone (means deleted).
    pub state: String,
    #[serde(default)]
    pub important: bool,
    #[serde(default)]
    pub snooze: Option<i64>,
    #[serde(default)]
    pub note: String,
}

/// One task as the phone sends it.
#[derive(Debug, Clone, Deserialize)]
pub struct SyncItem {
    /// Names the item in decisions and conflicts: `e:<entry id>` or `l:<phone line id>`.
    pub key: String,
    /// A laptop task the phone got from the laptop.
    #[serde(default)]
    pub entry_id: Option<i64>,
    /// A line made on the phone that was imported before.
    #[serde(default)]
    pub phone_id: Option<String>,
    /// For a laptop task: its `modified_at` when the phone last agreed with it.
    #[serde(default)]
    pub base: i64,
    /// When the phone changed it (unix seconds).
    pub at: i64,
    pub phone: Version,
    /// The laptop `modified_at` the user saw in the Decide dialog. A decision for the phone only holds while the
    /// task is still that version; if it changed meanwhile, it is a conflict again (optimistic concurrency control).
    #[serde(default)]
    pub pc_seen: Option<i64>,
}

#[derive(Debug, Clone, Serialize)]
pub struct Conflict {
    pub key: String,
    pub entry_id: i64,
    pub pc: Version,
    pub phone: Version,
    pub pc_at: i64,
    pub phone_at: i64,
}

#[derive(Debug, Default, Clone, Serialize)]
pub struct SyncOutcome {
    /// Phone versions that were (or, in a dry run, would be) written here.
    pub applied: usize,
    /// Both sides already agree.
    pub same: usize,
    /// The task is gone here (deleted or unknown).
    pub gone: usize,
    /// Decided for the laptop version: nothing to write.
    pub kept_pc: usize,
    /// Left alone on purpose ("abort only mismatched tasks").
    pub skipped: usize,
    /// Changed on both sides, differing, and not decided yet.
    pub conflicts: Vec<Conflict>,
}

impl Db {
    fn version_of(&self, id: i64) -> Result<(Version, i64, bool)> {
        let e = self.get_entry(id)?;
        let v = Version {
            text: e.text.trim().to_string(),
            state: e.status.as_str().to_string(),
            important: e.important,
            snooze: if e.snooze_never { None } else { e.snooze_until },
            note: e.description.trim().to_string(),
        };
        Ok((v, e.modified_at, e.deleted_at.is_some()))
    }

    /// Checks the phone's tasks against this side and writes what is clear.
    /// `decisions` maps an item key to `phone`, `pc` or `skip` for conflicts
    /// the user has decided. With `dry_run` nothing is written: the outcome
    /// says what would happen, so the user can decide first.
    pub fn phone_sync(
        &self,
        items: &[SyncItem],
        decisions: &HashMap<String, String>,
        dry_run: bool,
    ) -> Result<SyncOutcome> {
        if !dry_run {
            self.writable()?;
        }
        let mut out = SyncOutcome::default();
        for it in items {
            let (entry_id, line) = match (&it.entry_id, &it.phone_id) {
                (Some(id), _) => (Some(*id), false),
                (None, Some(pid)) => (
                    self.conn
                        .query_row(
                            "SELECT entry_id FROM phone_import WHERE phone_id = ?1",
                            params![pid],
                            |r| r.get::<_, i64>(0),
                        )
                        .optional()?,
                    true,
                ),
                _ => (None, false),
            };
            let Some(id) = entry_id else {
                out.gone += 1;
                continue;
            };
            let Ok((cur, modified, deleted)) = self.version_of(id) else {
                out.gone += 1;
                continue;
            };
            if deleted {
                out.gone += 1;
                continue;
            }
            let mut want = Version {
                text: it.phone.text.trim().to_string(),
                note: it.phone.note.trim().to_string(),
                ..it.phone.clone()
            };
            if want.text.is_empty() {
                want.text = cur.text.clone();
            }
            if line {
                want.important = cur.important;
                want.snooze = cur.snooze;
            }
            if want == cur {
                if line && !dry_run {
                    self.phone_baseline_entry(id)?;
                }
                out.same += 1;
                continue;
            }
            let agreed = if line {
                self.conn.query_row(
                    "SELECT COALESCE(synced_at, imported_at) FROM phone_import WHERE entry_id = ?1",
                    params![id],
                    |r| r.get::<_, i64>(0),
                )?
            } else {
                it.base
            };
            let laptop_changed = modified > agreed;
            let take_phone = if !laptop_changed {
                true
            } else {
                let decision = decisions.get(&it.key).map(String::as_str);
                let decision = match decision {
                    Some("phone") if it.pc_seen.is_some_and(|seen| seen != modified) => None,
                    other => other,
                };
                match decision {
                    Some("phone") => true,
                    Some("pc") => {
                        out.kept_pc += 1;
                        continue;
                    }
                    Some(_) => {
                        out.skipped += 1;
                        continue;
                    }
                    None => {
                        out.conflicts.push(Conflict {
                            key: it.key.clone(),
                            entry_id: id,
                            pc: cur,
                            phone: want,
                            pc_at: modified,
                            phone_at: it.at,
                        });
                        continue;
                    }
                }
            };
            if take_phone {
                if !dry_run {
                    self.apply_version(id, &want, it.at, !line)?;
                    if line {
                        self.phone_baseline_entry(id)?;
                    }
                }
                out.applied += 1;
            }
        }
        Ok(out)
    }

    /// Writes the phone's version of a task. `full` also covers Important and the snooze time.
    fn apply_version(&self, id: i64, v: &Version, at: i64, full: bool) -> Result<()> {
        let cur = self.get_entry(id)?;
        let mut patch = EntryPatch::default();
        if !v.text.is_empty() && cur.text.trim() != v.text {
            patch.text = Some(v.text.clone());
        }
        if cur.description.trim() != v.note {
            patch.description = Some(v.note.clone());
        }
        if full {
            if cur.important != v.important {
                patch.important = Some(v.important);
            }
            let cur_snooze = if cur.snooze_never {
                None
            } else {
                cur.snooze_until
            };
            if cur_snooze != v.snooze || cur.snooze_never {
                patch.snooze_until = Some(v.snooze);
                patch.snooze_never = Some(false);
            }
        }
        self.update_entry(id, &patch)?;
        let want = match v.state.as_str() {
            "waiting" => Status::Waiting,
            "done" => Status::Done,
            "dropped" => Status::Dropped,
            _ => Status::Open,
        };
        if cur.status != want {
            let e = self.set_status(id, want)?;
            if want.is_closed() && at > 0 {
                // The closing time is the phone's, kept between the entry's creation and now.
                let t = at.clamp(e.created_at, self.now().max(e.created_at));
                self.conn.execute(
                    "UPDATE entry SET closed_at = ?1 WHERE id = ?2",
                    params![t, id],
                )?;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn v(text: &str, state: &str) -> Version {
        Version {
            text: text.into(),
            state: state.into(),
            important: false,
            snooze: None,
            note: String::new(),
        }
    }

    fn item(id: i64, base: i64, at: i64, phone: Version) -> SyncItem {
        SyncItem {
            key: format!("e:{id}"),
            entry_id: Some(id),
            phone_id: None,
            base,
            at,
            phone,
            pc_seen: None,
        }
    }

    fn db_at(t: i64) -> Db {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(move || t);
        db
    }

    fn none() -> HashMap<String, String> {
        HashMap::new()
    }

    #[test]
    fn only_the_phone_changed_it_so_the_phone_wins() {
        let db = db_at(1_000);
        let id = db.create_entry("send invoice", "spark").unwrap();
        let base = db.get_entry(id).unwrap().modified_at;
        let o = db
            .phone_sync(
                &[item(id, base, 1_100, v("send invoice", "dropped"))],
                &none(),
                false,
            )
            .unwrap();
        assert_eq!((o.applied, o.conflicts.len()), (1, 0));
        // An old "dropped" from the phone deletes the task (done, restorable).
        let e = db.get_entry(id).unwrap();
        assert_eq!((e.status, e.deleted_at.is_some()), (Status::Done, true));
    }

    #[test]
    fn a_stale_copy_from_the_phone_never_overwrites_a_newer_laptop_change() {
        // The phone sends only tasks it changed. If the laptop moved on too, the pair is reported
        // for a decision and the laptop keeps its value until then.
        let mut db = db_at(1_000);
        let id = db.create_entry("send invoice", "spark").unwrap();
        let base = db.get_entry(id).unwrap().modified_at;
        db.set_clock(|| 2_000);
        db.set_status(id, Status::Waiting).unwrap();
        let o = db
            .phone_sync(
                &[item(id, base, 900, v("send invoice", "open"))],
                &none(),
                false,
            )
            .unwrap();
        assert_eq!((o.applied, o.conflicts.len()), (0, 1));
        assert_eq!(db.get_entry(id).unwrap().status, Status::Waiting);
    }

    #[test]
    fn both_changed_and_differ_is_a_conflict_that_waits_for_a_decision() {
        let mut db = db_at(1_000);
        let id = db.create_entry("send invoice", "spark").unwrap();
        let base = db.get_entry(id).unwrap().modified_at;
        db.set_clock(|| 2_000);
        db.update_entry(
            id,
            &EntryPatch {
                text: Some("send invoice today".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let it = item(id, base, 1_500, v("send the invoice", "dropped"));
        let o = db
            .phone_sync(std::slice::from_ref(&it), &none(), false)
            .unwrap();
        assert_eq!(o.conflicts.len(), 1);
        let c = &o.conflicts[0];
        assert_eq!((c.pc_at, c.phone_at), (2_000, 1_500));
        assert_eq!(c.pc.text, "send invoice today");
        assert_eq!(
            db.get_entry(id).unwrap().status,
            Status::Open,
            "nothing written without a decision"
        );

        // Decided for the laptop: nothing changes. For the phone: its version is written.
        let mut d = none();
        d.insert("e:1".to_string(), "pc".to_string());
        let o = db.phone_sync(std::slice::from_ref(&it), &d, false).unwrap();
        assert_eq!((o.kept_pc, o.applied), (1, 0));
        d.insert("e:1".to_string(), "phone".to_string());
        let o = db.phone_sync(std::slice::from_ref(&it), &d, false).unwrap();
        assert_eq!(o.applied, 1);
        let e = db.get_entry(id).unwrap();
        assert_eq!(
            (e.text.as_str(), e.status, e.deleted_at.is_some()),
            ("send the invoice", Status::Done, true)
        );
    }

    #[test]
    fn both_changed_to_the_same_thing_is_no_conflict() {
        let mut db = db_at(1_000);
        let id = db.create_entry("x", "spark").unwrap();
        let base = db.get_entry(id).unwrap().modified_at;
        db.set_clock(|| 2_000);
        db.set_status(id, Status::Dropped).unwrap();
        let o = db
            .phone_sync(&[item(id, base, 1_500, v("x", "dropped"))], &none(), false)
            .unwrap();
        // Dropped on the laptop means deleted there: the phone's drop finds it gone.
        assert_eq!((o.gone, o.conflicts.len(), o.applied), (1, 0, 0));
    }

    #[test]
    fn a_dry_run_writes_nothing() {
        let db = db_at(1_000);
        let id = db.create_entry("x", "spark").unwrap();
        let base = db.get_entry(id).unwrap().modified_at;
        let o = db
            .phone_sync(&[item(id, base, 1_100, v("x", "done"))], &none(), true)
            .unwrap();
        assert_eq!(o.applied, 1);
        assert_eq!(db.get_entry(id).unwrap().status, Status::Open);
    }

    #[test]
    fn notes_travel_as_the_description_and_a_skipped_conflict_is_left_alone() {
        let mut db = db_at(1_000);
        let id = db.create_entry("x", "spark").unwrap();
        let base = db.get_entry(id).unwrap().modified_at;
        let mut p = v("x", "open");
        p.note = "agenda: budget".into();
        db.phone_sync(&[item(id, base, 1_100, p)], &none(), false)
            .unwrap();
        assert_eq!(db.get_entry(id).unwrap().description, "agenda: budget");
        // Laptop edits the note later; the phone, still on the old base, wants another note: conflict, then skip.
        db.set_clock(|| 2_000);
        db.update_entry(
            id,
            &EntryPatch {
                description: Some("agenda: hiring".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let mut p2 = v("x", "open");
        p2.note = "agenda: budget, travel".into();
        let it = item(id, base, 1_500, p2);
        let mut d = none();
        d.insert("e:1".to_string(), "skip".to_string());
        let o = db.phone_sync(&[it], &d, false).unwrap();
        assert_eq!((o.skipped, o.applied), (1, 0));
        assert_eq!(db.get_entry(id).unwrap().description, "agenda: hiring");
    }

    #[test]
    fn a_phone_line_imported_before_syncs_by_its_baseline() {
        let mut db = db_at(1_000);
        let id = db.create_entry("call Frank", "phone").unwrap();
        db.phone_mark("line0001", id, 900).unwrap();
        let it = |text: &str, state: &str| SyncItem {
            key: "l:line0001".into(),
            entry_id: None,
            phone_id: Some("line0001".into()),
            base: 0,
            at: 1_200,
            phone: v(text, state),
            pc_seen: None,
        };
        // Laptop untouched since the import: the phone's drop wins.
        let o = db
            .phone_sync(&[it("call Frank", "dropped")], &none(), false)
            .unwrap();
        assert_eq!(o.applied, 1);
        let e = db.get_entry(id).unwrap();
        assert_eq!((e.status, e.deleted_at.is_some()), (Status::Done, true));
        // The laptop restores and reopens it later; the phone edits the text: both changed, so a conflict.
        db.set_clock(|| 3_000);
        db.restore_entry(id).unwrap();
        db.set_status(id, Status::Open).unwrap();
        let o = db
            .phone_sync(&[it("call Frank at 5", "open")], &none(), false)
            .unwrap();
        assert_eq!(o.conflicts.len(), 1);
        assert_eq!(o.conflicts[0].key, "l:line0001");
    }

    /// Owner bug 2026-12-07: a phone line, ticked off on the PC, came back open in Today. The phone
    /// sends the unchanged line again (not confirmed on the phone): that must never reopen it.
    #[test]
    fn a_line_done_on_the_pc_is_not_reopened_by_the_same_line_sent_again() {
        let mut db = db_at(10_000);
        let id = db
            .import_phone_line(&crate::phone::PhoneLineImport {
                phone_id: "line0007".into(),
                text: "Pay the plumber".into(),
                tag_ids: vec![],
                person_ids: vec![],
                private: false,
                inbox: true,
                important: false,
                follow_up_at: Some(10_000 - 7 * 86_400),
                repeat: None,
                today: None,
                created: 9_000,
                done_at: None,
                deleted: false,
                state: Some("open".into()),
                note: None,
            })
            .unwrap();
        db.set_clock(|| 20_000);
        db.set_status(id, Status::Done).unwrap();
        let again = SyncItem {
            key: "l:line0007".into(),
            entry_id: None,
            phone_id: Some("line0007".into()),
            base: 0,
            at: 9_000,
            phone: v("Pay the plumber", "open"),
            pc_seen: None,
        };
        // Same second as the Done, a later one, and a decision by "latest" all keep it done.
        for t in [20_000, 20_001, 30_000] {
            db.set_clock(move || t);
            let o = db
                .phone_sync(std::slice::from_ref(&again), &none(), false)
                .unwrap();
            assert_eq!(o.applied, 0, "at {t}");
            assert_eq!(db.get_entry(id).unwrap().status, Status::Done, "at {t}");
        }
    }

    #[test]
    fn unknown_and_deleted_tasks_are_counted_as_gone() {
        let db = db_at(1_000);
        let id = db.create_entry("x", "spark").unwrap();
        db.delete_entry(id).unwrap();
        let o = db
            .phone_sync(
                &[
                    item(id, 0, 1_100, v("x", "done")),
                    item(99, 0, 1_100, v("y", "done")),
                ],
                &none(),
                false,
            )
            .unwrap();
        assert_eq!(o.gone, 2);
    }

    #[test]
    fn a_decision_for_the_phone_holds_only_while_the_laptop_task_is_unchanged() {
        let mut db = db_at(1_000);
        let id = db.create_entry("send invoice", "spark").unwrap();
        let base = db.get_entry(id).unwrap().modified_at;
        db.set_clock(|| 2_000);
        db.update_entry(
            id,
            &EntryPatch {
                text: Some("send invoice today".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let mut it = item(id, base, 1_500, v("send the invoice", "open"));
        it.pc_seen = Some(2_000); // what the dialog showed
        let mut d = none();
        d.insert("e:1".to_string(), "phone".to_string());
        // The laptop task changes again while the dialog is open: the decision no longer holds.
        db.set_clock(|| 3_000);
        db.update_entry(
            id,
            &EntryPatch {
                text: Some("send invoice today, with the PDF".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let o = db.phone_sync(std::slice::from_ref(&it), &d, false).unwrap();
        assert_eq!((o.applied, o.conflicts.len()), (0, 1));
        assert_eq!(o.conflicts[0].pc_at, 3_000);
        assert_eq!(
            db.get_entry(id).unwrap().text,
            "send invoice today, with the PDF"
        );
        // Decided against what is there now: it goes through.
        it.pc_seen = Some(3_000);
        let o = db.phone_sync(std::slice::from_ref(&it), &d, false).unwrap();
        assert_eq!(o.applied, 1);
    }
}
