//! Settings in the database (table `settings`, one text row per key).
//!
//! They travel with the data and load at startup. `tinkerbell.toml` and
//! `window-state.json` are only read once to seed an empty table.

use rusqlite::{OptionalExtension, params};

use crate::db::{Db, DbError, Result};
use crate::settings::Settings;
use crate::window_state::WindowState;

const FLAGS: [&str; 3] = ["hide_spark", "hide_main", "autostart"];
const NUMBERS: [&str; 5] = [
    "review_open_days",
    "review_waiting_days",
    "closed_hide_days",
    "brief_hour",
    "brief_snooze_minutes",
];
const WINDOW_STATE: &str = "window_state";

fn bad(key: &str) -> DbError {
    DbError::BadImport(format!("bad setting {key}"))
}

impl Db {
    fn setting_text(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT value FROM settings WHERE key = ?1", [key], |r| {
                r.get(0)
            })
            .optional()?)
    }

    fn write_setting(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO settings (key, value) VALUES (?1, ?2)
             ON CONFLICT (key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    /// All settings. A key that was never saved, or holds nonsense, takes its default.
    pub fn settings(&self) -> Result<Settings> {
        let mut s = Settings::default();
        let flag = |key: &str, d: bool| -> Result<bool> {
            Ok(match self.setting_text(key)?.as_deref() {
                Some("1") => true,
                Some("0") => false,
                _ => d,
            })
        };
        let number = |key: &str, d: i64| -> Result<i64> {
            Ok(self
                .setting_text(key)?
                .and_then(|v| v.parse().ok())
                .unwrap_or(d))
        };
        s.hide_spark = flag("hide_spark", s.hide_spark)?;
        s.hide_main = flag("hide_main", s.hide_main)?;
        s.autostart = flag("autostart", s.autostart)?;
        if let Some(h) = self
            .setting_text("hotkey")?
            .filter(|h| !h.trim().is_empty())
        {
            s.hotkey = h;
        }
        if let Some(t) = self.setting_text("theme")? {
            s.theme = t;
        }
        if let Some(h) = self
            .setting_text("holiday_state")?
            .filter(|h| crate::holidays::is_state(h))
        {
            s.holiday_state = h;
        }
        s.review_open_days = number("review_open_days", s.review_open_days)?;
        s.review_waiting_days = number("review_waiting_days", s.review_waiting_days)?;
        s.closed_hide_days = number("closed_hide_days", s.closed_hide_days)?;
        s.brief_hour = number("brief_hour", i64::from(s.brief_hour))?.clamp(0, 23) as u32;
        s.brief_snooze_minutes = number("brief_snooze_minutes", s.brief_snooze_minutes)?;
        Ok(s)
    }

    /// Save one setting. Unknown keys and values of the wrong kind are refused.
    pub fn set_setting(&self, key: &str, value: &str) -> Result<()> {
        self.writable()?;
        let ok = if FLAGS.contains(&key) {
            value == "0" || value == "1"
        } else if NUMBERS.contains(&key) {
            value.parse::<i64>().is_ok()
        } else if key == "theme" {
            matches!(value, "dark" | "light" | "system")
        } else if key == "holiday_state" {
            crate::holidays::is_state(value)
        } else {
            key == "hotkey" && !value.trim().is_empty()
        };
        if !ok {
            return Err(bad(key));
        }
        self.write_setting(key, value)
    }

    /// Save a yes/no setting.
    pub fn set_flag(&self, key: &str, value: bool) -> Result<()> {
        self.set_setting(key, if value { "1" } else { "0" })
    }

    /// First start after the upgrade: when no setting was ever saved, write
    /// the values read from the old `tinkerbell.toml`. True if it seeded.
    pub fn seed_settings(&self, old: &Settings) -> Result<bool> {
        self.writable()?;
        let any: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM settings WHERE key <> ?1",
            [WINDOW_STATE],
            |r| r.get(0),
        )?;
        if any > 0 {
            return Ok(false);
        }
        let both = old.hide_from_capture.unwrap_or(false);
        self.set_flag("hide_spark", old.hide_spark || both)?;
        self.set_flag("hide_main", old.hide_main || both)?;
        self.set_flag("autostart", old.autostart)?;
        self.set_setting("hotkey", &old.hotkey)?;
        self.set_setting("theme", old.theme_name())?;
        let r = old.rules();
        self.set_setting("review_open_days", &r.open_days.to_string())?;
        self.set_setting("review_waiting_days", &r.waiting_days.to_string())?;
        self.set_setting("closed_hide_days", &r.closed_hide_days.to_string())?;
        self.set_setting("brief_hour", &r.brief_hour.to_string())?;
        self.set_setting("brief_snooze_minutes", &r.brief_snooze_minutes.to_string())?;
        Ok(true)
    }

    /// Where the windows were last. Empty when nothing was saved.
    pub fn window_state(&self) -> Result<WindowState> {
        Ok(self
            .setting_text(WINDOW_STATE)?
            .map(|t| WindowState::from_json(&t))
            .unwrap_or_default())
    }

    pub fn save_window_state(&self, state: &WindowState) -> Result<()> {
        self.writable()?;
        self.write_setting(WINDOW_STATE, &state.to_json())
    }

    /// Seed the window state from the old `window-state.json`, once.
    /// True if it seeded.
    pub fn seed_window_state(&self, old: &WindowState) -> Result<bool> {
        self.writable()?;
        if self.setting_text(WINDOW_STATE)?.is_some() {
            return Ok(false);
        }
        self.save_window_state(old)?;
        Ok(true)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::window_state::Pos;

    #[test]
    fn fresh_database_has_the_defaults() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.settings().unwrap(), Settings::default());
    }

    #[test]
    fn each_window_is_remembered_on_its_own() {
        let db = Db::open_in_memory().unwrap();
        db.set_flag("hide_spark", true).unwrap();
        let s = db.settings().unwrap();
        assert!(s.hide_spark && !s.hide_main);
        db.set_flag("hide_spark", false).unwrap();
        db.set_flag("hide_main", true).unwrap();
        let s = db.settings().unwrap();
        assert!(!s.hide_spark && s.hide_main);
    }

    #[test]
    fn bad_keys_and_values_are_refused() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.set_setting("nope", "1").is_err());
        assert!(db.set_setting("hide_main", "yes").is_err());
        assert!(db.set_setting("brief_hour", "x").is_err());
        assert!(db.set_setting("theme", "pink").is_err());
        assert!(db.set_setting("hotkey", " ").is_err());
    }

    #[test]
    fn holiday_state_defaults_to_saxony_and_refuses_nonsense() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.settings().unwrap().holiday_state, "SN");
        db.set_setting("holiday_state", "BY").unwrap();
        assert_eq!(db.settings().unwrap().holiday_state, "BY");
        assert!(db.set_setting("holiday_state", "by").is_err());
        assert!(db.set_setting("holiday_state", "XX").is_err());
        assert_eq!(db.settings().unwrap().holiday_state, "BY");
    }

    #[test]
    fn tuning_values_load_from_the_table() {
        let db = Db::open_in_memory().unwrap();
        db.set_setting("hotkey", "Ctrl+Q").unwrap();
        db.set_setting("theme", "light").unwrap();
        db.set_setting("review_open_days", "30").unwrap();
        db.set_setting("brief_hour", "99").unwrap();
        let s = db.settings().unwrap();
        assert_eq!(s.hotkey, "Ctrl+Q");
        assert_eq!(s.theme_name(), "light");
        assert_eq!(s.review_open_days, 30);
        assert_eq!(s.brief_hour, 23);
    }

    #[test]
    fn seeding_takes_the_old_file_once() {
        let db = Db::open_in_memory().unwrap();
        let old = Settings::parse(
            "hide_from_capture = true\nautostart = true\nhotkey = \"Ctrl+Q\"\nreview_open_days = 30",
        )
        .unwrap();
        assert!(db.seed_settings(&old).unwrap());
        let s = db.settings().unwrap();
        assert!(s.hide_spark && s.hide_main && s.autostart);
        assert_eq!((s.hotkey.as_str(), s.review_open_days), ("Ctrl+Q", 30));
        db.set_flag("hide_main", false).unwrap();
        assert!(!db.seed_settings(&old).unwrap());
        assert!(!db.settings().unwrap().hide_main);
    }

    #[test]
    fn window_state_round_trips_and_seeds_once() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.window_state().unwrap(), WindowState::default());
        let old = WindowState {
            spark: Some(Pos { x: 5, y: 6 }),
            ..Default::default()
        };
        assert!(db.seed_window_state(&old).unwrap());
        assert!(!db.seed_window_state(&WindowState::default()).unwrap());
        assert_eq!(db.window_state().unwrap(), old);
    }

    #[test]
    fn settings_survive_reopening_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("tinkerbell.db");
        Db::open(&path)
            .unwrap()
            .set_flag("hide_spark", true)
            .unwrap();
        assert!(Db::open(&path).unwrap().settings().unwrap().hide_spark);
    }
}
