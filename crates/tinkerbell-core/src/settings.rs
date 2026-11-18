//! Settings file `tinkerbell.toml`, next to the exe.
//!
//! A missing file means defaults. Unknown keys are ignored, so an older exe
//! can read a file written by a newer one.

use std::path::Path;

use serde::Deserialize;

use crate::review::Rules;
use thiserror::Error;

/// Name of the settings file inside the exe's folder.
pub const FILE_NAME: &str = "tinkerbell.toml";

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Global hotkey that focuses Spark. "Super" is the Windows key.
    pub hotkey: String,
    /// Hide the windows from screen capture and screen sharing.
    pub hide_from_capture: bool,
    /// Skin: "dark" (default), "light" or "system" (follows Windows).
    pub theme: String,
    /// Open entries unchanged this many days need review.
    pub review_open_days: i64,
    /// Waiting entries unchanged this many days need review.
    pub review_waiting_days: i64,
    /// Done and dropped entries leave the default lists after this many days.
    pub closed_hide_days: i64,
    /// The morning brief is offered from this local hour on.
    pub brief_hour: u32,
    /// "Snooze" on the brief prompt asks again after this many minutes.
    pub brief_snooze_minutes: i64,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            hotkey: "Super+Y".to_string(),
            hide_from_capture: true,
            theme: "dark".to_string(),
            review_open_days: 14,
            review_waiting_days: 7,
            closed_hide_days: 30,
            brief_hour: 5,
            brief_snooze_minutes: 60,
        }
    }
}

#[derive(Debug, Error)]
pub enum SettingsError {
    #[error("cannot read {FILE_NAME}: {0}")]
    Read(#[from] std::io::Error),
    #[error("cannot parse {FILE_NAME}: {0}")]
    Parse(#[from] toml::de::Error),
}

impl Settings {
    /// The theme as the UI wants it. Anything unknown falls back to dark.
    pub fn theme_name(&self) -> &'static str {
        match self.theme.trim().to_ascii_lowercase().as_str() {
            "light" => "light",
            "system" => "system",
            _ => "dark",
        }
    }

    /// The review thresholds as `Db` wants them. Nonsense values (zero or
    /// negative) fall back to the defaults.
    pub fn rules(&self) -> Rules {
        let d = Rules::default();
        let pos = |v: i64, d: i64| if v > 0 { v } else { d };
        Rules {
            open_days: pos(self.review_open_days, d.open_days),
            waiting_days: pos(self.review_waiting_days, d.waiting_days),
            closed_hide_days: pos(self.closed_hide_days, d.closed_hide_days),
            brief_hour: self.brief_hour.min(23),
            brief_snooze_minutes: pos(self.brief_snooze_minutes, d.brief_snooze_minutes),
        }
    }

    /// Parse settings from TOML text. Missing keys take their defaults.
    pub fn parse(text: &str) -> Result<Self, SettingsError> {
        Ok(toml::from_str(text)?)
    }

    /// Load `tinkerbell.toml` from `dir`. A missing file gives the defaults.
    pub fn load(dir: &Path) -> Result<Self, SettingsError> {
        match std::fs::read_to_string(dir.join(FILE_NAME)) {
            Ok(text) => Self::parse(&text),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Self::default()),
            Err(e) => Err(e.into()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults() {
        let s = Settings::default();
        assert_eq!(s.hotkey, "Super+Y");
        assert!(s.hide_from_capture);
    }

    #[test]
    fn theme_defaults_to_dark_and_unknown_values_fall_back() {
        assert_eq!(Settings::default().theme_name(), "dark");
        for (text, want) in [
            ("theme = \"Light\"", "light"),
            ("theme = \"system\"", "system"),
            ("theme = \"blue\"", "dark"),
        ] {
            assert_eq!(Settings::parse(text).unwrap().theme_name(), want);
        }
    }

    #[test]
    fn empty_file_gives_defaults() {
        assert_eq!(Settings::parse("").unwrap(), Settings::default());
    }

    #[test]
    fn partial_file_overrides_only_what_it_names() {
        let s = Settings::parse("hide_from_capture = false").unwrap();
        assert!(!s.hide_from_capture);
        assert_eq!(s.hotkey, "Super+Y");
    }

    #[test]
    fn review_thresholds_come_from_the_file_and_nonsense_falls_back() {
        let s = Settings::parse("review_open_days = 30\nreview_waiting_days = 0").unwrap();
        let r = s.rules();
        assert_eq!(r.open_days, 30);
        assert_eq!(r.waiting_days, 7);
        assert_eq!(Settings::default().rules(), Rules::default());
    }

    #[test]
    fn unknown_keys_are_ignored() {
        let s = Settings::parse("hotkey = \"Ctrl+Shift+Q\"\nfuture_key = 3").unwrap();
        assert_eq!(s.hotkey, "Ctrl+Shift+Q");
    }

    #[test]
    fn broken_file_is_an_error() {
        assert!(Settings::parse("hotkey = [").is_err());
    }

    #[test]
    fn missing_file_gives_defaults() {
        let dir = Path::new("/definitely/not/a/real/folder");
        assert_eq!(Settings::load(dir).unwrap(), Settings::default());
    }
}
