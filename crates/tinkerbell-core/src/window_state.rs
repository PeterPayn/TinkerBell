//! Where the windows were last. Stored in `data/window-state.json`.
//!
//! Positions are in physical pixels. A saved frame is only used if enough of
//! it is still on a connected monitor, so unplugging a screen never leaves a
//! window out of reach.

use std::io;
use std::path::Path;

use serde::{Deserialize, Serialize};

pub const FILE_NAME: &str = "window-state.json";

/// Part of the title strip that must be visible for a frame to count as reachable.
const GRAB_WIDTH: i32 = 120;
const GRAB_HEIGHT: i32 = 40;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pos {
    pub x: i32,
    pub y: i32,
}

/// Spark's remembered size in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Size {
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct Frame {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

/// A monitor's area in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct WindowState {
    pub spark: Option<Pos>,
    pub spark_size: Option<Size>,
    pub main: Option<Frame>,
}

impl WindowState {
    /// A missing or unreadable file gives the empty state: windows open at their defaults.
    pub fn load(dir: &Path) -> Self {
        std::fs::read_to_string(dir.join(FILE_NAME))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    /// Write through a temp file so a crash never leaves half a file.
    pub fn save(&self, dir: &Path) -> io::Result<()> {
        let text = serde_json::to_string_pretty(self).map_err(io::Error::other)?;
        let tmp = dir.join(format!("{FILE_NAME}.tmp"));
        std::fs::write(&tmp, text)?;
        std::fs::rename(&tmp, dir.join(FILE_NAME))
    }
}

/// True if the top-left grab strip of a window at (x, y) with this width
/// overlaps some monitor by at least the grab size.
pub fn reachable(x: i32, y: i32, width: u32, monitors: &[Area]) -> bool {
    let strip_w = i64::from(width).min(i64::from(GRAB_WIDTH));
    monitors.iter().any(|m| {
        let left = i64::from(x).max(i64::from(m.x));
        let right = (i64::from(x) + strip_w).min(i64::from(m.x) + i64::from(m.width));
        let top = i64::from(y).max(i64::from(m.y));
        let bottom =
            (i64::from(y) + i64::from(GRAB_HEIGHT)).min(i64::from(m.y) + i64::from(m.height));
        right - left >= strip_w.min(i64::from(GRAB_WIDTH)) && bottom - top >= i64::from(GRAB_HEIGHT)
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Area = Area {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
    };
    const SECOND: Area = Area {
        x: 1920,
        y: 0,
        width: 1920,
        height: 1080,
    };

    #[test]
    fn missing_or_broken_file_gives_empty_state() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(WindowState::load(dir.path()), WindowState::default());
        std::fs::write(dir.path().join(FILE_NAME), "{ nope").unwrap();
        assert_eq!(WindowState::load(dir.path()), WindowState::default());
    }

    #[test]
    fn save_then_load_round_trips() {
        let dir = tempfile::tempdir().unwrap();
        let state = WindowState {
            spark: Some(Pos { x: 40, y: 900 }),
            spark_size: Some(Size {
                width: 960,
                height: 96,
            }),
            main: Some(Frame {
                x: 100,
                y: 80,
                width: 960,
                height: 640,
                maximized: true,
            }),
        };
        state.save(dir.path()).unwrap();
        assert_eq!(WindowState::load(dir.path()), state);
    }

    #[test]
    fn old_file_without_spark_size_still_loads() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(
            dir.path().join(FILE_NAME),
            r#"{"spark":{"x":40,"y":900},"main":null}"#,
        )
        .unwrap();
        let state = WindowState::load(dir.path());
        assert_eq!(state.spark, Some(Pos { x: 40, y: 900 }));
        assert_eq!(state.spark_size, None);
    }

    #[test]
    fn on_screen_is_reachable() {
        assert!(reachable(100, 100, 960, &[SCREEN]));
    }

    #[test]
    fn minimized_park_position_is_not_reachable() {
        assert!(!reachable(-32000, -32000, 960, &[SCREEN]));
    }

    #[test]
    fn window_on_an_unplugged_monitor_is_not_reachable() {
        assert!(reachable(2000, 100, 960, &[SCREEN, SECOND]));
        assert!(!reachable(2000, 100, 960, &[SCREEN]));
    }

    #[test]
    fn mostly_off_screen_is_still_reachable_while_the_strip_shows() {
        assert!(reachable(1800, 100, 960, &[SCREEN]));
        assert!(!reachable(1850, 100, 960, &[SCREEN]));
        assert!(!reachable(100, 1060, 960, &[SCREEN]));
    }
}
