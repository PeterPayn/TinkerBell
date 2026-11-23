//! Offline update hints (requirements §14). TinkerBell never goes online.
//! The exe knows the day it was built; the expected release cycle says when a
//! newer one is likely out ("staleness nudge"). The phone app carries the
//! newest exe version known when it was built; a sync hands it over.
//! There is no public download yet, so the texts say "ask the publisher".
//! Revisit when TinkerBell becomes publicly downloadable (CLAUDE.md, Rules).

use crate::db::{Db, Result};

const DAY: i64 = 86_400;
const KEY_DISMISSED: &str = "update_nudge_dismissed";
const KEY_PHONE_TOLD: &str = "update_phone_told";
/// Pairs remembered for "tell once per exe + app version".
const KEEP_TOLD: usize = 20;

/// This exe's version (the workspace shares one version).
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
static BUILD_DAY: std::sync::OnceLock<i64> = std::sync::OnceLock::new();

/// The shell sets the day the exe was built (days since 1970). Unset (the dev
/// server, tests): no nudge.
pub fn set_build_day(day: i64) {
    let _ = BUILD_DAY.set(day);
}

pub fn build_day() -> Option<i64> {
    BUILD_DAY.get().copied()
}

/// Days since 1970-01-01 of a calendar date.
pub const fn day_of(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = (if y >= 0 { y } else { y - 399 }) / 400;
    let yoe = y - era * 400;
    let mp = if month > 2 { month - 3 } else { month + 9 };
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Expected release cycle in days for a build made on `day` (owner's plan, 2026-11-23):
/// every two weeks until Christmas 2026, every month until March 2027, then every two months.
pub const fn cycle_days(day: i64) -> i64 {
    if day < day_of(2026, 12, 24) {
        14
    } else if day < day_of(2027, 3, 1) {
        30
    } else {
        61
    }
}

/// Whether the nudge shows: one cycle after the build day, and again one cycle
/// after each "Got it" (`dismissed`, a day number).
pub fn nudge_due(build_day: i64, today: i64, dismissed: Option<i64>) -> bool {
    let from = dismissed.map_or(build_day, |d| d.max(build_day));
    today >= from + cycle_days(from)
}

/// `a` is a newer version than `b` ("0.2.12" style; missing parts count as 0).
pub fn newer(a: &str, b: &str) -> bool {
    let parts = |v: &str| -> Vec<u64> {
        v.trim()
            .trim_start_matches('v')
            .split('.')
            .map(|p| p.parse().unwrap_or(0))
            .collect()
    };
    let (mut x, mut y) = (parts(a), parts(b));
    let n = x.len().max(y.len());
    x.resize(n, 0);
    y.resize(n, 0);
    x > y
}

impl Db {
    fn today(&self) -> i64 {
        self.now().div_euclid(DAY)
    }

    /// The staleness nudge for this exe (`version`, built on `build_day`).
    pub fn update_nudge(&self, version: &str, build_day: i64) -> Result<bool> {
        let dismissed = self.meta_get(KEY_DISMISSED)?.and_then(|v| {
            let (ver, day) = v.split_once('|')?;
            (ver == version).then(|| day.parse().ok()).flatten()
        });
        Ok(nudge_due(build_day, self.today(), dismissed))
    }

    /// "Got it": quiet until the next cycle.
    pub fn dismiss_update_nudge(&self, version: &str) -> Result<()> {
        self.meta_set(KEY_DISMISSED, &format!("{version}|{}", self.today()))
    }

    /// A phone sync said the phone knows exe `phone_exe` (its app is `app`).
    /// Returns true once per exe + app version pair when that exe is newer than this one.
    pub fn phone_exe_hint(&self, own: &str, phone_exe: &str, app: &str) -> Result<bool> {
        if !newer(phone_exe, own) {
            return Ok(false);
        }
        let pair = format!("{phone_exe}+{app}");
        let told = self.meta_get(KEY_PHONE_TOLD)?.unwrap_or_default();
        let mut list: Vec<&str> = told.split(';').filter(|s| !s.is_empty()).collect();
        if list.contains(&pair.as_str()) {
            return Ok(false);
        }
        list.push(&pair);
        let start = list.len().saturating_sub(KEEP_TOLD);
        self.meta_set(KEY_PHONE_TOLD, &list[start..].join(";"))?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn day_of_matches_known_dates() {
        assert_eq!(day_of(1970, 1, 1), 0);
        assert_eq!(day_of(2026, 11, 23), 20_780);
        assert_eq!(day_of(2000, 3, 1), 11_017);
    }

    #[test]
    fn cycle_follows_the_release_plan() {
        assert_eq!(cycle_days(day_of(2026, 11, 23)), 14);
        assert_eq!(cycle_days(day_of(2026, 12, 24)), 30);
        assert_eq!(cycle_days(day_of(2027, 2, 28)), 30);
        assert_eq!(cycle_days(day_of(2027, 3, 1)), 61);
        assert_eq!(cycle_days(day_of(2031, 7, 1)), 61);
    }

    #[test]
    fn nudge_waits_one_cycle_and_again_after_got_it() {
        let built = day_of(2026, 11, 23);
        assert!(!nudge_due(built, built + 13, None));
        assert!(nudge_due(built, built + 14, None));
        assert!(!nudge_due(built, built + 20, Some(built + 14)));
        assert!(nudge_due(built, built + 28, Some(built + 14)));
        // A dismissal after Christmas waits a month.
        let xmas = day_of(2026, 12, 28);
        assert!(!nudge_due(built, xmas + 29, Some(xmas)));
        assert!(nudge_due(built, xmas + 30, Some(xmas)));
    }

    #[test]
    fn versions_compare_by_number() {
        assert!(newer("0.2.13", "0.2.12"));
        assert!(newer("0.10.0", "0.9.9"));
        assert!(newer("1.0", "0.99.99"));
        assert!(!newer("0.2.12", "0.2.12"));
        assert!(!newer("", "0.2.12"));
    }

    #[test]
    fn db_nudge_resets_with_a_new_version() {
        let mut db = Db::open_in_memory().unwrap();
        let built = day_of(2026, 11, 23);
        let now = std::sync::Arc::new(std::sync::atomic::AtomicI64::new((built + 15) * DAY));
        let n = now.clone();
        db.set_clock(move || n.load(std::sync::atomic::Ordering::Relaxed));
        assert!(db.update_nudge("0.2.12", built).unwrap());
        db.dismiss_update_nudge("0.2.12").unwrap();
        assert!(!db.update_nudge("0.2.12", built).unwrap());
        // A newer exe on the same database starts its own count.
        assert!(!db.update_nudge("0.2.13", built + 15).unwrap());
        now.store((built + 29) * DAY, std::sync::atomic::Ordering::Relaxed);
        assert!(db.update_nudge("0.2.12", built).unwrap());
    }

    #[test]
    fn phone_hint_tells_once_per_pair() {
        let db = Db::open_in_memory().unwrap();
        assert!(!db.phone_exe_hint("0.2.12", "0.2.12", "0.2.14").unwrap());
        assert!(db.phone_exe_hint("0.2.12", "0.2.13", "0.2.14").unwrap());
        assert!(!db.phone_exe_hint("0.2.12", "0.2.13", "0.2.14").unwrap());
        assert!(db.phone_exe_hint("0.2.12", "0.2.13", "0.2.15").unwrap());
    }
}
