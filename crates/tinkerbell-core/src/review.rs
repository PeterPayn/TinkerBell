//! Review rules (requirements §7): what needs attention, the morning brief and
//! its prompt. One query feeds the bar counter, the due walk-through and the
//! Review list. Thresholds come from `Rules`, which the settings file fills.

use serde::{Deserialize, Serialize};

use crate::browse::{Row, mask_private};
use crate::db::{Db, Result};
use crate::entry::{Entry, Status};

const DAY: i64 = 24 * 3600;

/// Thresholds. Defaults match the requirements.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Rules {
    /// Open entries unchanged this long need review.
    pub open_days: i64,
    /// Waiting entries unchanged this long need review.
    pub waiting_days: i64,
    /// Done and dropped entries leave the default lists after this long.
    pub closed_hide_days: i64,
    /// The morning brief is offered from this local hour on.
    pub brief_hour: u32,
    /// "Snooze" on the brief prompt asks again after this many minutes.
    pub brief_snooze_minutes: i64,
}

impl Default for Rules {
    fn default() -> Self {
        Self {
            open_days: 14,
            waiting_days: 7,
            closed_hide_days: 30,
            brief_hour: 5,
            brief_snooze_minutes: 60,
        }
    }
}

/// Why an entry is in the review list. Declaration order is the sort order.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    /// The follow-up date has come.
    FollowUp,
    /// A snooze ran out and nobody touched the entry since.
    SnoozeEnded,
    /// Unchanged for longer than the threshold.
    Stale,
    /// Still in the Inbox.
    Inbox,
}

#[derive(Debug, Clone, Serialize)]
pub struct ReviewRow {
    #[serde(flatten)]
    pub row: Row,
    pub reason: Reason,
}

/// The morning brief. Private text is withheld like in every list.
#[derive(Debug, Clone, Serialize)]
pub struct Brief {
    /// Follow-up date today or earlier, most overdue first.
    pub due: Vec<Row>,
    /// Follow-up date after today, up to the look-ahead end.
    pub soon: Vec<Row>,
    /// Open entries nobody touched for the open threshold.
    pub untouched: Vec<Row>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BriefAnswer {
    Yes,
    NotToday,
    Snooze,
}

const KEY_DONE_DAY: &str = "brief_done_day";
const KEY_SNOOZE_UNTIL: &str = "brief_snooze_until";

impl Db {
    pub fn rules(&self) -> Rules {
        self.rules.get()
    }

    pub fn set_rules(&self, rules: Rules) {
        self.rules.set(rules);
    }

    /// The reason an entry needs attention now, or `None`.
    pub(crate) fn review_reason(&self, e: &Entry) -> Option<Reason> {
        let now = self.now();
        let r = self.rules.get();
        if e.deleted_at.is_some() || e.status.is_closed() || e.snooze_never {
            return None;
        }
        let mut ended = false;
        if let Some(until) = e.snooze_until {
            if until > now {
                return None;
            }
            // Touching the entry after the snooze ended settles it.
            ended = e.modified_at < until;
        }
        if e.follow_up_at.is_some_and(|f| f <= now) {
            return Some(Reason::FollowUp);
        }
        if ended {
            return Some(Reason::SnoozeEnded);
        }
        let days = match e.status {
            Status::Waiting => r.waiting_days,
            _ => r.open_days,
        };
        if e.modified_at <= now - days * DAY {
            return Some(Reason::Stale);
        }
        e.inbox.then_some(Reason::Inbox)
    }

    /// Everything that needs attention, most urgent first.
    pub fn review(&self) -> Result<Vec<ReviewRow>> {
        let mut out = Vec::new();
        for entry in self.list_entries(None)? {
            let Some(reason) = self.review_reason(&entry) else {
                continue;
            };
            out.push(ReviewRow {
                row: self.row_of(entry)?,
                reason,
            });
        }
        out.sort_by_key(|r| {
            (
                !(r.row.entry.important && r.reason == Reason::FollowUp),
                r.reason as u8,
                r.row.entry.modified_at,
                r.row.entry.id,
            )
        });
        Ok(out)
    }

    pub fn review_count(&self) -> Result<usize> {
        Ok(self
            .list_entries(None)?
            .iter()
            .filter(|e| self.review_reason(e).is_some())
            .count())
    }

    /// The brief for a day. The UI knows the local day, so it passes where
    /// today ends and where the look-ahead ends (Unix seconds).
    pub fn brief(&self, today_end: i64, soon_end: i64) -> Result<Brief> {
        let now = self.now();
        let stale_before = now - self.rules.get().open_days * DAY;
        let (mut due, mut soon, mut untouched) = (Vec::new(), Vec::new(), Vec::new());
        for e in self.list_entries(None)? {
            if e.status.is_closed() {
                continue;
            }
            match e.follow_up_at {
                Some(f) if f <= today_end => due.push(e),
                Some(f) if f <= soon_end => soon.push(e),
                _ => {
                    let asleep = e.snooze_never || e.snooze_until.is_some_and(|s| s > now);
                    if e.status == Status::Open && !asleep && e.modified_at <= stale_before {
                        untouched.push(e);
                    }
                }
            }
        }
        due.sort_by_key(|e| (e.follow_up_at, e.id));
        soon.sort_by_key(|e| (e.follow_up_at, e.id));
        untouched.sort_by_key(|e| (e.modified_at, e.id));
        let rows =
            |v: Vec<Entry>| -> Result<Vec<Row>> { v.into_iter().map(|e| self.row_of(e)).collect() };
        Ok(Brief {
            due: rows(due)?,
            soon: rows(soon)?,
            untouched: rows(untouched)?,
        })
    }

    /// Whether to ask "Morning brief now?". `today` is the local date text,
    /// `hour` the local hour. Asked once a day, from `brief_hour` on.
    pub fn brief_due(&self, today: &str, hour: u32) -> Result<bool> {
        if hour < self.rules.get().brief_hour {
            return Ok(false);
        }
        if self.meta_get(KEY_DONE_DAY)?.as_deref() == Some(today) {
            return Ok(false);
        }
        let until: i64 = self
            .meta_get(KEY_SNOOZE_UNTIL)?
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
        Ok(until <= self.now())
    }

    pub fn brief_answer(&self, today: &str, answer: BriefAnswer) -> Result<()> {
        match answer {
            BriefAnswer::Yes | BriefAnswer::NotToday => self.meta_set(KEY_DONE_DAY, today),
            BriefAnswer::Snooze => {
                let until = self.now() + self.rules.get().brief_snooze_minutes * 60;
                self.meta_set(KEY_SNOOZE_UNTIL, &until.to_string())
            }
        }
    }

    /// One-shot hand-over between windows: the bar says where the main window
    /// should go ("entry:12" or "brief"); the main window takes it once.
    pub fn goto_set(&self, target: &str) -> Result<()> {
        self.meta_set("goto", target)
    }

    pub fn goto_take(&self) -> Result<Option<String>> {
        let target = self.meta_get("goto")?.filter(|t| !t.is_empty());
        if target.is_some() {
            self.meta_set("goto", "")?;
        }
        Ok(target)
    }

    fn row_of(&self, mut entry: Entry) -> Result<Row> {
        let tags = self
            .tags_of_entry(entry.id)?
            .into_iter()
            .map(|t| t.name)
            .collect();
        let persons = if entry.private {
            Vec::new()
        } else {
            self.persons_of_entry(entry.id)?
                .into_iter()
                .map(|p| p.name)
                .collect()
        };
        mask_private(&mut entry);
        Ok(Row {
            entry,
            tags,
            persons,
        })
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicI64, Ordering};

    use super::*;
    use crate::browse::{List, Sort};
    use crate::entry::EntryPatch;

    const T0: i64 = 1_800_000_000;

    fn db() -> (Db, Arc<AtomicI64>) {
        let clock = Arc::new(AtomicI64::new(T0));
        let mut db = Db::open_in_memory().unwrap();
        let c = clock.clone();
        db.set_clock(move || c.load(Ordering::SeqCst));
        (db, clock)
    }

    /// New entries start in the Inbox; most tests want a settled one.
    fn mk(db: &Db, text: &str, source: &str) -> i64 {
        let id = db.create_entry(text, source).unwrap();
        db.update_entry(
            id,
            &EntryPatch {
                inbox: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        id
    }

    fn reasons(db: &Db) -> Vec<(String, Reason)> {
        db.review()
            .unwrap()
            .into_iter()
            .map(|r| (r.row.entry.text, r.reason))
            .collect()
    }

    #[test]
    fn open_entry_becomes_stale_on_day_14() {
        let (db, clock) = db();
        mk(&db, "a", "t");
        clock.store(T0 + 14 * DAY - 1, Ordering::SeqCst);
        assert!(reasons(&db).is_empty());
        clock.store(T0 + 14 * DAY, Ordering::SeqCst);
        assert_eq!(reasons(&db), [("a".into(), Reason::Stale)]);
    }

    #[test]
    fn waiting_entry_becomes_stale_on_day_7_or_at_follow_up() {
        let (db, clock) = db();
        let id = mk(&db, "w", "t");
        db.hand_off(id, "Eva", Some(T0 + 3 * DAY)).unwrap();
        clock.store(T0 + 3 * DAY - 1, Ordering::SeqCst);
        assert!(reasons(&db).is_empty());
        clock.store(T0 + 3 * DAY, Ordering::SeqCst);
        assert_eq!(reasons(&db), [("w".into(), Reason::FollowUp)]);
        db.update_entry(
            id,
            &EntryPatch {
                follow_up_at: Some(None),
                ..Default::default()
            },
        )
        .unwrap();
        clock.store(T0 + 3 * DAY + 7 * DAY, Ordering::SeqCst);
        assert_eq!(reasons(&db), [("w".into(), Reason::Stale)]);
    }

    #[test]
    fn inbox_counts_until_cleared() {
        let (db, _) = db();
        let id = mk(&db, "i", "t");
        db.update_entry(
            id,
            &EntryPatch {
                inbox: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(db.review_count().unwrap(), 1);
        db.update_entry(
            id,
            &EntryPatch {
                inbox: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(db.review_count().unwrap(), 0);
    }

    #[test]
    fn snooze_hides_then_returns_once_unless_touched() {
        let (db, clock) = db();
        let id = mk(&db, "s", "t");
        db.update_entry(
            id,
            &EntryPatch {
                inbox: Some(true),
                snooze_until: Some(Some(T0 + 100)),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(db.review_count().unwrap(), 0);
        clock.store(T0 + 100, Ordering::SeqCst);
        assert_eq!(reasons(&db), [("s".into(), Reason::SnoozeEnded)]);
        // Any touch after the snooze ended settles it (inbox still counts).
        clock.store(T0 + 200, Ordering::SeqCst);
        db.update_entry(
            id,
            &EntryPatch {
                description: Some("x".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(reasons(&db), [("s".into(), Reason::Inbox)]);
    }

    #[test]
    fn dont_remind_me_and_closed_never_show() {
        let (db, clock) = db();
        let a = mk(&db, "a", "t");
        let b = mk(&db, "b", "t");
        db.update_entry(
            a,
            &EntryPatch {
                snooze_never: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        db.set_status(b, Status::Done).unwrap();
        clock.store(T0 + 100 * DAY, Ordering::SeqCst);
        assert!(reasons(&db).is_empty());
    }

    #[test]
    fn thresholds_are_settings() {
        let (db, clock) = db();
        db.set_rules(Rules {
            open_days: 2,
            ..Rules::default()
        });
        mk(&db, "a", "t");
        clock.store(T0 + 2 * DAY, Ordering::SeqCst);
        assert_eq!(db.review_count().unwrap(), 1);
    }

    #[test]
    fn order_is_follow_up_first_and_private_text_is_withheld() {
        let (db, clock) = db();
        let stale = mk(&db, "stale", "t");
        let w = mk(&db, "follow", "t");
        db.hand_off(w, "Eva", Some(T0 + 1)).unwrap();
        db.update_entry(
            stale,
            &EntryPatch {
                private: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        clock.store(T0 + 20 * DAY, Ordering::SeqCst);
        let r = reasons(&db);
        assert_eq!(r[0].1, Reason::FollowUp);
        assert_eq!(r[1], ("Private entry".into(), Reason::Stale));
    }

    #[test]
    fn inbox_list_in_browse_holds_what_needs_attention() {
        let (db, clock) = db();
        mk(&db, "a", "t");
        clock.store(T0 + 15 * DAY, Ordering::SeqCst);
        mk(&db, "fresh", "t");
        let rows = db.browse(List::Inbox, "", Sort::Created, &[]).unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].entry.text, "a");
    }

    #[test]
    fn all_open_hides_closed_entries_but_search_finds_them() {
        let (db, clock) = db();
        let id = mk(&db, "finished", "t");
        mk(&db, "still open", "t");
        db.set_status(id, Status::Done).unwrap();
        let all = db.browse(List::All, "", Sort::Created, &[]).unwrap();
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].entry.text, "still open");
        // The Done list still shows it for 30 days, then it only stays searchable.
        assert_eq!(
            db.browse(List::Done, "", Sort::Created, &[]).unwrap().len(),
            1
        );
        clock.store(T0 + 30 * DAY + 1, Ordering::SeqCst);
        assert!(
            db.browse(List::Done, "", Sort::Created, &[])
                .unwrap()
                .is_empty()
        );
        assert_eq!(
            db.browse(List::All, "finished", Sort::Created, &[])
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn brief_groups_by_day() {
        let (db, _) = db();
        let due = mk(&db, "due", "t");
        let soon = mk(&db, "soon", "t");
        let far = mk(&db, "far", "t");
        for (id, at) in [(due, T0 - DAY), (soon, T0 + 2 * DAY), (far, T0 + 30 * DAY)] {
            db.update_entry(
                id,
                &EntryPatch {
                    follow_up_at: Some(Some(at)),
                    ..Default::default()
                },
            )
            .unwrap();
        }
        let b = db.brief(T0 + 3600, T0 + 7 * DAY).unwrap();
        assert_eq!(b.due.len(), 1);
        assert_eq!(b.soon.len(), 1);
        assert!(b.untouched.is_empty());
    }

    #[test]
    fn brief_prompt_once_a_day_after_the_hour_and_snooze_waits() {
        let (db, clock) = db();
        assert!(!db.brief_due("2026-11-18", 4).unwrap());
        assert!(db.brief_due("2026-11-18", 5).unwrap());
        db.brief_answer("2026-11-18", BriefAnswer::Snooze).unwrap();
        assert!(!db.brief_due("2026-11-18", 9).unwrap());
        clock.store(T0 + 3600, Ordering::SeqCst);
        assert!(db.brief_due("2026-11-18", 9).unwrap());
        db.brief_answer("2026-11-18", BriefAnswer::NotToday)
            .unwrap();
        assert!(!db.brief_due("2026-11-18", 9).unwrap());
        assert!(db.brief_due("2026-11-19", 9).unwrap());
    }

    #[test]
    fn goto_is_taken_once() {
        let (db, _) = db();
        db.goto_set("entry:3").unwrap();
        assert_eq!(db.goto_take().unwrap().as_deref(), Some("entry:3"));
        assert_eq!(db.goto_take().unwrap(), None);
    }
}
