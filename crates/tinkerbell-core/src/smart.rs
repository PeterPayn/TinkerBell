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

/// The date a due spec means, as "YYYY-MM-DD". `today` is the local date.
/// Specs: `today`, `tomorrow`, a weekday (`fri`, `friday`: the next one, never
/// today) or a full date. Anything else gives `None`.
pub fn parse_due(spec: &str, today: &str) -> Option<String> {
    let now = parse_date(today)?;
    let spec = spec.trim().to_lowercase();
    let days = match spec.as_str() {
        "today" => now,
        "tomorrow" => now + 1,
        other => match weekday(other) {
            Some(target) => {
                let current = (now + 4).rem_euclid(7); // 1970-01-01 was a Thursday
                now + (target - current - 1).rem_euclid(7) + 1
            }
            None => parse_date(other)?,
        },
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
    fn everything_else_is_not_a_due_spec() {
        assert_eq!(due(""), None);
        assert_eq!(due("someday"), None);
        assert_eq!(parse_due("fri", "not a date"), None);
    }
}
