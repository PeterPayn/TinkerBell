//! "Add to calendar": one entry becomes one iCalendar (`.ics`) event that the
//! default calendar app opens as a new appointment. The file goes into a
//! folder next to the exe (the caller passes it). Times are floating local
//! time, so the clock time lands the same in the calendar. Private entries
//! are never sent.

use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime};

use crate::db::{Db, DbError, Result};
use crate::smart::{civil_from_days, parse_date};

/// Old calendar files are removed after this long.
const KEEP: Duration = Duration::from_secs(24 * 3600);

/// `"YYYY-MM-DD"` and `"HH:MM"` to minutes since 1970-01-01 00:00 local.
fn minutes_of(date: &str, time: &str) -> Option<i64> {
    let (h, m) = time.split_once(':')?;
    let (h, m): (i64, i64) = (h.parse().ok()?, m.parse().ok()?);
    if time.len() != 5 || !(0..24).contains(&h) || !(0..60).contains(&m) {
        return None;
    }
    Some(parse_date(date)? * 1440 + h * 60 + m)
}

/// `20261120T093000` for minutes since the epoch (seconds are 00).
fn stamp(minutes: i64) -> String {
    let (y, m, d) = civil_from_days(minutes.div_euclid(1440));
    let in_day = minutes.rem_euclid(1440);
    format!("{y:04}{m:02}{d:02}T{:02}{:02}00", in_day / 60, in_day % 60)
}

fn escape(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            ';' => out.push_str("\\;"),
            ',' => out.push_str("\\,"),
            '\r' => {}
            '\n' => out.push_str("\\n"),
            c => out.push(c),
        }
    }
    out
}

/// A content line, folded at 75 bytes (never inside a character), CRLF-ended.
fn line(name: &str, value: &str) -> String {
    let full = format!("{name}:{value}");
    let mut out = String::new();
    let mut width = 0;
    for c in full.chars() {
        let len = c.len_utf8();
        if width + len > 75 {
            out.push_str("\r\n ");
            width = 1;
        }
        out.push(c);
        width += len;
    }
    out.push_str("\r\n");
    out
}

/// The calendar text for one event.
pub fn event(
    uid: &str,
    now_unix: i64,
    summary: &str,
    description: &str,
    start: i64,
    minutes: i64,
) -> String {
    let utc = stamp(now_unix.div_euclid(60));
    let mut out = String::new();
    out.push_str("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//TinkerBell//EN\r\nCALSCALE:GREGORIAN\r\nMETHOD:PUBLISH\r\nBEGIN:VEVENT\r\n");
    out.push_str(&line("UID", uid));
    out.push_str(&line("DTSTAMP", &format!("{utc}Z")));
    out.push_str(&line("DTSTART", &stamp(start)));
    out.push_str(&line("DTEND", &stamp(start + minutes)));
    out.push_str(&line("SUMMARY", &escape(summary)));
    if !description.trim().is_empty() {
        out.push_str(&line("DESCRIPTION", &escape(description)));
    }
    out.push_str("END:VEVENT\r\nEND:VCALENDAR\r\n");
    out
}

impl Db {
    /// Writes the event file for an entry into `dir` and returns its path.
    /// `date` is "YYYY-MM-DD", `time` is "HH:MM", both local. Files older than
    /// a day are removed from `dir` first.
    pub fn calendar_file(
        &self,
        entry_id: i64,
        date: &str,
        time: &str,
        minutes: i64,
        dir: &Path,
    ) -> Result<PathBuf> {
        let e = self.get_entry(entry_id)?;
        if e.private {
            return Err(DbError::PrivateEntry);
        }
        let start = minutes_of(date, time).ok_or(DbError::BadSchedule)?;
        if !(5..=24 * 60).contains(&minutes) {
            return Err(DbError::BadSchedule);
        }
        std::fs::create_dir_all(dir)?;
        clean(dir);
        let stem = stamp(start);
        let uid = format!("tinkerbell-{entry_id}-{stem}@tinkerbell");
        let text = event(
            &uid,
            self.now(),
            e.text.trim(),
            &e.description,
            start,
            minutes,
        );
        let path = dir.join(format!("tinkerbell-{entry_id}-{stem}.ics"));
        std::fs::write(&path, text)?;
        Ok(path)
    }
}

fn clean(dir: &Path) {
    let Ok(read) = std::fs::read_dir(dir) else {
        return;
    };
    for f in read.flatten() {
        let path = f.path();
        let old = f
            .metadata()
            .and_then(|m| m.modified())
            .ok()
            .and_then(|t| SystemTime::now().duration_since(t).ok())
            .is_some_and(|age| age > KEEP);
        if old && path.extension().is_some_and(|x| x == "ics") {
            let _ = std::fs::remove_file(path);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(db: &Db, text: &str, private: bool) -> i64 {
        db.create_entry_tagged(text, "t", &[], private, false, None)
            .unwrap()
    }

    #[test]
    fn stamp_and_minutes_roundtrip_over_midnight() {
        let start = minutes_of("2026-11-20", "23:45").unwrap();
        assert_eq!(stamp(start), "20261120T234500");
        assert_eq!(stamp(start + 30), "20261121T001500");
        assert!(minutes_of("2026-11-20", "24:00").is_none());
        assert!(minutes_of("2026-13-20", "09:00").is_none());
        assert!(minutes_of("2026-11-20", "9:00").is_none());
    }

    #[test]
    fn event_text_has_the_required_lines_and_escapes() {
        let start = minutes_of("2026-11-20", "09:00").unwrap();
        let text = event(
            "u1@x",
            1_800_000_000,
            "Call; Anna, Bob\\",
            "a\nb",
            start,
            30,
        );
        assert!(text.starts_with("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
        assert!(text.contains("\r\nDTSTART:20261120T090000\r\n"));
        assert!(text.contains("\r\nDTEND:20261120T093000\r\n"));
        assert!(text.contains("\r\nSUMMARY:Call\\; Anna\\, Bob\\\\\r\n"));
        assert!(text.contains("\r\nDESCRIPTION:a\\nb\r\n"));
        assert!(text.contains("\r\nDTSTAMP:20270115T080000Z\r\n"));
        assert!(text.ends_with("END:VEVENT\r\nEND:VCALENDAR\r\n"));
    }

    #[test]
    fn long_lines_fold_at_75_bytes_without_cutting_characters() {
        let long = "ä".repeat(100);
        let text = event("u", 0, &long, "", 0, 30);
        for l in text.split("\r\n") {
            assert!(l.len() <= 75, "{} bytes", l.len());
        }
        let joined = text.replace("\r\n ", "");
        assert!(joined.contains(&format!("SUMMARY:{long}")));
    }

    #[test]
    fn file_is_written_and_private_or_bad_input_is_refused() {
        let db = Db::open_in_memory().unwrap();
        let dir = tempfile::tempdir().unwrap();
        let cal = dir.path().join("calendar");
        let id = entry(&db, "Plan release", false);
        let path = db
            .calendar_file(id, "2026-11-20", "09:00", 30, &cal)
            .unwrap();
        assert!(path.starts_with(&cal) && path.extension().unwrap() == "ics");
        assert!(
            std::fs::read_to_string(&path)
                .unwrap()
                .contains("SUMMARY:Plan release")
        );
        let secret = entry(&db, "secret", true);
        assert!(matches!(
            db.calendar_file(secret, "2026-11-20", "09:00", 30, &cal),
            Err(DbError::PrivateEntry)
        ));
        assert!(db.calendar_file(id, "nope", "09:00", 30, &cal).is_err());
        assert!(
            db.calendar_file(id, "2026-11-20", "09:00", 1, &cal)
                .is_err()
        );
    }
}
