//! Settings file `tinkerbell.toml`, next to the exe.
//!
//! A missing file means defaults. Unknown keys are ignored, so an older exe
//! can read a file written by a newer one.

use std::path::Path;

use serde::Deserialize;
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
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            hotkey: "Super+Y".to_string(),
            hide_from_capture: true,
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
