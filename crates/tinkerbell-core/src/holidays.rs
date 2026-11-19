//! Public holidays in Germany, per state. Used for a quiet hint when a
//! snooze date lands on a holiday. Nothing is stored: dates are computed from
//! fixed days and Easter, so there is no yearly list to maintain.

use serde::Serialize;

/// The 16 state codes.
pub const STATES: [&str; 16] = [
    "BW", "BY", "BE", "BB", "HB", "HH", "HE", "MV", "NI", "NW", "RP", "SL", "SN", "ST", "SH", "TH",
];

/// True for a known state code (upper case).
pub fn is_state(code: &str) -> bool {
    STATES.contains(&code)
}

/// The hint the UI shows: the holiday and the nearest free working days.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HolidayHint {
    pub name: String,
    /// Last working day before the date that is not a holiday, "YYYY-MM-DD".
    pub before: String,
    /// First working day after the date that is not a holiday, "YYYY-MM-DD".
    pub after: String,
}

/// Days since 1970-01-01 for a civil date.
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let doy = (153 * ((m + 9) % 12) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Civil date (year, month, day) for days since 1970-01-01.
fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// 0 = Monday … 6 = Sunday. 1970-01-01 was a Thursday.
fn weekday(days: i64) -> i64 {
    (days + 3).rem_euclid(7)
}

/// Easter Sunday as days since 1970-01-01 (Gregorian computus).
fn easter(y: i64) -> i64 {
    let a = y % 19;
    let b = y / 100;
    let c = y % 100;
    let d = b / 4;
    let e = b % 4;
    let f = (b + 8) / 25;
    let g = (b - f + 1) / 3;
    let h = (19 * a + b - d - g + 15) % 30;
    let i = c / 4;
    let k = c % 4;
    let l = (32 + 2 * e + 2 * i - h - k) % 7;
    let m = (a + 11 * h + 22 * l) / 451;
    let month = (h + l - 7 * m + 114) / 31;
    let day = (h + l - 7 * m + 114) % 31 + 1;
    days_from_civil(y, month, day)
}

/// All holidays of `state` in `year`: (day number, name). An unknown state
/// gets the nationwide ones only.
fn holidays(state: &str, year: i64) -> Vec<(i64, &'static str)> {
    let fixed = |m, d| days_from_civil(year, m, d);
    let e = easter(year);
    let mut v = vec![
        (fixed(1, 1), "New Year's Day"),
        (e - 2, "Good Friday"),
        (e + 1, "Easter Monday"),
        (fixed(5, 1), "Labour Day"),
        (e + 39, "Ascension Day"),
        (e + 50, "Whit Monday"),
        (fixed(10, 3), "German Unity Day"),
        (fixed(12, 25), "Christmas Day"),
        (fixed(12, 26), "Boxing Day"),
    ];
    let has = |codes: &[&str]| codes.contains(&state);
    if has(&["BW", "BY", "ST"]) {
        v.push((fixed(1, 6), "Epiphany"));
    }
    if has(&["BE", "MV"]) && year >= 2023 {
        v.push((fixed(3, 8), "International Women's Day"));
    }
    if has(&["BB"]) {
        v.push((e, "Easter Sunday"));
        v.push((e + 49, "Whit Sunday"));
    }
    if has(&["BW", "BY", "HE", "NW", "RP", "SL"]) {
        v.push((e + 60, "Corpus Christi"));
    }
    if has(&["SL"]) {
        v.push((fixed(8, 15), "Assumption Day"));
    }
    if has(&["TH"]) && year >= 2019 {
        v.push((fixed(9, 20), "World Children's Day"));
    }
    let reformation =
        has(&["BB", "MV", "SN", "ST", "TH"]) || (year >= 2018 && has(&["HB", "HH", "NI", "SH"]));
    if reformation {
        v.push((fixed(10, 31), "Reformation Day"));
    }
    if has(&["BW", "BY", "NW", "RP", "SL"]) {
        v.push((fixed(11, 1), "All Saints' Day"));
    }
    if has(&["SN"]) {
        // The Wednesday before 23 November.
        let nov22 = fixed(11, 22);
        v.push((
            nov22 - (weekday(nov22) - 2).rem_euclid(7),
            "Day of Repentance and Prayer",
        ));
    }
    v
}

fn holiday_on_day(state: &str, day: i64) -> Option<&'static str> {
    let (year, _, _) = civil_from_days(day);
    holidays(state, year)
        .into_iter()
        .find(|(d, _)| *d == day)
        .map(|(_, name)| name)
}

/// "YYYY-MM-DD" to a day number; None for anything that is not a real date.
fn parse(date: &str) -> Option<i64> {
    let mut it = date.trim().split('-');
    let y: i64 = it.next()?.parse().ok()?;
    let m: i64 = it.next()?.parse().ok()?;
    let d: i64 = it.next()?.parse().ok()?;
    if it.next().is_some() || !(1..=12).contains(&m) || !(1..=31).contains(&d) {
        return None;
    }
    let days = days_from_civil(y, m, d);
    (civil_from_days(days) == (y, m, d)).then_some(days)
}

fn format(day: i64) -> String {
    let (y, m, d) = civil_from_days(day);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Name of the holiday on `date` ("YYYY-MM-DD") in `state`, if any.
pub fn holiday_on(state: &str, date: &str) -> Option<&'static str> {
    holiday_on_day(state, parse(date)?)
}

/// The hint for `date`: None when it is not a holiday (or not a date).
pub fn hint(state: &str, date: &str) -> Option<HolidayHint> {
    let day = parse(date)?;
    let name = holiday_on_day(state, day)?;
    let free = |d: i64| weekday(d) < 5 && holiday_on_day(state, d).is_none();
    let step = |dir: i64| {
        let mut d = day + dir;
        while !free(d) {
            d += dir;
        }
        format(d)
    };
    Some(HolidayHint {
        name: name.to_string(),
        before: step(-1),
        after: step(1),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn easter_dates() {
        let d = |y| civil_from_days(easter(y));
        assert_eq!(d(2024), (2024, 3, 31));
        assert_eq!(d(2025), (2025, 4, 20));
        assert_eq!(d(2026), (2026, 4, 5));
        assert_eq!(d(2027), (2027, 3, 28));
    }

    #[test]
    fn nationwide_and_easter_based() {
        assert_eq!(holiday_on("SH", "2026-04-03"), Some("Good Friday"));
        assert_eq!(holiday_on("SH", "2026-04-06"), Some("Easter Monday"));
        assert_eq!(holiday_on("SH", "2026-05-14"), Some("Ascension Day"));
        assert_eq!(holiday_on("SH", "2026-05-25"), Some("Whit Monday"));
        assert_eq!(holiday_on("SH", "2026-12-26"), Some("Boxing Day"));
        assert_eq!(holiday_on("SH", "2026-04-07"), None);
    }

    #[test]
    fn saxony_extras() {
        assert_eq!(holiday_on("SN", "2026-10-31"), Some("Reformation Day"));
        assert_eq!(
            holiday_on("SN", "2026-11-18"),
            Some("Day of Repentance and Prayer")
        );
        assert_eq!(
            holiday_on("SN", "2025-11-19"),
            Some("Day of Repentance and Prayer")
        );
        assert_eq!(holiday_on("SN", "2026-06-04"), None);
        assert_eq!(holiday_on("SN", "2026-01-06"), None);
    }

    #[test]
    fn other_states_differ() {
        assert_eq!(holiday_on("SH", "2026-11-18"), None);
        assert_eq!(holiday_on("BY", "2026-06-04"), Some("Corpus Christi"));
        assert_eq!(holiday_on("BY", "2026-01-06"), Some("Epiphany"));
        assert_eq!(holiday_on("BY", "2026-11-01"), Some("All Saints' Day"));
        assert_eq!(holiday_on("HH", "2017-10-31"), None);
        assert_eq!(holiday_on("HH", "2018-10-31"), Some("Reformation Day"));
        assert_eq!(
            holiday_on("BE", "2026-03-08"),
            Some("International Women's Day")
        );
        // Unknown state: nationwide only.
        assert_eq!(holiday_on("XX", "2026-10-31"), None);
        assert_eq!(holiday_on("XX", "2026-10-03"), Some("German Unity Day"));
    }

    #[test]
    fn hint_skips_weekends_and_holidays() {
        // Easter Monday 2026: before is Thursday (Good Friday, weekend skipped), after is Tuesday.
        let h = hint("SN", "2026-04-06").unwrap();
        assert_eq!(h.name, "Easter Monday");
        assert_eq!(h.before, "2026-04-02");
        assert_eq!(h.after, "2026-04-07");
        // Christmas week: Boxing Day 2026 is a Saturday, after is Monday the 28th.
        let h = hint("SN", "2026-12-26").unwrap();
        assert_eq!(h.before, "2026-12-24");
        assert_eq!(h.after, "2026-12-28");
    }

    #[test]
    fn no_hint_for_normal_days_or_nonsense() {
        assert!(hint("SN", "2026-11-19").is_none());
        assert!(hint("SN", "").is_none());
        assert!(hint("SN", "2026-02-30").is_none());
        assert!(hint("SN", "2026-13-01").is_none());
        assert!(hint("SN", "2026-04-06-1").is_none());
    }

    #[test]
    fn state_codes() {
        assert!(is_state("SN"));
        assert!(!is_state("sn"));
        assert!(!is_state("XX"));
    }
}
