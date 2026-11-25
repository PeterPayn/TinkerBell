//! Recurring entries. A fixed schedule: copies appear on their dates whether
//! or not earlier copies are closed. Dates are local "YYYY-MM-DD" text and the
//! UI passes today in, so the core needs no clock or time zone for the rule.
//! When two copies are open at once, `pile_ups` asks whether to pause.

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::browse::PRIVATE_PLACEHOLDER;
use crate::db::{Db, DbError, Result};
use crate::smart::{
    civil_from_days, days_from_civil, format_date, parse_date, weekday, weekday_of,
};

/// How many open copies of one schedule trigger the pause question.
const PILE_UP_AT: i64 = 2;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
#[derive(ts_rs::TS)]
#[ts(rename = "RepeatKind")]
pub enum Kind {
    Daily,
    Weekdays,
    Weekly,
    Monthly,
}

impl Kind {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Kind::Daily => "daily",
            Kind::Weekdays => "weekdays",
            Kind::Weekly => "weekly",
            Kind::Monthly => "monthly",
        }
    }

    fn parse(text: &str) -> Kind {
        match text {
            "weekdays" => Kind::Weekdays,
            "weekly" => Kind::Weekly,
            "monthly" => Kind::Monthly,
            _ => Kind::Daily,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[derive(ts_rs::TS)]
pub struct Rule {
    pub kind: Kind,
    /// Weekly: 0 = Sunday .. 6 = Saturday.
    #[serde(default)]
    pub weekday: Option<i64>,
    /// Monthly: 1..31. Short months use their last day.
    #[serde(default)]
    pub month_day: Option<i64>,
}

impl Rule {
    /// The rule a typed `#every:<spec>` means. `day`, `weekdays`, a weekday
    /// word (`mon`, `friday`) or `month` (the day of month of `today`).
    pub fn parse(spec: &str, today: &str) -> Option<Rule> {
        let now = parse_date(today)?;
        let spec = spec.trim().to_lowercase();
        let rule = |kind, weekday, month_day| {
            Some(Rule {
                kind,
                weekday,
                month_day,
            })
        };
        match spec.as_str() {
            "day" | "daily" => rule(Kind::Daily, None, None),
            "weekdays" | "workdays" => rule(Kind::Weekdays, None, None),
            "week" | "weekly" => rule(Kind::Weekly, Some(weekday_of(now)), None),
            "month" | "monthly" => rule(Kind::Monthly, None, Some(civil_from_days(now).2)),
            other => weekday(other).and_then(|w| rule(Kind::Weekly, Some(w), None)),
        }
    }

    /// The first scheduled day strictly after `day`.
    pub fn next_after(&self, day: i64) -> i64 {
        match self.kind {
            Kind::Daily => day + 1,
            Kind::Weekdays => {
                let mut next = day + 1;
                while matches!(weekday_of(next), 0 | 6) {
                    next += 1;
                }
                next
            }
            Kind::Weekly => {
                let target = self.weekday.unwrap_or(1).rem_euclid(7);
                day + (target - weekday_of(day) - 1).rem_euclid(7) + 1
            }
            Kind::Monthly => {
                let want = self.month_day.unwrap_or(1).clamp(1, 31);
                let (y, m, _) = civil_from_days(day);
                let this_month = month_day_clamped(y, m, want);
                if this_month > day {
                    this_month
                } else if m == 12 {
                    month_day_clamped(y + 1, 1, want)
                } else {
                    month_day_clamped(y, m + 1, want)
                }
            }
        }
    }
}

/// The day count of day `want` in a month, or its last day when it is shorter.
fn month_day_clamped(y: i64, m: i64, want: i64) -> i64 {
    let first = days_from_civil(y, m, 1);
    let next_first = if m == 12 {
        days_from_civil(y + 1, 1, 1)
    } else {
        days_from_civil(y, m + 1, 1)
    };
    first + want.min(next_first - first) - 1
}

/// A schedule as the detail panel shows it.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[derive(ts_rs::TS)]
pub struct Schedule {
    pub id: i64,
    pub rule: Rule,
    pub next_date: String,
    pub paused: bool,
}

/// A schedule with two or more open copies: the pause question.
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[derive(ts_rs::TS)]
pub struct PileUp {
    pub schedule_id: i64,
    /// The newest copy, to open it.
    pub entry_id: i64,
    pub text: String,
    pub open: i64,
}

fn row_schedule(r: &rusqlite::Row) -> rusqlite::Result<Schedule> {
    Ok(Schedule {
        id: r.get(0)?,
        rule: Rule {
            kind: Kind::parse(&r.get::<_, String>(1)?),
            weekday: r.get(2)?,
            month_day: r.get(3)?,
        },
        next_date: r.get(4)?,
        paused: r.get(5)?,
    })
}

const OPEN_COPIES: &str = "SELECT count(*) FROM entry WHERE recurrence_id = ?1
     AND deleted_at IS NULL AND status IN ('open', 'waiting')";

impl Db {
    pub fn schedule_of_entry(&self, entry_id: i64) -> Result<Option<Schedule>> {
        Ok(self
            .conn
            .query_row(
                "SELECT r.id, r.kind, r.weekday, r.month_day, r.next_date, r.paused
                 FROM recurrence r JOIN entry e ON e.recurrence_id = r.id WHERE e.id = ?1",
                [entry_id],
                row_schedule,
            )
            .optional()?)
    }

    /// Sets, changes or (with `None`) ends the repeat of an entry. The entry is
    /// the first copy; the next one comes on the first matching day after today.
    /// Ending a schedule leaves its copies as normal entries.
    pub fn set_recurrence(
        &self,
        entry_id: i64,
        rule: Option<Rule>,
        today: &str,
    ) -> Result<Option<Schedule>> {
        self.writable()?;
        self.get_entry(entry_id)?;
        let today_days = parse_date(today).ok_or(DbError::BadSchedule)?;
        let tx = self.conn.unchecked_transaction()?;
        let existing = self.schedule_of_entry(entry_id)?;
        match (existing, rule) {
            (Some(s), None) => {
                self.conn.execute(
                    "UPDATE entry SET recurrence_id = NULL WHERE recurrence_id = ?1",
                    [s.id],
                )?;
                self.conn
                    .execute("DELETE FROM recurrence WHERE id = ?1", [s.id])?;
            }
            (None, None) => {}
            (Some(s), Some(r)) => {
                self.conn.execute(
                    "UPDATE recurrence SET kind = ?1, weekday = ?2, month_day = ?3, next_date = ?4 WHERE id = ?5",
                    params![
                        r.kind.as_str(),
                        r.weekday,
                        r.month_day,
                        format_date(r.next_after(today_days)),
                        s.id
                    ],
                )?;
            }
            (None, Some(r)) => {
                self.conn.execute(
                    "INSERT INTO recurrence (kind, weekday, month_day, next_date) VALUES (?1, ?2, ?3, ?4)",
                    params![
                        r.kind.as_str(),
                        r.weekday,
                        r.month_day,
                        format_date(r.next_after(today_days))
                    ],
                )?;
                self.conn.execute(
                    "UPDATE entry SET recurrence_id = ?1 WHERE id = ?2",
                    params![self.conn.last_insert_rowid(), entry_id],
                )?;
            }
        }
        self.touch(entry_id)?;
        tx.commit()?;
        self.schedule_of_entry(entry_id)
    }

    /// Restore schedule state inside the caller's transaction, without recomputing next_date.
    pub(crate) fn restore_schedule_snapshot(
        &self,
        entry_id: i64,
        snapshot: Option<&Schedule>,
    ) -> Result<()> {
        let current = self.schedule_of_entry(entry_id)?;
        match (current, snapshot) {
            (Some(old), None) => {
                self.conn.execute(
                    "UPDATE entry SET recurrence_id = NULL WHERE recurrence_id = ?1",
                    [old.id],
                )?;
                self.conn
                    .execute("DELETE FROM recurrence WHERE id = ?1", [old.id])?;
            }
            (old, Some(s)) => {
                if parse_date(&s.next_date).is_none() {
                    return Err(DbError::BadSchedule);
                }
                if let Some(old) = old {
                    self.conn.execute(
                        "UPDATE recurrence SET kind = ?1, weekday = ?2, month_day = ?3, next_date = ?4, paused = ?5 WHERE id = ?6",
                        params![s.rule.kind.as_str(), s.rule.weekday, s.rule.month_day, s.next_date, s.paused, old.id],
                    )?;
                } else {
                    self.conn.execute(
                        "INSERT INTO recurrence (kind, weekday, month_day, next_date, paused) VALUES (?1, ?2, ?3, ?4, ?5)",
                        params![s.rule.kind.as_str(), s.rule.weekday, s.rule.month_day, s.next_date, s.paused],
                    )?;
                    self.conn.execute(
                        "UPDATE entry SET recurrence_id = ?1 WHERE id = ?2",
                        params![self.conn.last_insert_rowid(), entry_id],
                    )?;
                }
            }
            (None, None) => {}
        }
        Ok(())
    }

    /// Makes the copies that are due on or before `today`. A schedule that
    /// missed several dates makes one copy, not one per date. Paused schedules
    /// make none. Safe to call often, and from both windows. Returns how many
    /// copies were made. Each copy and its schedule advance commit together.
    pub fn run_recurrences(&self, today: &str) -> Result<usize> {
        self.writable()?;
        let today_days = parse_date(today).ok_or(DbError::BadSchedule)?;
        let due: Vec<(Schedule, i64)> = {
            let mut st = self.conn.prepare(
                "SELECT id, kind, weekday, month_day, next_date, paused FROM recurrence
                 WHERE paused = 0 ORDER BY id",
            )?;
            st.query_map([], row_schedule)?
                .collect::<std::result::Result<Vec<_>, _>>()?
                .into_iter()
                .filter_map(|s| {
                    let next = parse_date(&s.next_date)?;
                    (next <= today_days).then_some((s, next))
                })
                .collect()
        };
        let mut made = 0;
        for (s, next) in due {
            // The newest copy is the template; if every copy is gone, so is the schedule.
            let source: Option<i64> = self
                .conn
                .query_row(
                    "SELECT id FROM entry WHERE recurrence_id = ?1 AND deleted_at IS NULL
                     ORDER BY id DESC LIMIT 1",
                    [s.id],
                    |r| r.get(0),
                )
                .optional()?;
            let Some(source) = source else {
                self.conn
                    .execute("DELETE FROM recurrence WHERE id = ?1", [s.id])?;
                continue;
            };
            let mut last = next;
            while s.rule.next_after(last) <= today_days {
                last = s.rule.next_after(last);
            }
            let e = self.get_entry(source)?;
            let tag_ids: Vec<i64> = self.tags_of_entry(source)?.iter().map(|t| t.id).collect();
            let person_ids: Vec<i64> = self
                .persons_of_entry(source)?
                .iter()
                .map(|p| p.id)
                .collect();
            let now = self.now();
            let tx = self.conn.unchecked_transaction()?;
            tx.execute(
                "INSERT INTO entry (text, description, status, handed_to, follow_up_at,
                 private, inbox, important, snooze_until, snooze_never, source,
                 created_at, modified_at, timing_at, recurrence_id)
                 VALUES (?1, ?2, 'open', NULL, ?3, ?4, 0, ?5, NULL, 0, 'recurring',
                 ?3, ?3, ?3, ?6)",
                params![e.text, e.description, now, e.private, e.important, s.id],
            )?;
            let id = tx.last_insert_rowid();
            for tag_id in &tag_ids {
                tx.execute(
                    "INSERT INTO entry_tag (entry_id, tag_id) VALUES (?1, ?2)",
                    params![id, tag_id],
                )?;
                tx.execute(
                    "UPDATE tag SET use_count = use_count + 1 WHERE id = ?1",
                    [tag_id],
                )?;
            }
            for person_id in &person_ids {
                tx.execute(
                    "INSERT INTO entry_person (entry_id, person_id) VALUES (?1, ?2)",
                    params![id, person_id],
                )?;
                tx.execute(
                    "UPDATE person SET use_count = use_count + 1 WHERE id = ?1",
                    [person_id],
                )?;
            }
            tx.execute(
                "INSERT INTO history (entry_id, at, field, old, new)
                 VALUES (?1, ?2, 'created', NULL, ?3)",
                params![id, now, e.text],
            )?;
            tx.execute(
                "UPDATE recurrence SET next_date = ?1 WHERE id = ?2",
                params![format_date(s.rule.next_after(last)), s.id],
            )?;
            tx.commit()?;
            made += 1;
        }
        Ok(made)
    }

    /// Schedules with two or more open copies that nobody answered yet. The
    /// question comes back only after the open count has dropped below two.
    pub fn pile_ups(&self) -> Result<Vec<PileUp>> {
        // Re-arming is a write; a read-only database just keeps the old state.
        let _ = self.conn.execute(
            "UPDATE recurrence SET asked = 0 WHERE asked = 1 AND
             (SELECT count(*) FROM entry WHERE recurrence_id = recurrence.id
              AND deleted_at IS NULL AND status IN ('open', 'waiting')) < ?1",
            [PILE_UP_AT],
        );
        let ids: Vec<i64> = {
            let mut st = self
                .conn
                .prepare("SELECT id FROM recurrence WHERE paused = 0 AND asked = 0 ORDER BY id")?;
            st.query_map([], |r| r.get(0))?
                .collect::<std::result::Result<Vec<_>, _>>()?
        };
        let mut out = Vec::new();
        for id in ids {
            let open: i64 = self.conn.query_row(OPEN_COPIES, [id], |r| r.get(0))?;
            if open < PILE_UP_AT {
                continue;
            }
            let (entry_id, text, private): (i64, String, bool) = self.conn.query_row(
                "SELECT id, text, private FROM entry WHERE recurrence_id = ?1
                 AND deleted_at IS NULL ORDER BY id DESC LIMIT 1",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )?;
            out.push(PileUp {
                schedule_id: id,
                entry_id,
                text: if private {
                    PRIVATE_PLACEHOLDER.to_string()
                } else {
                    text
                },
                open,
            });
        }
        Ok(out)
    }

    /// The answer to the pause question, and the Resume button. Either way
    /// the question counts as answered until the pile has gone down.
    pub fn set_schedule_paused(&self, schedule_id: i64, paused: bool) -> Result<()> {
        self.writable()?;
        let n = self.conn.execute(
            "UPDATE recurrence SET paused = ?1, asked = 1 WHERE id = ?2",
            params![paused, schedule_id],
        )?;
        if n == 0 {
            return Err(DbError::NotFound);
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entry::Status;

    // 2026-11-19 is a Thursday.
    const TODAY: &str = "2026-11-19";

    fn day(text: &str) -> i64 {
        parse_date(text).unwrap()
    }

    fn next(rule: Rule, from: &str) -> String {
        format_date(rule.next_after(day(from)))
    }

    fn rule(spec: &str) -> Rule {
        Rule::parse(spec, TODAY).unwrap()
    }

    #[test]
    fn parses_the_typed_words() {
        assert_eq!(rule("day").kind, Kind::Daily);
        assert_eq!(rule("Weekdays").kind, Kind::Weekdays);
        assert_eq!(rule("mon").weekday, Some(1));
        assert_eq!(rule("friday").weekday, Some(5));
        assert_eq!(rule("weekly").weekday, Some(4));
        assert_eq!(rule("month").month_day, Some(19));
        assert!(Rule::parse("fortnight", TODAY).is_none());
    }

    #[test]
    fn daily_weekdays_and_weekly() {
        assert_eq!(next(rule("day"), "2026-11-30"), "2026-12-01");
        assert_eq!(next(rule("weekdays"), "2026-11-19"), "2026-11-20");
        assert_eq!(next(rule("weekdays"), "2026-11-20"), "2026-11-23");
        assert_eq!(next(rule("weekdays"), "2026-11-21"), "2026-11-23");
        assert_eq!(next(rule("mon"), "2026-11-19"), "2026-11-23");
        assert_eq!(next(rule("mon"), "2026-11-23"), "2026-11-30");
        assert_eq!(next(rule("thu"), "2026-11-19"), "2026-11-26");
    }

    #[test]
    fn monthly_clamps_short_months_and_crosses_the_year() {
        let r = Rule {
            kind: Kind::Monthly,
            weekday: None,
            month_day: Some(31),
        };
        assert_eq!(next(r, "2026-01-31"), "2026-02-28");
        assert_eq!(next(r, "2026-02-28"), "2026-03-31");
        assert_eq!(next(r, "2026-12-31"), "2027-01-31");
        let r = Rule {
            month_day: Some(15),
            ..r
        };
        assert_eq!(next(r, "2026-11-10"), "2026-11-15");
        assert_eq!(next(r, "2026-11-15"), "2026-12-15");
        assert_eq!(next(r, "2026-12-20"), "2027-01-15");
    }

    fn db() -> Db {
        Db::open_in_memory().unwrap()
    }

    #[test]
    fn copies_come_on_their_dates_whether_or_not_the_last_is_closed() {
        let db = db();
        let id = db.create_entry("Weekly report", "t").unwrap();
        let s = db
            .set_recurrence(id, Some(rule("fri")), TODAY)
            .unwrap()
            .unwrap();
        assert_eq!(s.next_date, "2026-11-20");
        assert_eq!(db.run_recurrences(TODAY).unwrap(), 0);
        assert_eq!(db.run_recurrences("2026-11-20").unwrap(), 1);
        assert_eq!(db.run_recurrences("2026-11-20").unwrap(), 0);
        db.set_status(id, Status::Done).unwrap();
        assert_eq!(db.run_recurrences("2026-11-27").unwrap(), 1);
        let texts: Vec<_> = db
            .list_entries(None)
            .unwrap()
            .into_iter()
            .map(|e| e.text)
            .collect();
        assert_eq!(texts.iter().filter(|t| *t == "Weekly report").count(), 3);
    }

    #[test]
    fn copy_keeps_persons() {
        let db = db();
        let p = db.create_person("Chris").unwrap();
        let id = db.create_entry("Sync", "t").unwrap();
        db.attach_person(id, p).unwrap();
        db.set_recurrence(id, Some(rule("day")), TODAY).unwrap();
        assert_eq!(db.run_recurrences("2026-11-20").unwrap(), 1);
        let copies = db.list_entries(None).unwrap();
        let copy = copies.iter().find(|e| e.id != id).unwrap();
        assert_eq!(db.persons_of_entry(copy.id).unwrap().len(), 1);
    }

    #[test]
    fn failed_schedule_advance_rolls_copy_back() {
        let db = db();
        let id = db.create_entry("Daily", "t").unwrap();
        db.set_recurrence(id, Some(rule("day")), TODAY).unwrap();
        db.conn
            .execute_batch(
                "CREATE TRIGGER reject_advance BEFORE UPDATE OF next_date ON recurrence
             BEGIN SELECT RAISE(ABORT, 'test failure'); END;",
            )
            .unwrap();
        assert!(db.run_recurrences("2026-11-20").is_err());
        assert_eq!(db.list_entries(None).unwrap().len(), 1);
        db.conn
            .execute_batch("DROP TRIGGER reject_advance")
            .unwrap();
        assert_eq!(db.run_recurrences("2026-11-20").unwrap(), 1);
    }

    #[test]
    fn missed_dates_make_one_copy() {
        let db = db();
        let id = db.create_entry("Daily check", "t").unwrap();
        db.set_recurrence(id, Some(rule("day")), TODAY).unwrap();
        assert_eq!(db.run_recurrences("2026-11-27").unwrap(), 1);
        let s = db.schedule_of_entry(id).unwrap().unwrap();
        assert_eq!(s.next_date, "2026-11-28");
    }

    #[test]
    fn copy_keeps_text_tags_and_private_flag() {
        let db = db();
        let tag = db.create_tag("Admin").unwrap();
        let id = db
            .create_entry_tagged("Timesheet", "t", &[tag], true, false, None)
            .unwrap();
        db.set_recurrence(id, Some(rule("day")), TODAY).unwrap();
        db.run_recurrences("2026-11-20").unwrap();
        let copy = db
            .list_entries(None)
            .unwrap()
            .into_iter()
            .find(|e| e.source == "recurring")
            .unwrap();
        assert_eq!(copy.text, "Timesheet");
        assert!(copy.private && !copy.inbox && copy.follow_up_at.is_some());
        assert_eq!(db.tags_of_entry(copy.id).unwrap().len(), 1);
    }

    #[test]
    fn two_open_copies_ask_once_and_rearm_when_the_pile_goes_down() {
        let db = db();
        let id = db.create_entry("Report", "t").unwrap();
        let sid = db
            .set_recurrence(id, Some(rule("day")), TODAY)
            .unwrap()
            .unwrap()
            .id;
        assert!(db.pile_ups().unwrap().is_empty());
        db.run_recurrences("2026-11-20").unwrap();
        let q = db.pile_ups().unwrap();
        assert_eq!((q.len(), q[0].open, q[0].schedule_id), (1, 2, sid));
        db.set_schedule_paused(sid, false).unwrap();
        assert!(db.pile_ups().unwrap().is_empty());
        db.set_status(id, Status::Done).unwrap();
        assert!(db.pile_ups().unwrap().is_empty());
        db.run_recurrences("2026-11-21").unwrap();
        assert_eq!(db.pile_ups().unwrap().len(), 1);
    }

    #[test]
    fn pausing_stops_copies_and_resume_continues() {
        let db = db();
        let id = db.create_entry("Report", "t").unwrap();
        let sid = db
            .set_recurrence(id, Some(rule("day")), TODAY)
            .unwrap()
            .unwrap()
            .id;
        db.set_schedule_paused(sid, true).unwrap();
        assert_eq!(db.run_recurrences("2026-11-25").unwrap(), 0);
        assert!(db.schedule_of_entry(id).unwrap().unwrap().paused);
        db.set_schedule_paused(sid, false).unwrap();
        assert_eq!(db.run_recurrences("2026-11-25").unwrap(), 1);
    }

    #[test]
    fn ending_a_schedule_keeps_the_copies_and_changing_it_reschedules() {
        let db = db();
        let id = db.create_entry("Report", "t").unwrap();
        db.set_recurrence(id, Some(rule("day")), TODAY).unwrap();
        db.run_recurrences("2026-11-20").unwrap();
        let s = db
            .set_recurrence(id, Some(rule("mon")), "2026-11-20")
            .unwrap()
            .unwrap();
        assert_eq!(s.next_date, "2026-11-23");
        assert!(db.set_recurrence(id, None, TODAY).unwrap().is_none());
        assert_eq!(db.run_recurrences("2026-12-30").unwrap(), 0);
        assert_eq!(db.list_entries(None).unwrap().len(), 2);
    }

    #[test]
    fn private_text_is_masked_in_the_question_and_bad_dates_fail() {
        let db = db();
        let id = db
            .create_entry_tagged("secret", "t", &[], true, false, None)
            .unwrap();
        db.set_recurrence(id, Some(rule("day")), TODAY).unwrap();
        db.run_recurrences("2026-11-20").unwrap();
        assert_eq!(db.pile_ups().unwrap()[0].text, PRIVATE_PLACEHOLDER);
        assert!(matches!(
            db.set_recurrence(id, None, "nope"),
            Err(DbError::BadSchedule)
        ));
    }
}
