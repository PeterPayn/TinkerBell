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
    /// Done entries leave the default lists after this long.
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
#[derive(ts_rs::TS)]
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

#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct ReviewRow {
    #[serde(flatten)]
    pub row: Row,
    pub reason: Reason,
}

/// The morning brief. Private text is withheld like in every list.
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct Brief {
    /// Follow-up date today or earlier, most overdue first.
    pub due: Vec<Row>,
    /// Added today, still in the Inbox, no date or snooze yet. Oldest first.
    pub added: Vec<Row>,
    /// Follow-up date after today, up to the look-ahead end.
    pub soon: Vec<Row>,
    /// Open entries nobody touched for the open threshold.
    pub untouched: Vec<Row>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
#[derive(ts_rs::TS)]
pub enum BriefAnswer {
    Yes,
    NotToday,
    Snooze,
}

const KEY_DONE_DAY: &str = "brief_done_day";
const KEY_SNOOZE_UNTIL: &str = "brief_snooze_until";
/// Entries taken out of the brief with "Next": "id:secs,id:secs".
const KEY_SEEN: &str = "brief_seen";

/// The local day the brief is for. The UI knows the local day, so it passes
/// where today ends and where the look-ahead ends (Unix seconds).
/// `keep`: the selected entry stays in the brief while it is being edited;
/// it leaves only when it is snoozed, closed, deleted or sent on with Next.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, ts_rs::TS)]
pub struct BriefWindow {
    pub today_end: i64,
    pub soon_end: i64,
    #[serde(default)]
    pub keep: Option<i64>,
}

/// Brief group: due today or overdue, added today, due soon, sitting untouched.
pub const BRIEF_DUE: u8 = 0;
pub const BRIEF_SOON: u8 = 1;
pub const BRIEF_UNTOUCHED: u8 = 2;
/// Added today and not planned yet (owner decision 2026-12-01). The number is new, the list order is
/// `brief_rank`: due, added, soon, untouched.
pub const BRIEF_ADDED: u8 = 3;

/// Where a brief group sits in the list.
pub const fn brief_rank(group: u8) -> u8 {
    match group {
        BRIEF_DUE => 0,
        BRIEF_ADDED => 1,
        BRIEF_SOON => 2,
        _ => 3,
    }
}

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
            // Changing the follow-up or snooze after the snooze ended settles it (owner decision 2026-11-23).
            ended = e.timing_at < until;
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

    /// Ids sent on with "Next" during the day that ends at `today_end`.
    pub(crate) fn brief_seen(&self, today_end: i64) -> Result<std::collections::HashSet<i64>> {
        let since = today_end - DAY;
        Ok(self
            .seen_pairs()?
            .into_iter()
            .filter(|&(_, at)| at > since)
            .map(|(id, _)| id)
            .collect())
    }

    fn seen_pairs(&self) -> Result<Vec<(i64, i64)>> {
        Ok(self
            .meta_get(KEY_SEEN)?
            .unwrap_or_default()
            .split(',')
            .filter_map(|p| {
                let (id, at) = p.split_once(':')?;
                Some((id.parse().ok()?, at.parse().ok()?))
            })
            .collect())
    }

    /// "Next" in the brief: the entry leaves today's brief (it comes back
    /// tomorrow if it still needs attention) and loses its Inbox flag.
    /// Nothing else changes: an overdue entry stays overdue in the lists.
    pub fn brief_next(&self, id: i64) -> Result<()> {
        let now = self.now();
        let mut pairs: Vec<(i64, i64)> = self
            .seen_pairs()?
            .into_iter()
            .filter(|&(i, at)| i != id && at > now - 2 * DAY)
            .collect();
        pairs.push((id, now));
        let text: Vec<String> = pairs.iter().map(|(i, at)| format!("{i}:{at}")).collect();
        self.meta_set(KEY_SEEN, &text.join(","))?;
        if self.get_entry(id)?.inbox {
            self.update_entry(
                id,
                &crate::entry::EntryPatch {
                    inbox: Some(false),
                    ..Default::default()
                },
            )?;
        }
        Ok(())
    }

    /// "Today" (owner decision 2026-11-23): the entry needs the user today. Open
    /// entries whose follow-up is due by the end of today, or snoozed until
    /// later today, or whose snooze ran out with no follow-up or snooze change since
    /// (`timing_at`, as in `review_reason`). Snoozed to a later day: not today.
    pub(crate) fn in_today(&self, e: &Entry, today_end: i64) -> bool {
        if e.deleted_at.is_some() || e.status.is_closed() || e.snooze_never {
            return false;
        }
        if let Some(s) = e.snooze_until {
            if s > today_end {
                return false;
            }
            if s > self.now() || e.timing_at < s {
                return true;
            }
        }
        e.follow_up_at.is_some_and(|f| f <= today_end)
    }

    /// "Added today" (owner decision 2026-12-01): a new entry that is still in the Inbox and has no
    /// follow-up and no snooze. It shows in Today and the brief on the day it was made, so a task
    /// captured after the brief is not lost until someone plans it. A date, a snooze, Next or Done
    /// takes it out; editing the text does not. Tomorrow it is no longer "added today".
    pub(crate) fn added_today(&self, e: &Entry, today_end: i64) -> bool {
        e.inbox
            && e.status == Status::Open
            && e.follow_up_at.is_none()
            && e.snooze_until.is_none()
            && !e.snooze_never
            && e.deleted_at.is_none()
            && e.created_at > today_end - DAY
    }

    /// The group of an entry in the Today panel (`seen` is `None`) or in the
    /// brief (`seen` holds the entries sent on with Next today). The brief is
    /// Today minus what was reviewed today: Next-ed, or snoozed (still asleep).
    /// "Soon" is the follow-up, else the running snooze, within the look-ahead.
    pub(crate) fn day_group(
        &self,
        e: &Entry,
        w: &BriefWindow,
        seen: Option<&std::collections::HashSet<i64>>,
    ) -> Option<u8> {
        let now = self.now();
        let asleep = e.snooze_until.is_some_and(|s| s > now);
        if e.deleted_at.is_some() || e.status.is_closed() || e.snooze_never {
            return None;
        }
        if let Some(seen) = seen
            && (asleep || seen.contains(&e.id))
        {
            return None;
        }
        if self.in_today(e, w.today_end) {
            return Some(BRIEF_DUE);
        }
        if self.added_today(e, w.today_end) {
            return Some(BRIEF_ADDED);
        }
        let when = if asleep {
            e.snooze_until
        } else {
            e.follow_up_at
        };
        if when.is_some_and(|t| t > w.today_end && t <= w.soon_end) {
            return Some(BRIEF_SOON);
        }
        if e.status == Status::Open
            && !asleep
            && e.modified_at <= now - self.rules.get().open_days * DAY
        {
            return Some(BRIEF_UNTOUCHED);
        }
        (seen.is_some() && w.keep == Some(e.id)).then_some(BRIEF_UNTOUCHED)
    }

    /// The Today panel for a day (no entry open): see `day_group`.
    pub fn brief(&self, today_end: i64, soon_end: i64) -> Result<Brief> {
        let w = BriefWindow {
            today_end,
            soon_end,
            keep: None,
        };
        let (mut due, mut added, mut soon, mut untouched) =
            (Vec::new(), Vec::new(), Vec::new(), Vec::new());
        for e in self.list_entries(None)? {
            match self.day_group(&e, &w, None) {
                Some(BRIEF_DUE) => due.push(e),
                Some(BRIEF_ADDED) => added.push(e),
                Some(BRIEF_SOON) => soon.push(e),
                Some(_) => untouched.push(e),
                None => {}
            }
        }
        // The time shown is the follow-up date, else the snooze time.
        let when = |e: &Entry| e.follow_up_at.or(e.snooze_until);
        due.sort_by_key(|e| (when(e), e.id));
        added.sort_by_key(|e| (e.created_at, e.id));
        soon.sort_by_key(|e| (when(e), e.id));
        untouched.sort_by_key(|e| (e.modified_at, e.id));
        let rows =
            |v: Vec<Entry>| -> Result<Vec<Row>> { v.into_iter().map(|e| self.row_of(e)).collect() };
        Ok(Brief {
            due: rows(due)?,
            added: rows(added)?,
            soon: rows(soon)?,
            untouched: rows(untouched)?,
        })
    }

    /// How many entries the brief holds right now: Today and the rest of the brief, minus what was
    /// sent on with Next. The number beside the Morning brief button.
    pub fn brief_count(&self, today_end: i64, soon_end: i64) -> Result<usize> {
        let w = BriefWindow {
            today_end,
            soon_end,
            keep: None,
        };
        let seen = self.brief_seen(today_end)?;
        Ok(self
            .list_entries(None)?
            .iter()
            .filter(|e| self.day_group(e, &w, Some(&seen)).is_some())
            .count())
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
    /// should go ("entry:12", "brief", "help:topic" or "settings"); the main window takes it once.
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
            attachment_count: self.attachment_count(entry.id)?,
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
    fn snooze_hides_then_returns_until_its_timing_changes() {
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
        // Editing text, description or tags does not settle it (owner decision 2026-11-23).
        clock.store(T0 + 200, Ordering::SeqCst);
        db.update_entry(
            id,
            &EntryPatch {
                description: Some("x".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(reasons(&db), [("s".into(), Reason::SnoozeEnded)]);
        // A follow-up or snooze change after it ended settles it, and planning takes it out of the Inbox.
        db.update_entry(
            id,
            &EntryPatch {
                follow_up_at: Some(Some(T0 + 10 * DAY)),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(reasons(&db).is_empty());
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

    /// Owner decision 2026-12-01: a task added today, still in the Inbox with no date or snooze, shows in
    /// Today and the brief ("Added today") until it is planned, sent on or closed. It does not stay for tomorrow.
    #[test]
    fn added_today_shows_until_planned_and_counts_in_the_brief() {
        use crate::browse::Sort;
        let (db, clock) = db();
        let today_end = T0 + 3600;
        let soon_end = T0 + 7 * DAY;
        // The brief was done this morning; the task comes later.
        clock.store(T0 + 600, Ordering::SeqCst);
        let fresh = db.create_entry("buy stamps", "t").unwrap();
        assert!(db.get_entry(fresh).unwrap().inbox);
        let b = db.brief(today_end, soon_end).unwrap();
        assert_eq!(b.added.len(), 1);
        assert!(b.due.is_empty() && b.soon.is_empty() && b.untouched.is_empty());
        assert_eq!(db.brief_count(today_end, soon_end).unwrap(), 1);
        // The brief list shows it, the group sits right after "due".
        let overdue = mk(&db, "overdue", "t");
        db.update_entry(
            overdue,
            &EntryPatch {
                follow_up_at: Some(Some(T0 - DAY)),
                ..Default::default()
            },
        )
        .unwrap();
        let w = BriefWindow {
            today_end,
            soon_end,
            keep: None,
        };
        let order: Vec<i64> = db
            .browse_brief(&w, "", Sort::Created, &[], &[], &[], &[])
            .unwrap()
            .iter()
            .map(|r| r.entry.id)
            .collect();
        assert_eq!(order, vec![overdue, fresh]);
        // Editing the text keeps it there.
        db.update_entry(
            fresh,
            &EntryPatch {
                text: Some("buy stamps today".into()),
                ..Default::default()
            },
        )
        .unwrap();
        assert_eq!(db.brief(today_end, soon_end).unwrap().added.len(), 1);
        // A snooze later today moves it to "due"; a date a day away moves it to "soon"; Next or Done removes it.
        let moved = |patch: EntryPatch| {
            db.update_entry(fresh, &patch).unwrap();
            let b = db.brief(today_end, soon_end).unwrap();
            (b.added.len(), b.due.len(), b.soon.len())
        };
        assert_eq!(
            moved(EntryPatch {
                snooze_until: Some(Some(T0 + 1200)),
                ..Default::default()
            }),
            (0, 2, 0)
        );
        assert_eq!(
            moved(EntryPatch {
                snooze_until: Some(None),
                follow_up_at: Some(Some(T0 + 2 * DAY)),
                ..Default::default()
            }),
            (0, 1, 1)
        );
        db.update_entry(
            fresh,
            &EntryPatch {
                follow_up_at: Some(None),
                ..Default::default()
            },
        )
        .unwrap();
        // Planning it took it out of the Inbox; clearing the date does not bring it back.
        assert_eq!(db.brief(today_end, soon_end).unwrap().added.len(), 0);
        db.brief_next(fresh).unwrap();
        assert_eq!(db.brief(today_end, soon_end).unwrap().added.len(), 0);
        // Tomorrow it is no longer "added today", even in the Inbox.
        let other = db.create_entry("older", "t").unwrap();
        let tomorrow = today_end + DAY;
        assert_eq!(db.brief(today_end, soon_end).unwrap().added.len(), 1);
        assert!(db.brief(tomorrow, soon_end + DAY).unwrap().added.is_empty());
        db.set_status(other, Status::Done).unwrap();
        assert_eq!(db.brief(today_end, soon_end).unwrap().added.len(), 0);
    }

    #[test]
    fn brief_list_leaves_on_snooze_and_next_and_keeps_the_edited_one() {
        use crate::browse::Sort;
        let (db, _) = db();
        let a = mk(&db, "a", "t");
        let b = mk(&db, "b", "t");
        let c = mk(&db, "c", "t");
        for id in [a, b, c] {
            db.update_entry(
                id,
                &EntryPatch {
                    follow_up_at: Some(Some(T0 - DAY)),
                    inbox: Some(true),
                    ..Default::default()
                },
            )
            .unwrap();
        }
        let w = BriefWindow {
            today_end: T0 + 3600,
            soon_end: T0 + 7 * DAY,
            keep: None,
        };
        let ids = |w: &BriefWindow| -> Vec<i64> {
            db.browse_brief(w, "", Sort::Created, &[], &[], &[], &[])
                .unwrap()
                .iter()
                .map(|r| r.entry.id)
                .collect()
        };
        assert_eq!(ids(&w).len(), 3);
        // Snooze: leaves the brief.
        db.update_entry(
            a,
            &EntryPatch {
                snooze_until: Some(Some(T0 + 600)),
                ..Default::default()
            },
        )
        .unwrap();
        // Next: leaves the brief, stays overdue, loses Inbox.
        db.brief_next(b).unwrap();
        assert_eq!(ids(&w), vec![c]);
        let gone = db.get_entry(b).unwrap();
        assert_eq!(gone.follow_up_at, Some(T0 - DAY));
        assert!(!gone.inbox);
        // Tomorrow it is back.
        let tomorrow = BriefWindow {
            today_end: T0 + DAY + 3600,
            ..w
        };
        assert!(ids(&tomorrow).contains(&b));
        // The one being edited stays even when it no longer matches.
        db.update_entry(
            c,
            &EntryPatch {
                follow_up_at: Some(None),
                inbox: Some(false),
                ..Default::default()
            },
        )
        .unwrap();
        assert!(ids(&w).is_empty());
        assert_eq!(ids(&BriefWindow { keep: Some(c), ..w }), vec![c]);
    }

    /// Owner decisions 2026-11-23: Today and the brief count the same set; the brief is
    /// Today minus what was reviewed today (Next, or snoozed to later today).
    #[test]
    fn today_and_brief_count_follow_ups_and_snoozes_the_same_way() {
        use crate::browse::Sort;
        let (db, clock) = db();
        let today_end = T0 + 3600;
        let w = BriefWindow {
            today_end,
            soon_end: T0 + 3 * DAY,
            keep: None,
        };
        let set = |id: i64, p: EntryPatch| {
            db.update_entry(id, &p).unwrap();
        };
        let overdue = mk(&db, "overdue", "t");
        set(
            overdue,
            EntryPatch {
                follow_up_at: Some(Some(T0 - DAY)),
                ..Default::default()
            },
        );
        let later_today = mk(&db, "later today", "t");
        set(
            later_today,
            EntryPatch {
                snooze_until: Some(Some(T0 + 600)),
                ..Default::default()
            },
        );
        let ran_out = mk(&db, "ran out", "t");
        let settled = mk(&db, "settled", "t");
        let edited = mk(&db, "edited", "t");
        let tomorrow = mk(&db, "tomorrow", "t");
        let far = mk(&db, "far", "t");
        let next_ed = mk(&db, "next-ed", "t");
        set(
            next_ed,
            EntryPatch {
                follow_up_at: Some(Some(T0 - 60)),
                ..Default::default()
            },
        );
        // Snoozes set yesterday that ran out by now.
        clock.store(T0 - DAY, Ordering::SeqCst);
        set(
            ran_out,
            EntryPatch {
                snooze_until: Some(Some(T0 - 100)),
                ..Default::default()
            },
        );
        for id in [settled, edited] {
            set(
                id,
                EntryPatch {
                    snooze_until: Some(Some(T0 - 100)),
                    ..Default::default()
                },
            );
        }
        // Overdue, but snoozed to a later day: leaves Today.
        set(
            tomorrow,
            EntryPatch {
                follow_up_at: Some(Some(T0 - DAY)),
                snooze_until: Some(Some(T0 + DAY)),
                ..Default::default()
            },
        );
        set(
            far,
            EntryPatch {
                follow_up_at: Some(Some(T0 - DAY)),
                snooze_until: Some(Some(T0 + 10 * DAY)),
                ..Default::default()
            },
        );
        clock.store(T0, Ordering::SeqCst);
        // After the snooze ended: a text, description or tag edit does not settle it; a timing change does.
        set(
            edited,
            EntryPatch {
                description: Some("x".into()),
                ..Default::default()
            },
        );
        set(
            settled,
            EntryPatch {
                follow_up_at: Some(Some(T0 + 30 * DAY)),
                ..Default::default()
            },
        );
        db.brief_next(next_ed).unwrap();

        let ids = |rows: &[Row]| -> Vec<String> {
            let mut v: Vec<String> = rows.iter().map(|r| r.entry.text.clone()).collect();
            v.sort();
            v
        };
        let today = db.brief(today_end, w.soon_end).unwrap();
        assert_eq!(
            ids(&today.due),
            ["edited", "later today", "next-ed", "overdue", "ran out"]
        );
        // A snooze ending within the look-ahead shows as due soon; a later one nowhere.
        assert_eq!(ids(&today.soon), ["tomorrow"]);
        assert!(!ids(&today.untouched).contains(&"far".to_string()));

        let brief = db
            .browse_brief(&w, "", Sort::Created, &[], &[], &[], &[])
            .unwrap();
        assert_eq!(ids(&brief), ["edited", "overdue", "ran out"]);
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

    #[test]
    fn shared_today_vectors() {
        let now = 1_800_000_000_i64;
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(move || now);
        let cases: serde_json::Value =
            serde_json::from_str(include_str!("../../../tools/rules-cases.json")).unwrap();
        for c in cases.as_array().unwrap() {
            let id = db
                .create_entry(c["name"].as_str().unwrap(), "test")
                .unwrap();
            let offset = |v: &serde_json::Value| v.as_i64().map(|n| now + n);
            db.conn
                .execute(
                    "UPDATE entry SET follow_up_at = ?1, snooze_until = ?2, timing_at = ?3,
                 snooze_never = ?4 WHERE id = ?5",
                    rusqlite::params![
                        offset(&c["due"]),
                        offset(&c["snooze"]),
                        offset(&c["timing"]),
                        c["never"].as_bool().unwrap(),
                        id
                    ],
                )
                .unwrap();
            let e = db.get_entry(id).unwrap();
            assert_eq!(
                db.in_today(&e, now + 36_000),
                c["today"].as_bool().unwrap(),
                "{}",
                c["name"]
            );
            let w = BriefWindow {
                today_end: now + 36_000,
                soon_end: now + 3 * DAY,
                keep: None,
            };
            let seen = std::collections::HashSet::new();
            assert_eq!(
                db.day_group(&e, &w, Some(&seen)).is_some(),
                c["brief"].as_bool().unwrap(),
                "{}",
                c["name"]
            );
        }
    }
}
