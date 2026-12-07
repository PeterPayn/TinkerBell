//! Smart tags typed in the capture line: `#inbox`, `#private`, `#due:<when>`.
//! Dates are plain local "YYYY-MM-DD" text; the UI knows the local day and
//! passes it in, so the core needs no clock or time zone.

/// Days since 1970-01-01 for a civil date (proleptic Gregorian).
pub(crate) fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

pub(crate) fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (yoe + era * 400 + i64::from(m <= 2), m, d)
}

/// Weekday of a day count: 0 = Sunday (1970-01-01 was a Thursday).
pub(crate) fn weekday_of(days: i64) -> i64 {
    (days + 4).rem_euclid(7)
}

/// "YYYY-MM-DD" to days since the epoch. Only real dates pass.
pub(crate) fn parse_date(text: &str) -> Option<i64> {
    let mut parts = text.split('-');
    let y: i64 = parts.next()?.parse().ok()?;
    let m: i64 = parts.next()?.parse().ok()?;
    let d: i64 = parts.next()?.parse().ok()?;
    if parts.next().is_some() || text.len() != 10 || !(1..=12).contains(&m) || d < 1 {
        return None;
    }
    let days = days_from_civil(y, m, d);
    (civil_from_days(days) == (y, m, d)).then_some(days)
}

pub(crate) fn format_date(days: i64) -> String {
    let (y, m, d) = civil_from_days(days);
    format!("{y:04}-{m:02}-{d:02}")
}

/// Weekday number for a word like "fri" or "friday": 0 = Sunday.
pub(crate) fn weekday(word: &str) -> Option<i64> {
    const NAMES: [(&str, &str); 7] = [
        ("sun", "sunday"),
        ("mon", "monday"),
        ("tue", "tuesday"),
        ("wed", "wednesday"),
        ("thu", "thursday"),
        ("fri", "friday"),
        ("sat", "saturday"),
    ];
    NAMES
        .iter()
        .position(|(short, long)| word == *short || word == *long)
        .map(|i| i as i64)
}

/// `days` plus `n` calendar months; a day past the month's end clamps to its last day.
fn add_months(days: i64, n: i64) -> i64 {
    let (y, m, d) = civil_from_days(days);
    let total = y * 12 + (m - 1) + n;
    let (ny, nm) = (total.div_euclid(12), total.rem_euclid(12) + 1);
    let mut last = days_from_civil(ny + i64::from(nm == 12), nm % 12 + 1, 1) - 1;
    last -= days_from_civil(ny, nm, 1) - 1;
    days_from_civil(ny, nm, d.min(last))
}

/// The next date with this weekday after `now`, never today (0 = Sunday).
fn next_weekday(now: i64, target: i64) -> i64 {
    now + (target - weekday_of(now) - 1).rem_euclid(7) + 1
}

/// A relative span: `2d`, `3w`, `1m` or the long forms (`2days`, `3weeks`,
/// `1month`), with an optional leading `in`. At most 3 digits.
fn parse_span(spec: &str, now: i64) -> Option<i64> {
    let spec = spec.strip_prefix("in").unwrap_or(spec);
    let split = spec.find(|c: char| !c.is_ascii_digit())?;
    let (digits, unit) = spec.split_at(split);
    if digits.is_empty() || digits.len() > 3 {
        return None;
    }
    let n: i64 = digits.parse().ok()?;
    match unit {
        "d" | "day" | "days" => Some(now + n),
        "w" | "wk" | "week" | "weeks" => Some(now + 7 * n),
        "m" | "month" | "months" => Some(add_months(now, n)),
        _ => None,
    }
}

/// The date a due spec means, as "YYYY-MM-DD". `today` is the local date.
/// Specs (case, spaces, `-` and `_` are ignored, so `in 2 weeks` works too):
/// - `today`, `tomorrow`
/// - a weekday (`fri`, `friday`): the next one, never today
/// - `nextfri`: that weekday in the calendar week after this one (Mon to Sun)
/// - `nextweek`: the Monday of the next calendar week
/// - `2d`, `3w`, `1m` (also `in2w`, `2weeks`): that far from today
/// - a full date `YYYY-MM-DD`
///
/// Anything else gives `None`.
pub fn parse_due(spec: &str, today: &str) -> Option<String> {
    let now = parse_date(today)?;
    let spec = spec.trim().to_lowercase();
    if let Some(days) = parse_date(&spec) {
        return Some(format_date(days));
    }
    let key: String = spec
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-' && *c != '_')
        .collect();
    let monday_next_week = now + 7 - (weekday_of(now) + 6) % 7;
    let days = match key.as_str() {
        "today" => now,
        "tomorrow" => now + 1,
        "nextweek" => monday_next_week,
        other => {
            if let Some(target) = weekday(other) {
                next_weekday(now, target)
            } else if let Some(target) = other.strip_prefix("next").and_then(weekday) {
                // Monday is day 1 of the week; Sunday (0) closes it.
                monday_next_week + (target - 1).rem_euclid(7)
            } else {
                parse_span(other, now)?
            }
        }
    };
    Some(format_date(days))
}

#[cfg(test)]
mod tests {
    use super::parse_due;

    // 2026-11-18 is a Wednesday.
    const TODAY: &str = "2026-11-18";

    fn due(spec: &str) -> Option<String> {
        parse_due(spec, TODAY)
    }

    /// AP6: the phone runs the same cases (`tools/compose.test.mjs`).
    #[test]
    fn shared_due_cases() {
        #[derive(serde::Deserialize)]
        struct Case {
            spec: String,
            today: String,
            want: Option<String>,
        }
        let cases: Vec<Case> =
            serde_json::from_str(include_str!("../../../tools/due-cases.json")).unwrap();
        assert!(cases.len() > 20);
        for c in cases {
            assert_eq!(
                parse_due(&c.spec, &c.today),
                c.want,
                "{} from {}",
                c.spec,
                c.today
            );
        }
    }

    #[test]
    fn today_and_tomorrow() {
        assert_eq!(due("today").as_deref(), Some("2026-11-18"));
        assert_eq!(due("Tomorrow").as_deref(), Some("2026-11-19"));
    }

    #[test]
    fn weekday_is_the_next_one_never_today() {
        assert_eq!(due("fri").as_deref(), Some("2026-11-20"));
        assert_eq!(due("friday").as_deref(), Some("2026-11-20"));
        assert_eq!(due("thu").as_deref(), Some("2026-11-19"));
        assert_eq!(due("wed").as_deref(), Some("2026-11-25"));
        assert_eq!(due("mon").as_deref(), Some("2026-11-23"));
        assert_eq!(due("SUN").as_deref(), Some("2026-11-22"));
    }

    #[test]
    fn weekday_crosses_month_and_year() {
        assert_eq!(
            parse_due("fri", "2026-12-30").as_deref(),
            Some("2027-01-01")
        );
        assert_eq!(
            parse_due("tomorrow", "2028-02-28").as_deref(),
            Some("2028-02-29")
        );
        assert_eq!(
            parse_due("tomorrow", "2027-02-28").as_deref(),
            Some("2027-03-01")
        );
    }

    #[test]
    fn full_dates() {
        assert_eq!(due("2026-11-25").as_deref(), Some("2026-11-25"));
        assert_eq!(due("2027-02-29"), None);
        assert_eq!(due("2026-13-01"), None);
        assert_eq!(due("2026-1-5"), None);
    }

    #[test]
    fn spans_from_today() {
        assert_eq!(due("2d").as_deref(), Some("2026-11-20"));
        assert_eq!(due("in2w").as_deref(), Some("2026-12-02"));
        assert_eq!(due("in 3 weeks").as_deref(), Some("2026-12-09"));
        assert_eq!(due("1m").as_deref(), Some("2026-12-18"));
        assert_eq!(due("0d").as_deref(), Some("2026-11-18"));
        assert_eq!(due("1month").as_deref(), Some("2026-12-18"));
    }

    #[test]
    fn months_clamp_to_the_last_day_and_cross_years() {
        assert_eq!(parse_due("1m", "2027-01-31").as_deref(), Some("2027-02-28"));
        assert_eq!(parse_due("1m", "2028-01-31").as_deref(), Some("2028-02-29"));
        assert_eq!(parse_due("2m", "2026-11-30").as_deref(), Some("2027-01-30"));
        assert_eq!(
            parse_due("13m", "2026-12-31").as_deref(),
            Some("2028-01-31")
        );
    }

    #[test]
    fn next_weekday_is_in_the_following_calendar_week() {
        // Wednesday 2026-11-18: next week runs Mon 23 to Sun 29.
        assert_eq!(due("next mon").as_deref(), Some("2026-11-23"));
        assert_eq!(due("nextfri").as_deref(), Some("2026-11-27"));
        assert_eq!(due("next-wed").as_deref(), Some("2026-11-25"));
        assert_eq!(due("next sun").as_deref(), Some("2026-11-29"));
        assert_eq!(due("nextweek").as_deref(), Some("2026-11-23"));
        // On a Monday and a Sunday the week edges hold.
        assert_eq!(
            parse_due("next mon", "2026-11-16").as_deref(),
            Some("2026-11-23")
        );
        assert_eq!(
            parse_due("next week", "2026-11-22").as_deref(),
            Some("2026-11-23")
        );
        assert_eq!(
            parse_due("next fri", "2026-11-22").as_deref(),
            Some("2026-11-27")
        );
    }

    #[test]
    fn everything_else_is_not_a_due_spec() {
        assert_eq!(due(""), None);
        assert_eq!(due("someday"), None);
        assert_eq!(due("w"), None);
        assert_eq!(due("2x"), None);
        assert_eq!(due("1000d"), None);
        assert_eq!(due("next"), None);
        assert_eq!(due("nextfoo"), None);
        assert_eq!(parse_due("fri", "not a date"), None);
    }
}
