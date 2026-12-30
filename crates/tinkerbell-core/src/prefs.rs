//! Settings in the database (table `settings`, one text row per key).
//!
//! They travel with the data and load at startup. `tinkerbell.toml` and
//! `window-state.json` are only read once to seed an empty table.

use rusqlite::{OptionalExtension, params};

use crate::db::{Db, DbError, Result};
use crate::settings::Settings;
use crate::window_state::WindowState;

const FLAGS: [&str; 8] = [
    "hide_spark",
    "hide_main",
    "spark_pinned",
    "autostart",
    "welcome_done",
    "phone_private",
    "swap_row_buttons",
    "x_quits_all",
];
const NUMBERS: [&str; 5] = [
    "review_open_days",
    "review_waiting_days",
    "closed_hide_days",
    "brief_hour",
    "brief_snooze_minutes",
];
const WINDOW_STATE: &str = "window_state";
const DETAIL_WIDTH: &str = "detail_width";
/// The widths the divider between the list and the entry panel may be saved at, in CSS pixels.
/// The window can still narrow the panel further while it is small; the saved width comes back when it grows.
pub const DETAIL_WIDTH_RANGE: (i64, i64) = (320, 720);

/// Allowed range per number setting, so a typo cannot switch a rule off.
pub fn number_range(key: &str) -> (i64, i64) {
    match key {
        "brief_hour" => (0, 23),
        "brief_snooze_minutes" => (1, 1440),
        "closed_hide_days" => (1, 3650),
        _ => (1, 365),
    }
}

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
        s.spark_pinned = flag("spark_pinned", s.spark_pinned)?;
        s.autostart = flag("autostart", s.autostart)?;
        s.phone_private = flag("phone_private", s.phone_private)?;
        s.swap_row_buttons = flag("swap_row_buttons", s.swap_row_buttons)?;
        s.x_quits_all = flag("x_quits_all", s.x_quits_all)?;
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
            let (lo, hi) = number_range(key);
            value.parse::<i64>().is_ok_and(|v| (lo..=hi).contains(&v))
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

    /// What the Settings view shows: the current values and the defaults.
    pub fn settings_view(&self) -> Result<serde_json::Value> {
        let row = |s: &Settings| {
            serde_json::json!({
                "theme": s.theme_name(),
                "hotkey": s.hotkey,
                "autostart": s.autostart,
                "hide_spark": s.hide_spark,
                "hide_main": s.hide_main,
                "review_open_days": s.review_open_days,
                "review_waiting_days": s.review_waiting_days,
                "closed_hide_days": s.closed_hide_days,
                "brief_hour": s.brief_hour,
                "brief_snooze_minutes": s.brief_snooze_minutes,
                "holiday_state": s.holiday_state,
                "phone_private": s.phone_private,
                "swap_row_buttons": s.swap_row_buttons,
                "x_quits_all": s.x_quits_all,
            })
        };
        Ok(serde_json::json!({
            "values": row(&self.settings()?),
            "defaults": row(&Settings::default()),
            "states": crate::holidays::STATES,
        }))
    }

    /// Save one setting and bring the live review rules up to date.
    pub fn apply_setting(&self, key: &str, value: &str) -> Result<()> {
        self.set_setting(key, value)?;
        self.set_rules(self.settings()?.rules());
        Ok(())
    }

    /// True when the welcome popup is due: it was never confirmed and the
    /// database holds no entry at all (a fresh start). Anyone with entries
    /// already knows the app, so an upgrade never shows it.
    pub fn welcome_pending(&self) -> Result<bool> {
        if self.setting_text("welcome_done")?.as_deref() == Some("1") {
            return Ok(false);
        }
        let entries: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM entry", [], |r| r.get(0))?;
        Ok(entries == 0)
    }

    /// The welcome popup was confirmed: never show it again.
    pub fn finish_welcome(&self) -> Result<()> {
        self.set_flag("welcome_done", true)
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
        self.write_setting("review_open_days", &r.open_days.to_string())?;
        self.write_setting("review_waiting_days", &r.waiting_days.to_string())?;
        self.write_setting("closed_hide_days", &r.closed_hide_days.to_string())?;
        self.write_setting("brief_hour", &r.brief_hour.to_string())?;
        self.write_setting("brief_snooze_minutes", &r.brief_snooze_minutes.to_string())?;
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

    /// The entry panel's width as the user last dragged it. None: never dragged (the skin's default).
    pub fn detail_width(&self) -> Result<Option<i64>> {
        let (lo, hi) = DETAIL_WIDTH_RANGE;
        Ok(self
            .setting_text(DETAIL_WIDTH)?
            .and_then(|t| t.parse::<i64>().ok())
            .filter(|w| (lo..=hi).contains(w)))
    }

    /// Save the dragged width, kept inside the allowed range. None goes back to the default.
    pub fn set_detail_width(&self, width: Option<i64>) -> Result<()> {
        self.writable()?;
        match width {
            Some(w) => {
                let (lo, hi) = DETAIL_WIDTH_RANGE;
                self.write_setting(DETAIL_WIDTH, &w.clamp(lo, hi).to_string())
            }
            None => {
                self.conn
                    .execute("DELETE FROM settings WHERE key = ?1", [DETAIL_WIDTH])?;
                Ok(())
            }
        }
    }

    /// Small remembered screen state (sidebar sections open or closed, the last phone transfer,
    /// the test-task position): every key starts with `ui.`. The UI loads them all at once.
    pub fn ui_state(&self) -> Result<std::collections::BTreeMap<String, String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT key, value FROM settings WHERE key LIKE 'ui.%'")?;
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        Ok(rows.collect::<std::result::Result<_, _>>()?)
    }

    /// Save one `ui.` value; an empty value forgets the key.
    pub fn set_ui_state(&self, key: &str, value: &str) -> Result<()> {
        let ok_key = key.len() <= 64
            && key.starts_with("ui.")
            && key
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
        if !ok_key || value.len() > 2000 {
            return Err(DbError::BadImport(format!("bad setting {key}")));
        }
        self.writable()?;
        if value.is_empty() {
            self.conn
                .execute("DELETE FROM settings WHERE key = ?1", [key])?;
            return Ok(());
        }
        self.write_setting(key, value)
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
    fn x_quits_all_is_on_until_switched_off() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.settings().unwrap().x_quits_all);
        db.set_setting("x_quits_all", "0").unwrap();
        assert!(!db.settings().unwrap().x_quits_all);
    }

    #[test]
    fn numbers_outside_their_range_are_refused() {
        let db = Db::open_in_memory().unwrap();
        for (key, bad) in [
            ("review_open_days", "0"),
            ("review_open_days", "366"),
            ("brief_hour", "24"),
            ("brief_hour", "-1"),
            ("brief_snooze_minutes", "0"),
            ("closed_hide_days", "abc"),
        ] {
            assert!(db.set_setting(key, bad).is_err(), "{key}={bad}");
        }
        db.set_setting("brief_hour", "23").unwrap();
        db.set_setting("review_open_days", "365").unwrap();
        assert_eq!(db.settings().unwrap().brief_hour, 23);
    }

    #[test]
    fn welcome_shows_on_a_fresh_database_until_confirmed() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.welcome_pending().unwrap());
        db.finish_welcome().unwrap();
        assert!(!db.welcome_pending().unwrap());
    }

    #[test]
    fn welcome_never_shows_when_entries_exist() {
        let db = Db::open_in_memory().unwrap();
        db.create_entry("first thing", "test").unwrap();
        assert!(!db.welcome_pending().unwrap());
    }

    #[test]
    fn apply_setting_updates_the_live_rules() {
        let db = Db::open_in_memory().unwrap();
        db.apply_setting("review_open_days", "30").unwrap();
        db.apply_setting("brief_snooze_minutes", "15").unwrap();
        assert_eq!(db.rules().open_days, 30);
        assert_eq!(db.rules().brief_snooze_minutes, 15);
    }

    #[test]
    fn settings_view_has_values_defaults_and_states() {
        let db = Db::open_in_memory().unwrap();
        db.write_setting("theme", "light").unwrap();
        db.set_setting("holiday_state", "NI").unwrap();
        let v = db.settings_view().unwrap();
        assert_eq!(v["values"]["theme"], "light");
        assert_eq!(v["defaults"]["theme"], "dark");
        assert_eq!(v["values"]["holiday_state"], "NI");
        assert_eq!(v["states"].as_array().unwrap().len(), 16);
        assert!(db.set_setting("holiday_state", "XX").is_err());
        assert!(db.set_setting("theme", "pink").is_err());
    }

    #[test]
    fn supported_theme_choices_round_trip() {
        let db = Db::open_in_memory().unwrap();
        for theme in ["dark", "light", "system"] {
            db.set_setting("theme", theme).unwrap();
            assert_eq!(db.settings().unwrap().theme_name(), theme);
            assert_eq!(db.settings_view().unwrap()["values"]["theme"], theme);
        }
        assert!(db.set_setting("theme", "pink").is_err());
        assert_eq!(db.settings().unwrap().theme_name(), "system");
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
        db.write_setting("theme", "light").unwrap();
        db.set_setting("review_open_days", "30").unwrap();
        db.write_setting("brief_hour", "99").unwrap();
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
    fn ui_state_keeps_only_ui_keys_and_forgets_empty_values() {
        let db = Db::open_in_memory().unwrap();
        assert!(db.ui_state().unwrap().is_empty());
        db.set_ui_state("ui.section.tags", "closed").unwrap();
        db.set_ui_state("ui.phone.test_at", "3").unwrap();
        assert!(db.set_ui_state("hide_spark", "1").is_err());
        assert!(db.set_ui_state("ui.bad key", "x").is_err());
        let all = db.ui_state().unwrap();
        assert_eq!(all.len(), 2);
        assert_eq!(all["ui.section.tags"], "closed");
        db.set_ui_state("ui.section.tags", "").unwrap();
        assert_eq!(db.ui_state().unwrap().len(), 1);
    }

    #[test]
    fn detail_width_is_kept_in_range_and_resets() {
        let db = Db::open_in_memory().unwrap();
        assert_eq!(db.detail_width().unwrap(), None);
        db.set_detail_width(Some(450)).unwrap();
        assert_eq!(db.detail_width().unwrap(), Some(450));
        db.set_detail_width(Some(5000)).unwrap();
        assert_eq!(db.detail_width().unwrap(), Some(DETAIL_WIDTH_RANGE.1));
        db.set_detail_width(Some(10)).unwrap();
        assert_eq!(db.detail_width().unwrap(), Some(DETAIL_WIDTH_RANGE.0));
        db.set_detail_width(None).unwrap();
        assert_eq!(db.detail_width().unwrap(), None);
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
