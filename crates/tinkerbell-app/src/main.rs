#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! TinkerBell app shell. Spark (the capture bar) and the generic `api` command.

mod focus;
mod portable;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tinkerbell_core::Db;
use tinkerbell_core::crypt::{self, Credential, Key, Mode, Protection};
use tinkerbell_core::dbfile::{self, FileKind};
use tinkerbell_core::settings::Settings;
use tinkerbell_core::window_state::{self, Area, Frame, Pos, Size, WindowState, reachable};

/// Window label of Spark, the capture bar.
const SPARK: &str = "bar";
/// Window label of the main window.
const MAIN: &str = "main";
/// Window label of the first-start welcome popup.
const WELCOME: &str = "welcome";
/// Window label of Spark's list popup: the full tag or person list, drawn outside Spark's window.
const LIST: &str = "list";
/// Width of that popup and the largest height it takes, in logical pixels.
const LIST_WIDTH: f64 = 188.0;
const LIST_MAX_HEIGHT: f64 = 320.0;
/// Gap between Spark and the list popup.
const LIST_GAP: f64 = 4.0;
/// The x of the "+N" button that opened the list, in Spark's logical pixels.
static LIST_LEFT: Mutex<f64> = Mutex::new(0.0);
/// Height (logical px) and full-width flag of the last list placement, so the list can follow Spark.
static LIST_LAST: Mutex<(f64, bool)> = Mutex::new((120.0, false));
const WELCOME_WIDTH: f64 = 460.0;
const WELCOME_HEIGHT: f64 = 640.0;
/// Spark's size in logical pixels.
const SPARK_WIDTH: f64 = 960.0;
const SPARK_HEIGHT: f64 = 64.0;
const SPARK_MIN_WIDTH: f64 = 760.0;
const SPARK_MIN_HEIGHT: f64 = 56.0;
const SPARK_MAX_HEIGHT: f64 = 380.0;

/// A window the user closed is "closed" until it is called back. The app exits
/// when both are closed. TinkerBell starts closed (a plain start opens only Spark).
/// The sizes (physical pixels, `width << 32 | height`) the layout recently gave Spark itself, oldest
/// first. A resize to one of them is the layout, not the user: only the user's size is remembered.
/// Several are kept because two quick automatic resizes can report after each other.
/// No timing guess, so a drag right after an automatic resize is never lost.
static SPARK_AUTO_SIZES: Mutex<Vec<u64>> = Mutex::new(Vec::new());
const SPARK_AUTO_SIZES_MAX: usize = 8;

fn mark_auto_size(width: u32, height: u32) {
    if let Ok(mut sizes) = SPARK_AUTO_SIZES.lock() {
        if sizes.len() >= SPARK_AUTO_SIZES_MAX {
            sizes.remove(0);
        }
        sizes.push(pack_size(width, height));
    }
}

fn pack_size(width: u32, height: u32) -> u64 {
    (u64::from(width) << 32) | u64::from(height)
}
/// No saved Spark size: Spark measures the width for about 4 tags and 3 people once.
static SPARK_FIRST_START: AtomicBool = AtomicBool::new(false);
/// When the list popup was last shown or moved. Showing it can pull focus off Spark; that blur
/// is not a reason to close the list.
static LIST_SHOWN_MS: AtomicU64 = AtomicU64::new(0);
/// How long after showing the list a Spark blur is ignored.
const LIST_BLUR_GRACE_MS: u64 = 600;

/// True when Spark was just resized to a size the layout asked for; the older marks before it are
/// done and go. Any other size is the user's: it clears the marks, so a later drag back to one of
/// those sizes still counts as the user's.
fn is_auto_size(width: u32, height: u32) -> bool {
    let Ok(mut sizes) = SPARK_AUTO_SIZES.lock() else {
        return false;
    };
    let size = pack_size(width, height);
    if let Some(at) = sizes.iter().position(|&s| s == size) {
        sizes.drain(..at);
        return true;
    }
    sizes.clear();
    false
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| u64::try_from(d.as_millis()).unwrap_or(0))
}

/// Spark stays on top of other windows (the pin button; saved as the setting `spark_pinned`).
static SPARK_PINNED: AtomicBool = AtomicBool::new(true);
static SPARK_CLOSED: AtomicBool = AtomicBool::new(false);
static MAIN_CLOSED: AtomicBool = AtomicBool::new(true);
/// Spark was hidden or minimized when the hotkey or tray summoned it. Esc on an
/// empty line then puts it away again instead of only returning focus.
static SPARK_WAS_HIDDEN: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone)]
struct Status {
    hotkey: String,
    hotkey_ok: bool,
    hide_spark: bool,
    hide_main: bool,
    spark_pinned: bool,
    /// False on Windows older than 10 2004: the eye buttons are greyed out.
    capture_supported: bool,
    theme: String,
    autostart: bool,
    note: Option<String>,
}

mod attachments;
mod wifi;

struct AppState {
    status: Mutex<Status>,
    db: Mutex<Db>,
    /// A queued command must not run on a different database after a switch.
    generation: std::sync::atomic::AtomicU64,
    /// The file `db` was opened from (N6: the user can move or switch it).
    db_path: Mutex<PathBuf>,
    /// V2: key of an encrypted database, while it is open.
    key: Mutex<Option<Key>>,
    /// The exe's folder: exports and the drop folder live next to it.
    dir: PathBuf,
}

/// Folder the user drops `.txt` and `.csv` files into.
const DROP_FOLDER: &str = "inbox-drop";
/// How often the drop folder is checked.
const DROP_EVERY: std::time::Duration = std::time::Duration::from_secs(60);

#[tauri::command]
fn status(state: State<AppState>) -> Status {
    state.status.lock().expect("status lock").clone()
}

/// The one command the UI uses for everything in the core. Same function the
/// dev server calls, so the UI behaves the same in both.
#[tauri::command]
async fn api(app: AppHandle, name: String, args: Value) -> Result<Value, String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("The database changed. Try again.".into());
        }
        let before = db.change_count();
        let out = tinkerbell_core::api::dispatch(&db, &name, args)
            .map_err(|e| e.to_json().to_string())?;
        let changed = db.change_count() != before;
        drop(db);
        // Push, not pull: every window learns about a write right away, not only on focus (AP3).
        if changed {
            let _ = app.emit(ENTRIES_CHANGED, ());
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Sent after any call that wrote to the database, and after the minute job made copies or imported files.
const ENTRIES_CHANGED: &str = "tinkerbell-entries-changed";
/// Sent once a minute by the background thread: Spark rechecks its due counter and the brief.
const MINUTE: &str = "tinkerbell-minute";

/// Write all entries as CSV into the `export` folder next to the exe.
/// Returns the file path, for the UI to show.
#[tauri::command]
async fn export_csv(app: AppHandle) -> Result<String, String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let db = state
            .db
            .lock()
            .map_err(|_| "database lock poisoned".to_string())?;
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("The database changed. Try again.".into());
        }
        sync_local_offset(&db);
        db.export_csv_file(&state.dir.join("export"))
            .map(|p| p.display().to_string())
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// "Add to calendar": writes the event file into `calendar` next to the exe
/// and opens it with the default app (Outlook shows a new appointment).
#[tauri::command]
async fn add_to_calendar(
    app: AppHandle,
    id: i64,
    date: String,
    time: String,
    minutes: i64,
) -> Result<(), String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let path = {
            let db = state
                .db
                .lock()
                .map_err(|_| "database lock poisoned".to_string())?;
            if state.generation.load(Ordering::SeqCst) != generation {
                return Err("The database changed. Try again.".into());
            }
            db.calendar_file(id, &date, &time, minutes, &state.dir.join("calendar"))
                .map_err(|e| e.to_string())?
        };
        let opener = if cfg!(windows) {
            "explorer"
        } else if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        };
        std::process::Command::new(opener)
            .arg(&path)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Opens a web link in the default browser. Only plain https links are accepted.
#[tauri::command]
fn open_url(url: String) -> Result<(), String> {
    let plain = url.starts_with("https://")
        && url.len() < 200
        && url
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-._~:/?=&%#".contains(c));
    if !plain {
        return Err("Only plain https links can be opened.".to_string());
    }
    let opener = if cfg!(windows) {
        "explorer"
    } else if cfg!(target_os = "macos") {
        "open"
    } else {
        "xdg-open"
    };
    std::process::Command::new(opener)
        .arg(&url)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Where the database is, for the Database dialog.
#[derive(Serialize, Clone)]
struct DbInfo {
    path: String,
    /// True for `data\tinkerbell.db` next to the exe.
    default: bool,
    read_only: bool,
    /// Set when a failed reopen left a read-only stand-in: the text to show instead of the "newer file" note.
    stand_in: Option<String>,
    /// Name of the sync service when the file sits in a synced folder (warning only).
    synced: Option<&'static str>,
}

/// Answer of the open, create and move commands. `changed` is false when the
/// user cancelled the file dialog.
#[derive(Serialize)]
struct DbChange {
    changed: bool,
    info: DbInfo,
}

fn db_info(state: &AppState) -> Result<DbInfo, String> {
    let path = state
        .db_path
        .lock()
        .map_err(|_| "path lock poisoned")?
        .clone();
    let (read_only, stand_in) = {
        let db = state.db.lock().map_err(|_| "database lock poisoned")?;
        (db.is_read_only(), db.stand_in_note().map(str::to_string))
    };
    Ok(DbInfo {
        default: path == dbfile::resolve(&state.dir, ""),
        synced: dbfile::synced_folder(&path),
        path: path.display().to_string(),
        read_only,
        stand_in,
    })
}

#[tauri::command]
fn database_info(state: State<AppState>) -> Result<DbInfo, String> {
    db_info(&state)
}

/// Show the database file in the file explorer.
#[tauri::command]
fn database_show_folder(state: State<AppState>) -> Result<(), String> {
    let path = state
        .db_path
        .lock()
        .map_err(|_| "path lock poisoned")?
        .clone();
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer")
            .raw_arg(format!("/select,\"{}\"", path.display()))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    {
        let folder = path.parent().unwrap_or(&path);
        std::process::Command::new(if cfg!(target_os = "macos") {
            "open"
        } else {
            "xdg-open"
        })
        .arg(folder)
        .spawn()
        .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// The folder a file dialog should start in: the database's own folder.
fn db_folder(app: &AppHandle) -> PathBuf {
    let state = app.state::<AppState>();
    let path = state.db_path.lock().map(|p| p.clone()).unwrap_or_default();
    path.parent()
        .map(Path::to_path_buf)
        .unwrap_or(state.dir.clone())
}

fn same_file(a: &Path, b: &Path) -> bool {
    match (std::fs::canonicalize(a), std::fs::canonicalize(b)) {
        (Ok(a), Ok(b)) => a == b,
        _ => a == b,
    }
}

/// Switch the app to `dest`. `make` builds the new `Db` (open, create or move)
/// while the old one is still in place; on any error nothing changes. The
/// choice is written to `tinkerbell.toml`, both windows are told to reload.
fn switch_database(
    app: &AppHandle,
    dest: PathBuf,
    make: impl FnOnce(&Db) -> tinkerbell_core::db::Result<Db>,
) -> Result<DbChange, String> {
    let state = app.state::<AppState>();
    let settings = {
        let mut current = state.db.lock().map_err(|_| "database lock poisoned")?;
        let mut path = state.db_path.lock().map_err(|_| "path lock poisoned")?;
        if same_file(&dest, &path) {
            return Err("That is the database already in use.".into());
        }
        let new = make(&current).map_err(|e| e.to_string())?;
        // The new file brings its own settings.
        let settings = new.settings().unwrap_or_default();
        new.set_rules(settings.rules());
        dbfile::save_choice(&state.dir, &dest).map_err(|e| e.to_string())?;
        if let Ok(mut status) = state.status.lock() {
            let can_hide = capture_supported();
            status.hide_spark = settings.hide_spark && can_hide;
            status.hide_main = settings.hide_main && can_hide;
            status.spark_pinned = settings.spark_pinned;
            status.theme = settings.theme_name().to_string();
            status.autostart = sync_autostart(&new, &settings);
        }
        // The old connection closes here, so the old file is free again.
        *current = new;
        state.generation.fetch_add(1, Ordering::SeqCst);
        *path = dest.clone();
        settings
    };
    let _ = wifi::ensure(app);
    // Outside the locks: a window call waits for the main thread, which may be
    // waiting for the database lock.
    for (label, hidden) in [
        (SPARK, settings.hide_spark),
        (LIST, settings.hide_spark),
        (MAIN, settings.hide_main),
    ] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.set_content_protected(hidden && capture_supported());
        }
    }
    SPARK_PINNED.store(settings.spark_pinned, Ordering::SeqCst);
    for label in [SPARK, LIST] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.set_always_on_top(settings.spark_pinned);
        }
    }
    log(&state.dir, &format!("database: now {}", dest.display()));
    backup_today(&state);
    let _ = app.emit("tinkerbell-database-changed", ());
    Ok(DbChange {
        changed: true,
        info: db_info(&state)?,
    })
}

fn unchanged(app: &AppHandle) -> Result<DbChange, String> {
    Ok(DbChange {
        changed: false,
        info: db_info(&app.state::<AppState>())?,
    })
}

/// Use another existing database. Older files are backed up and upgraded.
#[tauri::command]
async fn database_open(app: AppHandle, window: WebviewWindow) -> Result<DbChange, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Open a TinkerBell database")
        .set_directory(db_folder(&app))
        .add_filter("TinkerBell database", &["db"])
        .add_filter("All files", &["*"])
        .pick_file()
        .await;
    let Some(file) = picked else {
        return unchanged(&app);
    };
    let path = file.path().to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        switch_database(&app, path.clone(), |_| dbfile::open_existing(&path))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Start a new, empty database.
#[tauri::command]
async fn database_create(app: AppHandle, window: WebviewWindow) -> Result<DbChange, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Create a new TinkerBell database")
        .set_directory(db_folder(&app))
        .set_file_name("tinkerbell.db")
        .add_filter("TinkerBell database", &["db"])
        .save_file()
        .await;
    let Some(file) = picked else {
        return unchanged(&app);
    };
    let path = file.path().to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        switch_database(&app, path.clone(), |_| dbfile::create_new(&path))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Copy the database to a new place, check the copy, switch to it. The old
/// file stays where it was.
#[tauri::command]
async fn database_move(app: AppHandle, window: WebviewWindow) -> Result<DbChange, String> {
    let picked = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Move the database to")
        .set_directory(db_folder(&app))
        .set_file_name("tinkerbell.db")
        .add_filter("TinkerBell database", &["db"])
        .save_file()
        .await;
    let Some(file) = picked else {
        return unchanged(&app);
    };
    let path = file.path().to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        switch_database(&app, path.clone(), |current| {
            dbfile::move_to(current, &path)
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The configured database is missing or unusable (a USB stick that is not
/// plugged in, a file that was moved). Never fall back to a new empty file in
/// silence: the user picks. `None` means quit. The `bool` is true when the
/// user chose to create a new file.
fn ask_for_database(path: &Path, problem: &str) -> Option<(PathBuf, bool)> {
    use rfd::{FileDialog, MessageButtons, MessageDialog, MessageDialogResult, MessageLevel};
    let answer = MessageDialog::new()
        .set_title("TinkerBell")
        .set_level(MessageLevel::Warning)
        .set_buttons(MessageButtons::YesNoCancel)
        .set_description(format!(
            "TinkerBell cannot use its database:\n{}\n\n{problem}\nIs the drive plugged in?\n\n\
             Yes: choose a database file\nNo: create a new, empty database\nCancel: quit",
            path.display()
        ))
        .show();
    let folder = path.parent().filter(|p| p.exists());
    match answer {
        MessageDialogResult::Yes => {
            let mut dialog = FileDialog::new()
                .set_title("Choose your TinkerBell database")
                .add_filter("TinkerBell database", &["db"])
                .add_filter("All files", &["*"]);
            if let Some(folder) = folder {
                dialog = dialog.set_directory(folder);
            }
            Some((
                dialog.pick_file().unwrap_or_else(|| path.to_path_buf()),
                false,
            ))
        }
        MessageDialogResult::No => {
            let mut dialog = FileDialog::new()
                .set_title("Create a new TinkerBell database")
                .set_file_name("tinkerbell.db")
                .add_filter("TinkerBell database", &["db"]);
            if let Some(folder) = folder {
                dialog = dialog.set_directory(folder);
            }
            match dialog.save_file() {
                Some(file) => Some((file, true)),
                None => Some((path.to_path_buf(), false)),
            }
        }
        _ => None,
    }
}

/// What `setup` knows before the database is open; `finish_setup` continues with it.
struct Start {
    dir: PathBuf,
    notes: Vec<String>,
    old_settings: Settings,
    webview_dir: PathBuf,
    data_dir: PathBuf,
}

/// V2: the start, parked while the unlock window waits for the password.
struct Pending(Mutex<Option<(Start, Opened)>>);

const UNLOCK: &str = "unlock";
const UNLOCK_WIDTH: f64 = 420.0;
const UNLOCK_HEIGHT: f64 = 330.0;

/// The database as found at start (V2: it may be locked).
struct Opened {
    db: Db,
    path: PathBuf,
    key: Option<Key>,
    locked: bool,
}

/// Open the database at start: the file named in the settings, or the default.
/// A first start creates the default file. Any other problem asks the user.
fn open_at_start(dir: &Path, settings: &Settings) -> anyhow::Result<Opened> {
    let default = dbfile::resolve(dir, "");
    let mut path = dbfile::resolve(dir, &settings.database);
    let mut may_create = path == default;
    loop {
        if crypt::is_encrypted(&path) {
            // V2: Windows login unlocks by itself; otherwise the lock screen asks (empty stand-in until then).
            let key = match crypt::status(&path) {
                Ok(Protection::Windows) => crypt::unlock(&path, Credential::Windows).ok(),
                _ => None,
            };
            return Ok(match key {
                Some(k) => Opened {
                    db: Db::open_keyed(&path, Some(&k))?,
                    path,
                    key: Some(k),
                    locked: false,
                },
                None => Opened {
                    db: Db::open_in_memory()?,
                    path,
                    key: None,
                    locked: true,
                },
            });
        }
        let missing = matches!(dbfile::inspect(&path), Ok(FileKind::Missing));
        let result = if missing && may_create {
            dbfile::create_new(&path)
        } else if missing {
            Err(tinkerbell_core::DbError::File(
                "The file was not found.".into(),
            ))
        } else {
            dbfile::open_existing(&path)
        };
        match result {
            Ok(db) => {
                return Ok(Opened {
                    db,
                    path,
                    key: None,
                    locked: false,
                });
            }
            // The default file failing is a real fault: say so and stop.
            Err(e) if path == default => return Err(e.into()),
            Err(e) => {
                log(dir, &format!("database {}: {e}", path.display()));
                match ask_for_database(&path, &e.to_string()) {
                    Some((next, create)) => {
                        path = next;
                        may_create = create;
                    }
                    None => std::process::exit(0),
                }
            }
        }
    }
}

// ---- V2: database protection ------------------------------------------------

/// Unlock at start: the unlock window sends a password or recovery key (or asks for the Windows login).
/// On success the rest of the app starts. Async: it builds windows.
#[tauri::command]
async fn unlock_start(app: AppHandle, kind: String, secret: String) -> Result<(), String> {
    let pending = app.state::<Pending>();
    let path = match pending.0.lock().map_err(|_| "lock poisoned")?.as_ref() {
        Some((_, opened)) => opened.path.clone(),
        None => return Err("Already unlocked.".into()),
    };
    let cred = match kind.as_str() {
        "password" => Credential::Password(&secret),
        "recovery" => Credential::Recovery(&secret),
        "windows" => Credential::Windows,
        _ => return Err("Unknown way to unlock.".into()),
    };
    let key = crypt::unlock(&path, cred).map_err(|e| e.to_string())?;
    let db = Db::open_keyed(&path, Some(&key)).map_err(|e| e.to_string())?;
    let Some((start, _)) = pending.0.lock().map_err(|_| "lock poisoned")?.take() else {
        return Err("Already unlocked.".into());
    };
    let opened = Opened {
        db,
        path,
        key: Some(key),
        locked: false,
    };
    finish_setup(&app, start, opened).map_err(|e| e.to_string())?;
    if let Some(window) = app.get_webview_window(UNLOCK) {
        let _ = window.destroy();
    }
    Ok(())
}

#[derive(Serialize)]
struct ProtectionInfo {
    /// `off`, `password` or `windows`.
    protection: &'static str,
    /// Windows login protection exists only on Windows.
    windows_ok: bool,
}

fn protection_name(p: Protection) -> &'static str {
    match p {
        Protection::Off => "off",
        Protection::Password => "password",
        Protection::Windows => "windows",
    }
}

fn parse_mode(mode: &str) -> Result<Mode, String> {
    match mode {
        "password" => Ok(Mode::Password),
        "windows" => Ok(Mode::Windows),
        _ => Err("Unknown protection mode.".into()),
    }
}

#[tauri::command]
fn protection_info(state: State<AppState>) -> Result<ProtectionInfo, String> {
    let path = state
        .db_path
        .lock()
        .map_err(|_| "path lock poisoned")?
        .clone();
    Ok(ProtectionInfo {
        protection: protection_name(crypt::status(&path).map_err(|e| e.to_string())?),
        windows_ok: cfg!(windows),
    })
}

/// A reopened database takes over the settings of the file it came from.
fn adopt_reopened(state: &AppState, db: &Db) {
    let settings = db.settings().unwrap_or_default();
    db.set_rules(settings.rules());
    sync_local_offset(db);
    // A stand-in database (failed reopen) shows its text as a standing note; a good one clears it.
    if let Ok(mut status) = state.status.lock() {
        match db.stand_in_note() {
            Some(note) => status.note = Some(note.to_string()),
            None if status
                .note
                .as_deref()
                .is_some_and(|n| n.starts_with(REOPEN_FAILED)) =>
            {
                status.note = None;
            }
            None => {}
        }
    }
}

const REOPEN_FAILED: &str = "The database could not be reopened.";

/// Reopen `path` with the first of `tries` (a key, or none for a plain file) that works. When none does, the app
/// gets a read-only stand-in whose writes fail with a clear text, never a writable in-memory database.
fn reopen_or_stand_in(path: &std::path::Path, tries: &[Option<&crypt::Key>]) -> Db {
    for key in tries {
        if let Ok(db) = Db::open_keyed(path, *key) {
            return db;
        }
    }
    let note = format!(
        "{REOPEN_FAILED} Restart TinkerBell; your data is in {}.",
        path.display()
    );
    Db::stand_in(&note).unwrap_or_else(|_| Db::open_in_memory().expect("in-memory database"))
}

/// Encrypt the database. Returns the recovery key, to be shown once.
#[tauri::command]
async fn protect_database(
    app: AppHandle,
    mode: String,
    password: Option<String>,
) -> Result<String, String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        protect_database_inner(app.clone(), state, mode, password, generation)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn protect_database_inner(
    app: AppHandle,
    state: State<AppState>,
    mode: String,
    password: Option<String>,
    generation: u64,
) -> Result<String, String> {
    let mode = parse_mode(&mode)?;
    let path = state
        .db_path
        .lock()
        .map_err(|_| "path lock poisoned")?
        .clone();
    let mut guard = state.db.lock().map_err(|_| "database lock poisoned")?;
    if state.generation.load(Ordering::SeqCst) != generation {
        return Err("The database changed. Try again.".into());
    }
    if guard.is_read_only() {
        return Err("This database is newer than TinkerBell. Update TinkerBell first.".into());
    }
    if guard.is_encrypted() {
        return Err("The database is already protected.".into());
    }
    // Close the file: the encrypted copy replaces it.
    drop(std::mem::replace(
        &mut *guard,
        Db::open_in_memory().map_err(|e| e.to_string())?,
    ));
    let result = crypt::enable(&path, mode, password.as_deref());
    let (db, outcome) = match result {
        Ok((key, recovery)) => (
            reopen_or_stand_in(&path, &[Some(&key)]),
            Ok((key, recovery)),
        ),
        Err(e) => (reopen_or_stand_in(&path, &[None]), Err(e.to_string())),
    };
    adopt_reopened(&state, &db);
    *guard = db;
    state.generation.fetch_add(1, Ordering::SeqCst);
    drop(guard);
    let _ = wifi::ensure(&app);
    let (key, recovery) = outcome?;
    *state.key.lock().map_err(|_| "key lock poisoned")? = Some(key);
    log(&state.dir, "database: protection turned on");
    let _ = app.emit("tinkerbell-database-changed", ());
    Ok(recovery)
}

/// New password, or switch between password and Windows login. The recovery key stays.
#[tauri::command]
async fn change_protection(
    app: AppHandle,
    mode: String,
    password: Option<String>,
) -> Result<(), String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let result = change_protection_inner(state, mode, password, generation);
        let _ = wifi::ensure(&app);
        result
    })
    .await
    .map_err(|e| e.to_string())?
}

fn change_protection_inner(
    state: State<AppState>,
    mode: String,
    password: Option<String>,
    generation: u64,
) -> Result<(), String> {
    let mode = parse_mode(&mode)?;
    let path = state
        .db_path
        .lock()
        .map_err(|_| "path lock poisoned")?
        .clone();
    let key = state
        .key
        .lock()
        .map_err(|_| "key lock poisoned")?
        .clone()
        .ok_or("The database is not protected.")?;
    let guard = state.db.lock().map_err(|_| "database lock poisoned")?;
    if state.generation.load(Ordering::SeqCst) != generation {
        return Err("The database changed. Try again.".into());
    }
    let result = crypt::set_mode(&path, &key, mode, password.as_deref()).map_err(|e| e.to_string());
    if result.is_ok() {
        state.generation.fetch_add(1, Ordering::SeqCst);
    }
    drop(guard);
    result
}

/// Decrypt the database again.
#[tauri::command]
async fn unprotect_database(app: AppHandle) -> Result<(), String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        unprotect_database_inner(app.clone(), state, generation)
    })
    .await
    .map_err(|e| e.to_string())?
}

fn unprotect_database_inner(
    app: AppHandle,
    state: State<AppState>,
    generation: u64,
) -> Result<(), String> {
    let path = state
        .db_path
        .lock()
        .map_err(|_| "path lock poisoned")?
        .clone();
    let key = state
        .key
        .lock()
        .map_err(|_| "key lock poisoned")?
        .clone()
        .ok_or("The database is not protected.")?;
    let mut guard = state.db.lock().map_err(|_| "database lock poisoned")?;
    if state.generation.load(Ordering::SeqCst) != generation {
        return Err("The database changed. Try again.".into());
    }
    drop(std::mem::replace(
        &mut *guard,
        Db::open_in_memory().map_err(|e| e.to_string())?,
    ));
    let result = crypt::disable(&path, &key).map_err(|e| e.to_string());
    let db = if result.is_ok() {
        reopen_or_stand_in(&path, &[None, Some(&key)])
    } else {
        reopen_or_stand_in(&path, &[Some(&key), None])
    };
    adopt_reopened(&state, &db);
    *guard = db;
    state.generation.fetch_add(1, Ordering::SeqCst);
    drop(guard);
    let _ = wifi::ensure(&app);
    result?;
    *state.key.lock().map_err(|_| "key lock poisoned")? = None;
    log(&state.dir, "database: protection turned off");
    let _ = app.emit("tinkerbell-database-changed", ());
    Ok(())
}

/// Old unencrypted backups keep the data readable: delete them after protection is turned on.
#[tauri::command]
fn remove_plain_backups(state: State<AppState>) -> usize {
    crypt::remove_plain_backups(&state.dir.join("data").join("backups"))
}

/// Daily backup; the first call of a day makes the file, later calls only
/// look. A failure goes to the log and never stops the app.
fn backup_today(state: &AppState) {
    let Ok(path) = state.db_path.lock().map(|p| p.clone()) else {
        return;
    };
    let db = state
        .db
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    sync_local_offset(&db);
    if db.stand_in_note().is_some() {
        return; // nothing real to back up
    }
    let dir = backup_dir_of(state, &db);
    let keys = db.is_encrypted().then(|| crypt::keys_path(&path));
    if let Err(e) = db.prune_attachments(&state.dir.join("data")) {
        log(&state.dir, &format!("attachment retention failed: {e}"));
    }
    if let Err(e) = tinkerbell_core::safety::daily_backup(&db, &dir, keys.as_deref()) {
        log(&state.dir, &format!("daily backup failed: {e}"));
    }
}

/// One line into `data\tinkerbell.log`.
fn log(dir: &std::path::Path, message: &str) {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_secs() as i64);
    tinkerbell_core::safety::log_line(&dir.join("data"), now, message);
}

/// Login start (HKCU Run entry, no admin). Windows only.
#[cfg(windows)]
fn apply_autostart(enabled: bool) -> Result<(), String> {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let (key, _) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")
        .map_err(|e| e.to_string())?;
    if enabled {
        let exe = std::env::current_exe().map_err(|e| e.to_string())?;
        key.set_value("TinkerBell", &format!("\"{}\"", exe.display()))
            .map_err(|e| e.to_string())
    } else {
        match key.delete_value("TinkerBell") {
            Ok(()) => Ok(()),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
}

#[cfg(not(windows))]
fn apply_autostart(enabled: bool) -> Result<(), String> {
    if enabled {
        Err("Automatic login start is available on Windows only.".into())
    } else {
        Ok(())
    }
}

/// Whether the Run entry exists. It is the source of truth for autostart; `None` where there is no registry.
#[cfg(windows)]
fn registry_autostart() -> Option<bool> {
    use winreg::{RegKey, enums::HKEY_CURRENT_USER};
    let key = RegKey::predef(HKEY_CURRENT_USER)
        .open_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")
        .ok()?;
    Some(key.get_value::<String, _>("TinkerBell").is_ok())
}

#[cfg(not(windows))]
fn registry_autostart() -> Option<bool> {
    None
}

/// Autostart as it really is: the registry decides and the database flag follows it,
/// so a database switch can never show a state the registry does not have.
fn sync_autostart(db: &Db, settings: &Settings) -> bool {
    let on = registry_autostart().unwrap_or(cfg!(windows) && settings.autostart);
    if on != settings.autostart {
        let _ = db.set_flag("autostart", on);
    }
    on
}

/// Local time zone, seconds east of UTC, handed to core for local days and CSV times.
fn sync_local_offset(db: &Db) {
    db.set_local_offset(chrono::Local::now().offset().local_minus_utc());
}

/// Switch autostart on or off: registry entry and settings file together.
#[tauri::command]
fn set_autostart(state: State<AppState>, enabled: bool) -> Result<bool, String> {
    apply_autostart(enabled)?;
    state
        .db
        .lock()
        .map_err(|_| "db lock")?
        .set_flag("autostart", enabled)
        .map_err(|e| e.to_string())?;
    state.status.lock().map_err(|_| "status lock")?.autostart = enabled;
    Ok(enabled)
}

/// Settings view: switch the skin and remember it, so a reload keeps it.
#[tauri::command]
fn set_theme(state: State<AppState>, theme: String) -> Result<String, String> {
    let db = state.db.lock().map_err(|_| "db lock")?;
    db.set_setting("theme", &theme).map_err(|e| e.to_string())?;
    let name = db.settings().map_err(|e| e.to_string())?.theme_name();
    state.status.lock().map_err(|_| "status lock")?.theme = name.to_string();
    Ok(name.to_string())
}

/// Settings view: use a new global hotkey. When Windows refuses it (taken by
/// another program), the old one stays registered and the error says why.
#[tauri::command]
fn set_hotkey(app: AppHandle, state: State<AppState>, hotkey: String) -> Result<String, String> {
    let hotkey = hotkey.trim().to_string();
    let old = {
        let db = state.db.lock().map_err(|_| "db lock")?;
        db.settings().map_err(|e| e.to_string())?.hotkey
    };
    if hotkey != old {
        let shortcuts = app.global_shortcut();
        let _ = shortcuts.unregister(old.as_str());
        if let Err(e) = shortcuts.register(hotkey.as_str()) {
            let _ = shortcuts.register(old.as_str());
            return Err(format!("The system did not accept {hotkey}: {e}"));
        }
    }
    state
        .db
        .lock()
        .map_err(|_| "db lock")?
        .set_setting("hotkey", &hotkey)
        .map_err(|e| e.to_string())?;
    let mut status = state.status.lock().map_err(|_| "status lock")?;
    status.hotkey = portable::display_hotkey(&hotkey);
    status.hotkey_ok = true;
    Ok(status.hotkey.clone())
}

/// `data\backups\<database ID>\`: every database has its own backups.
fn backup_dir_of(state: &AppState, db: &Db) -> std::path::PathBuf {
    let root = state.dir.join("data").join("backups");
    let id = db.database_id().ok().flatten();
    tinkerbell_core::safety::backup_dir(&root, id.as_deref())
}

/// Settings view: date of the newest daily backup of this database, if any.
#[tauri::command]
fn last_backup(state: State<AppState>) -> Option<String> {
    let db = state.db.lock().ok()?;
    tinkerbell_core::safety::latest_backup(&backup_dir_of(&state, &db))
}

/// Windows 10 2004 (build 19041) is the first with "exclude from capture".
#[cfg(windows)]
fn capture_supported() -> bool {
    use winreg::{RegKey, enums::HKEY_LOCAL_MACHINE};
    RegKey::predef(HKEY_LOCAL_MACHINE)
        .open_subkey(r"SOFTWARE\Microsoft\Windows NT\CurrentVersion")
        .and_then(|k| k.get_value::<String, _>("CurrentBuildNumber"))
        .ok()
        .and_then(|b| b.trim().parse::<u32>().ok())
        .is_none_or(|b| b >= 19041)
}

#[cfg(target_os = "linux")]
fn capture_supported() -> bool {
    false
}

#[cfg(not(any(windows, target_os = "linux")))]
fn capture_supported() -> bool {
    true
}

/// Eye button: hide one window from screenshots, recordings and screen
/// sharing, and remember it per window in the database.
#[tauri::command]
fn set_hide_from_capture(
    app: AppHandle,
    state: State<AppState>,
    which: String,
    hidden: bool,
) -> Result<bool, String> {
    let (label, key) = match which.as_str() {
        "spark" => (SPARK, "hide_spark"),
        "main" => (MAIN, "hide_main"),
        _ => return Err("unknown window".into()),
    };
    if hidden && !capture_supported() {
        return Err("Screen-capture hiding is unavailable on this system (requires Windows 10 2004 or newer).".into());
    }
    let window = app.get_webview_window(label).ok_or("window not found")?;
    window
        .set_content_protected(hidden)
        .map_err(|e| e.to_string())?;
    // The list popup belongs to Spark and follows its eye.
    if label == SPARK
        && let Some(list) = app.get_webview_window(LIST)
    {
        let _ = list.set_content_protected(hidden);
    }
    state
        .db
        .lock()
        .map_err(|_| "db lock")?
        .set_flag(key, hidden)
        .map_err(|e| e.to_string())?;
    let mut status = state.status.lock().map_err(|_| "status lock")?;
    if key == "hide_spark" {
        status.hide_spark = hidden;
    } else {
        status.hide_main = hidden;
    }
    Ok(hidden)
}

/// Pin button: Spark stays on top of other windows, or behaves like a normal window.
/// Saved in the database.
#[tauri::command]
fn set_spark_pinned(app: AppHandle, state: State<AppState>, pinned: bool) -> Result<bool, String> {
    state
        .db
        .lock()
        .map_err(|_| "db lock")?
        .set_flag("spark_pinned", pinned)
        .map_err(|e| e.to_string())?;
    state.status.lock().map_err(|_| "status lock")?.spark_pinned = pinned;
    SPARK_PINNED.store(pinned, Ordering::SeqCst);
    for label in [SPARK, LIST] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.set_always_on_top(pinned);
        }
    }
    Ok(pinned)
}

/// Startup failed before any window exists: log it and tell the user.
fn fatal(dir: &std::path::Path, message: &str) {
    log(dir, message);
    #[cfg(target_os = "macos")]
    rfd::MessageDialog::new()
        .set_title("TinkerBell could not start")
        .set_description(message)
        .set_level(rfd::MessageLevel::Error)
        .show();
    #[cfg(windows)]
    {
        use windows::Win32::UI::WindowsAndMessaging::{MB_ICONERROR, MB_OK, MessageBoxW};
        use windows::core::HSTRING;
        let text = format!("{message}\n\nDetails are in data\\tinkerbell.log.");
        unsafe {
            MessageBoxW(
                None,
                &HSTRING::from(text),
                &HSTRING::from("TinkerBell"),
                MB_OK | MB_ICONERROR,
            );
        }
    }
    eprintln!("{message}");
}

/// A second start that is another copy of TinkerBell (another folder, for example a new
/// version): its exe path. The same copy started twice gives `None` (AP2).
fn other_copy(args: &[String], cwd: &str) -> Option<PathBuf> {
    let first = PathBuf::from(args.first()?);
    let theirs = if first.is_absolute() {
        first
    } else {
        Path::new(cwd).join(first)
    };
    let theirs = std::fs::canonicalize(theirs).ok()?;
    let mine = std::fs::canonicalize(portable::executable().ok()?).ok()?;
    (theirs != mine).then_some(theirs)
}

/// Only one TinkerBell runs at a time. Say so when another copy was started, instead of
/// silently showing this one: otherwise a new version looks like it never started.
fn tell_other_copy(other: &Path) {
    let folder = |p: &Path| {
        p.parent()
            .map_or_else(|| p.display().to_string(), |d| d.display().to_string())
    };
    let mine = portable::executable()
        .map(|p| folder(&p))
        .unwrap_or_default();
    let text = format!(
        "TinkerBell is already running from:\n{mine}\n\nYou started the copy in:\n{}\n\nTo use that copy, close TinkerBell (X on both windows) and start it again.",
        folder(other)
    );
    #[cfg(windows)]
    std::thread::spawn(move || {
        use windows::Win32::UI::WindowsAndMessaging::{MB_ICONINFORMATION, MB_OK, MessageBoxW};
        use windows::core::HSTRING;
        unsafe {
            MessageBoxW(
                None,
                &HSTRING::from(text),
                &HSTRING::from("TinkerBell"),
                MB_OK | MB_ICONINFORMATION,
            );
        }
    });
    #[cfg(not(windows))]
    eprintln!("{text}");
}

/// The minute job, in the backend so it never depends on a page being awake (AP5): daily backup,
/// copies of repeating entries, the drop folder. Then it tells the windows.
fn watch_drop_folder(app: AppHandle) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(DROP_EVERY);
            let state = app.state::<AppState>();
            backup_today(&state);
            let (copies, report) = {
                // A panic elsewhere must not stop backups and imports for good (AP9).
                let db = state.db.lock().unwrap_or_else(|poisoned| {
                    log(
                        &state.dir,
                        "database lock was poisoned; the minute job goes on",
                    );
                    poisoned.into_inner()
                });
                sync_local_offset(&db);
                let today = chrono::Local::now().format("%Y-%m-%d").to_string();
                // A read-only or locked database just makes no copies.
                let copies = db.run_recurrences(&today).unwrap_or(0);
                (copies, db.import_drop_folder(&state.dir.join(DROP_FOLDER)))
            };
            let imported = matches!(&report, Ok(r) if r.files > 0);
            if let Ok(r) = report
                && r.files > 0
            {
                let _ = app.emit("tinkerbell-imported", r);
            }
            if copies > 0 || imported {
                let _ = app.emit(ENTRIES_CHANGED, ());
            }
            let _ = app.emit(MINUTE, ());
        }
    });
}

/// Esc on an empty Spark line. Spark that was summoned from hidden or
/// minimized goes back to the tray; one that was already open stays and only
/// gives focus back to the window that was in front before.
#[tauri::command]
fn release_focus(app: AppHandle) {
    if SPARK_WAS_HIDDEN.swap(false, Ordering::SeqCst) {
        hide_spark(&app);
    } else {
        focus::restore();
    }
}

/// Close both windows for real (the webviews shut down), then end the process,
/// so no file in the exe's folder stays in use and the folder can be moved.
fn shutdown(app: &AppHandle) {
    if let Some(state) = app.try_state::<AppState>() {
        let _ = tinkerbell_core::attachment::clear_temporary(&state.dir.join("data"));
    }
    for label in [SPARK, LIST, MAIN, WELCOME] {
        if let Some(window) = app.get_webview_window(label) {
            let _ = window.destroy();
        }
    }
    app.exit(0);
}

/// The welcome popup. `replay` (Help, "Show the welcome tour again") skips the
/// encryption question and only reminds where encryption is managed.
fn build_welcome<M: Manager<tauri::Wry>>(app: &M, dir: &Path, replay: bool) -> tauri::Result<()> {
    WebviewWindowBuilder::new(app, WELCOME, WebviewUrl::App("welcome.html".into()))
        .title("Welcome to TinkerBell")
        .inner_size(WELCOME_WIDTH, WELCOME_HEIGHT)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .center()
        .focused(true)
        .initialization_script(if replay {
            "window.__tbReplay = true;"
        } else {
            ""
        })
        .data_directory(dir.join("data").join("webview"))
        .disable_drag_drop_handler()
        .build()?;
    Ok(())
}

/// Help, "Show the welcome tour again". Async: building a window in a sync
/// command can deadlock on Windows.
#[tauri::command]
async fn show_welcome(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(WELCOME) {
        let _ = window.set_focus();
        return Ok(());
    }
    build_welcome(&app, &state.dir, true).map_err(|e| e.to_string())
}

/// Welcome goodbye: the popup is now only the fairy (the rest of the transparent window is
/// see-through). Move the window so the fairy at `cx`,`cy` (CSS px inside the window) flutters
/// to the tray area at the bottom right, then close it and open Spark. About 0.7 s.
#[tauri::command]
async fn welcome_fly(app: AppHandle, cx: f64, cy: f64) -> Result<(), String> {
    let Some(window) = app.get_webview_window(WELCOME) else {
        summon(&app);
        return Ok(());
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    let start = window.outer_position().map_err(|e| e.to_string())?;
    // The tray sits left of the clock: aim about 190 px left of the right edge, in the taskbar.
    let (tx, ty) = match window.current_monitor().ok().flatten() {
        Some(m) => {
            let (p, size) = (m.position(), m.size());
            (
                p.x as f64 + size.width as f64 - 190.0 * scale,
                p.y as f64 + size.height as f64 - 24.0 * scale,
            )
        }
        None => (start.x as f64 + 400.0, start.y as f64 + 400.0),
    };
    let (sx, sy) = (start.x as f64, start.y as f64);
    let (ex, ey) = (tx - cx * scale, ty - cy * scale);
    std::thread::spawn(move || {
        const FRAMES: u32 = 44;
        let (dx, dy) = (ex - sx, ey - sy);
        let len = (dx * dx + dy * dy).sqrt().max(1.0);
        let (nx, ny) = (-dy / len, dx / len); // across the path, for the flutter
        for i in 1..=FRAMES {
            let t = i as f64 / FRAMES as f64;
            let e = t * t * (3.0 - 2.0 * t); // ease in and out
            let wobble = (t * std::f64::consts::PI * 5.0).sin()
                * 18.0
                * scale
                * (t * std::f64::consts::PI).sin();
            let x = sx + dx * e + nx * wobble;
            let y = sy + dy * e + ny * wobble;
            let _ = window.set_position(PhysicalPosition::new(x.round() as i32, y.round() as i32));
            std::thread::sleep(std::time::Duration::from_millis(16));
        }
        let handle = window.app_handle().clone();
        let _ = handle.clone().run_on_main_thread(move || {
            if let Some(w) = handle.get_webview_window(WELCOME) {
                let _ = w.destroy();
            }
            summon(&handle);
        });
    });
    Ok(())
}

/// The welcome popup was confirmed: close it and hand the keyboard to Spark.
#[tauri::command]
fn close_welcome(app: AppHandle) {
    if let Some(window) = app.get_webview_window(WELCOME) {
        let _ = window.destroy();
    }
    summon(&app);
}

/// Show the main window and give it keyboard focus.
fn show_main(app: &AppHandle) {
    MAIN_CLOSED.store(false, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Open the main window (due card and brief prompt on Spark).
#[tauri::command]
fn open_main(app: AppHandle) {
    show_main(&app);
}

/// Hand-over button. From Spark: Spark hides into the tray, TinkerBell opens
/// maximized. From TinkerBell: it is minimized (its taskbar button stays) and
/// Spark comes to the front.
#[tauri::command]
fn hand_over(app: AppHandle, from: String) {
    if from == "spark" {
        hide_spark(&app);
        show_main(&app);
        if let Some(window) = app.get_webview_window(MAIN) {
            let _ = window.maximize();
        }
    } else {
        if let Some(window) = app.get_webview_window(MAIN) {
            let _ = window.minimize();
        }
        summon(&app);
    }
}

/// Set Spark's height (logical pixels) for the layout it shows. The bottom edge
/// stays where it is, so a taller Spark grows upward.
/// Returns the height (logical pixels) Spark now has, so Spark can tell its own resize from a drag.
#[tauri::command]
fn set_spark_height(app: AppHandle, height: f64) -> f64 {
    let clamped = height.clamp(SPARK_MIN_HEIGHT, SPARK_MAX_HEIGHT);
    let Some(window) = app.get_webview_window(SPARK) else {
        return clamped;
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    let (Ok(size), Ok(pos)) = (window.inner_size(), window.outer_position()) else {
        return clamped;
    };
    let new_h = (clamped * scale).round() as u32;
    if new_h == size.height {
        return f64::from(new_h) / scale;
    }
    let dy = i32::try_from(size.height).unwrap_or(0) - i32::try_from(new_h).unwrap_or(0);
    mark_auto_size(size.width, new_h);
    let _ = window.set_size(PhysicalSize::new(size.width, new_h));
    let _ = window.set_position(PhysicalPosition::new(pos.x, pos.y + dy));
    f64::from(new_h) / scale
}

/// First start only (no saved size): set Spark's width (logical pixels) to what
/// Spark measured for about 4 tags and 3 people. Kept centred; not saved as the user's size.
#[tauri::command]
fn spark_first_width(app: AppHandle, width: f64) {
    if !SPARK_FIRST_START.swap(false, Ordering::Relaxed) {
        return;
    }
    let Some(window) = app.get_webview_window(SPARK) else {
        return;
    };
    let scale = window.scale_factor().unwrap_or(1.0);
    let (Ok(size), Ok(pos)) = (window.inner_size(), window.outer_position()) else {
        return;
    };
    let w = (width.clamp(SPARK_MIN_WIDTH, SPARK_WIDTH * 1.5) * scale).round() as u32;
    if w == size.width {
        return;
    }
    let dx = (i64::from(size.width) - i64::from(w)) / 2;
    mark_auto_size(w, size.height);
    let _ = window.set_size(PhysicalSize::new(w, size.height));
    let _ = window.set_position(PhysicalPosition::new(
        pos.x + i32::try_from(dx).unwrap_or(0),
        pos.y,
    ));
}

/// Show the full tag or person list in its own small window, so Spark's window never changes.
/// `left` (Spark's logical pixels) is set when the list opens; an update leaves it out.
#[tauri::command]
fn list_show(app: AppHandle, kind: String, left: Option<f64>, items: Value) {
    if let Some(left) = left
        && let Ok(mut at) = LIST_LEFT.lock()
    {
        *at = left;
    }
    let _ = app.emit(
        "tinkerbell-list-items",
        serde_json::json!({ "kind": kind, "items": items }),
    );
}

/// The list page measured its content (Tauri passes `fullWidth` from the page as `full_width`): size the popup to it, put it right above Spark's top edge
/// (below Spark's bottom edge when there is no room above) and show it without taking focus.
#[tauri::command]
fn list_place(app: AppHandle, height: f64, full_width: Option<bool>) {
    let full = full_width.unwrap_or(false);
    if let Ok(mut last) = LIST_LAST.lock() {
        *last = (height, full);
    }
    // The list is an extension of Spark: with Spark hidden (tray) or minimized it stays hidden.
    if !place_list(&app, height, full) {
        hide_list(&app);
        return;
    }
    let (Some(list), Some(spark)) = (app.get_webview_window(LIST), app.get_webview_window(SPARK))
    else {
        return;
    };
    LIST_SHOWN_MS.store(now_ms(), Ordering::Relaxed);
    let spark_had_focus = spark.is_focused().unwrap_or(false);
    let _ = list.show();
    let _ = list.set_always_on_top(SPARK_PINNED.load(Ordering::SeqCst));
    // Typing stays in Spark's line: if showing the list took the focus, give it back.
    if spark_had_focus && !spark.is_focused().unwrap_or(true) {
        let _ = spark.set_focus();
    }
    LIST_SHOWN_MS.store(now_ms(), Ordering::Relaxed);
}

/// Size and position the list popup at Spark's top edge (below Spark's bottom edge when there is no
/// room above). False when Spark is not on screen (hidden in the tray or minimized): then the list must not show.
fn place_list(app: &AppHandle, height: f64, full: bool) -> bool {
    let (Some(list), Some(spark)) = (app.get_webview_window(LIST), app.get_webview_window(SPARK))
    else {
        return false;
    };
    if !spark.is_visible().unwrap_or(false) || spark.is_minimized().unwrap_or(false) {
        return false;
    }
    let scale = spark.scale_factor().unwrap_or(1.0);
    let (Ok(pos), Ok(size)) = (spark.outer_position(), spark.outer_size()) else {
        return false;
    };
    // The morning brief is as wide as Spark and sits flush on its top edge, like an extension of it.
    let w = if full {
        i32::try_from(size.width).unwrap_or(0)
    } else {
        (LIST_WIDTH * scale).round() as i32
    };
    let h = (height.clamp(40.0, LIST_MAX_HEIGHT) * scale).round() as i32;
    let gap = if full {
        0
    } else {
        (LIST_GAP * scale).round() as i32
    };
    let left = if full {
        0.0
    } else {
        LIST_LEFT.lock().map(|l| *l).unwrap_or(0.0)
    };
    let mut x = pos.x + (left * scale).round() as i32;
    let mut y = pos.y - h - gap;
    if let Ok(Some(monitor)) = spark.current_monitor() {
        let (mp, ms) = (monitor.position(), monitor.size());
        let max_x = (mp.x + ms.width as i32 - w).max(mp.x);
        x = x.clamp(mp.x, max_x);
        if y < mp.y {
            y = pos.y + size.height as i32 + gap;
        }
    }
    let _ = list.set_size(PhysicalSize::new(w as u32, h as u32));
    let _ = list.set_position(PhysicalPosition::new(x, y));
    true
}

/// Spark moved or was resized: a list that is up follows it.
fn follow_list(app: &AppHandle) {
    let up = app
        .get_webview_window(LIST)
        .is_some_and(|l| l.is_visible().unwrap_or(false));
    if !up {
        return;
    }
    let (height, full) = LIST_LAST.lock().map(|l| *l).unwrap_or((120.0, false));
    if !place_list(app, height, full) {
        hide_list(app);
    }
}

/// An item of the list was clicked: Spark switches it on or off.
#[tauri::command]
fn list_pick(app: AppHandle, kind: String, id: i64) {
    let _ = app.emit(
        "tinkerbell-list-pick",
        serde_json::json!({ "kind": kind, "id": id }),
    );
}

/// Spark lost focus. True when that was a click into the list window itself (the cursor is over
/// it) or the list was only just shown, so Spark keeps the list open instead of closing it at once.
#[tauri::command]
fn list_keep_open(app: AppHandle) -> bool {
    let Some(list) = app.get_webview_window(LIST) else {
        return false;
    };
    if !list.is_visible().unwrap_or(false) {
        return false;
    }
    if now_ms().saturating_sub(LIST_SHOWN_MS.load(Ordering::Relaxed)) < LIST_BLUR_GRACE_MS {
        return true;
    }
    let (Ok(cursor), Ok(pos), Ok(size)) = (
        list.cursor_position(),
        list.outer_position(),
        list.outer_size(),
    ) else {
        return false;
    };
    cursor.x >= pos.x as f64
        && cursor.x < (pos.x + size.width as i32) as f64
        && cursor.y >= pos.y as f64
        && cursor.y < (pos.y + size.height as i32) as f64
}

/// Hide the list popup.
#[tauri::command]
fn list_close(app: AppHandle) {
    hide_list(&app);
}

fn hide_list(app: &AppHandle) {
    if let Some(list) = app.get_webview_window(LIST) {
        let _ = list.hide();
    }
}

/// Minimize button. Spark has no taskbar button, so it hides into the tray;
/// TinkerBell minimizes to the taskbar.
#[tauri::command]
fn minimize_window(app: AppHandle, which: String) {
    if which == "spark" {
        hide_spark(&app);
    } else if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.minimize();
    }
}

/// Maximize button of TinkerBell: maximizes, or restores when already maximized.
#[tauri::command]
fn toggle_maximize(app: AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        if window.is_maximized().unwrap_or(false) {
            let _ = window.unmaximize();
        } else {
            let _ = window.maximize();
        }
    }
}

/// Close button. By default it quits the whole app from either window. With the setting
/// `x_quits_all` off it closes only its own window (Spark also drops its tray icon), and the
/// app shuts down when both are closed.
#[tauri::command]
fn close_window(app: AppHandle, which: String) {
    let quits = app
        .state::<AppState>()
        .db
        .lock()
        .ok()
        .and_then(|db| db.settings().ok())
        .is_none_or(|s| s.x_quits_all);
    if quits {
        return shutdown(&app);
    }
    if which == "spark" {
        SPARK_CLOSED.store(true, Ordering::SeqCst);
        hide_list(&app);
        if let Some(window) = app.get_webview_window(SPARK) {
            let _ = window.hide();
        }
        if let Some(tray) = app.tray_by_id("spark") {
            let _ = tray.set_visible(false);
        }
        focus::restore();
    } else {
        MAIN_CLOSED.store(true, Ordering::SeqCst);
        if let Some(window) = app.get_webview_window(MAIN) {
            let _ = window.hide();
        }
    }
    if SPARK_CLOSED.load(Ordering::SeqCst) && MAIN_CLOSED.load(Ordering::SeqCst) {
        shutdown(&app);
    }
}

/// Hide Spark (tray menu). The app keeps running; the hotkey or the tray brings it back.
fn hide_spark(app: &AppHandle) {
    SPARK_WAS_HIDDEN.store(false, Ordering::SeqCst);
    hide_list(app);
    if let Some(window) = app.get_webview_window(SPARK) {
        let _ = window.hide();
    }
    focus::restore();
}

/// Tray icon: left-click shows Spark; the menu has Open TinkerBell, Hide Spark, Quit.
fn build_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let open = MenuItem::with_id(app, "open", "Open TinkerBell", true, None::<&str>)?;
    let spark = MenuItem::with_id(app, "spark", "Hide Spark", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &spark, &quit])?;
    let mut tray = TrayIconBuilder::with_id("spark")
        .tooltip("TinkerBell")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "spark" => hide_spark(app),
            "quit" => shutdown(app),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                summon(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// Bring Spark to the front with keyboard focus.
fn summon(app: &AppHandle) {
    SPARK_CLOSED.store(false, Ordering::SeqCst);
    if let Some(tray) = app.tray_by_id("spark") {
        let _ = tray.set_visible(true);
    }
    if let Some(window) = app.get_webview_window(SPARK) {
        if !window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false) {
            SPARK_WAS_HIDDEN.store(true, Ordering::SeqCst);
        }
        focus::remember();
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Remove the download mark ("Mark of the Web") from our own exe, so a copy of
/// it never triggers the SmartScreen warning again. The first start of a fresh
/// download is checked by Windows before we run, so this cannot prevent that one.
#[cfg(windows)]
fn unblock_self() {
    if let Ok(exe) = std::env::current_exe() {
        let mut stream = exe.into_os_string();
        stream.push(":Zone.Identifier");
        let _ = std::fs::remove_file(stream);
    }
}

#[cfg(not(windows))]
fn unblock_self() {}

/// The folder of the exe. All user data lives below it.
fn exe_dir() -> anyhow::Result<PathBuf> {
    Ok(portable::data_root()?)
}

/// Bottom centre of the primary monitor, above the taskbar. Uses the known
/// size, because a window that is not shown yet can report a size of 0.
fn place_at_bottom(window: &WebviewWindow) {
    if let Ok(Some(monitor)) = window.primary_monitor() {
        let scale = monitor.scale_factor();
        let width = (SPARK_WIDTH * scale) as i32;
        let height = (SPARK_HEIGHT * scale) as i32;
        let margin = (96.0 * scale) as i32;
        let monitor_width = i32::try_from(monitor.size().width).unwrap_or(0);
        let monitor_height = i32::try_from(monitor.size().height).unwrap_or(0);
        let x = monitor.position().x + (monitor_width - width) / 2;
        let y = monitor.position().y + monitor_height - height - margin;
        let _ = window.set_position(PhysicalPosition::new(x, y));
    }
}

/// Monitor areas of this window's screens, in physical pixels.
fn monitor_areas(window: &WebviewWindow) -> Vec<Area> {
    window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| Area {
            x: m.position().x,
            y: m.position().y,
            width: m.size().width,
            height: m.size().height,
        })
        .collect()
}

/// Remembered window positions, shared by the window event handlers.
type SharedState = Arc<Mutex<WindowState>>;

/// Change the remembered state and write it only if it differs.
fn remember(shared: &SharedState, app: &AppHandle, change: impl FnOnce(&mut WindowState)) {
    let Ok(mut state) = shared.lock() else {
        return;
    };
    let mut next = *state;
    change(&mut next);
    if next != *state {
        *state = next;
        // Before startup has finished there is no database handle yet: skip.
        if let Some(state) = app.try_state::<AppState>()
            && let Ok(db) = state.db.lock()
        {
            let _ = db.save_window_state(&next);
        }
    }
}

/// Put Spark where it was, if that place is still on a screen. The saved size
/// is kept within the allowed limits.
fn restore_spark(window: &WebviewWindow, saved: &WindowState) {
    SPARK_FIRST_START.store(saved.spark_size.is_none(), Ordering::Relaxed);
    if let Some(size) = saved.spark_size {
        let scale = window.scale_factor().unwrap_or(1.0);
        let screen = window
            .primary_monitor()
            .ok()
            .flatten()
            .map_or(u32::MAX, |m| m.size().width);
        let width = size.width.clamp(
            (SPARK_MIN_WIDTH * scale) as u32,
            screen.max((SPARK_MIN_WIDTH * scale) as u32),
        );
        let height = size.height.clamp(
            (SPARK_MIN_HEIGHT * scale) as u32,
            (SPARK_MAX_HEIGHT * scale) as u32,
        );
        let _ = window.set_size(PhysicalSize::new(width, height));
    }
    if let Some(pos) = saved.spark
        && reachable(pos.x, pos.y, SPARK_WIDTH as u32, &monitor_areas(window))
    {
        let _ = window.set_position(PhysicalPosition::new(pos.x, pos.y));
    } else {
        place_at_bottom(window);
    }
}

/// Put the main window back (position, size, maximized) if it is still reachable.
fn restore_main(window: &WebviewWindow, saved: &WindowState) {
    if let Some(f) = saved.main
        && reachable(f.x, f.y, f.width, &monitor_areas(window))
    {
        let _ = window.set_size(PhysicalSize::new(f.width, f.height));
        let _ = window.set_position(PhysicalPosition::new(f.x, f.y));
        if f.maximized {
            let _ = window.maximize();
        }
    }
}

/// Remember where the main window is. A minimized window reports a parked
/// position far off screen, so those events are ignored.
fn track_main(window: &WebviewWindow, shared: &SharedState) {
    if window.is_minimized().unwrap_or(false) {
        return;
    }
    let maximized = window.is_maximized().unwrap_or(false);
    let (Ok(pos), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    let areas = monitor_areas(window);
    let app = window.app_handle().clone();
    remember(shared, &app, |state| {
        if maximized {
            if let Some(frame) = state.main.as_mut() {
                frame.maximized = true;
            }
        } else if reachable(pos.x, pos.y, size.width, &areas) {
            state.main = Some(Frame {
                x: pos.x,
                y: pos.y,
                width: size.width,
                height: size.height,
                maximized: false,
            });
        }
    });
}

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    unblock_self();
    let dir = exe_dir()?;
    let mut notes = Vec::new();
    if tinkerbell_core::attachment::clear_temporary(&dir.join("data")).is_err() {
        notes.push("Some temporary attachment copies are still open in another app. Close those files and restart TinkerBell to clear them.".into());
    }

    // The old toml file is only read once, to seed the database.
    let (old_settings, settings_note) = Settings::load_or_recover(&dir);
    if let Some(n) = settings_note {
        log(&dir, &n);
        notes.push(n);
    }

    // WebView2 keeps its profile inside the exe's folder, never in AppData.
    let webview_dir = dir.join("data").join("webview");
    std::fs::create_dir_all(&webview_dir)?;

    let data_dir = dir.join("data");
    std::fs::create_dir_all(&data_dir)?;
    let opened = match open_at_start(&dir, &old_settings) {
        Ok(opened) => opened,
        Err(e) => {
            fatal(
                &dir,
                &format!("TinkerBell could not open its database. Your data was not changed. {e}"),
            );
            return Err(e.into());
        }
    };
    let start = Start {
        dir,
        notes,
        old_settings,
        webview_dir,
        data_dir,
    };
    if opened.locked {
        let unlock_webview = start.webview_dir.clone();
        // V2: nothing else starts (no hotkey, no tray, no windows) until the database is unlocked.
        let pending = app.state::<Pending>();
        *pending.0.lock().expect("pending lock") = Some((start, opened));
        let handle = app.handle().clone();
        WebviewWindowBuilder::new(app, UNLOCK, WebviewUrl::App("unlock.html".into()))
            .title("TinkerBell")
            .inner_size(UNLOCK_WIDTH, UNLOCK_HEIGHT)
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .decorations(false)
            .center()
            .focused(true)
            .data_directory(unlock_webview)
            .disable_drag_drop_handler()
            .build()?
            .on_window_event(move |event| {
                if let WindowEvent::CloseRequested { .. } = event {
                    handle.exit(0);
                }
            });
        return Ok(());
    }
    finish_setup(app.handle(), start, opened)
}

/// Everything after the database is open: settings, hotkey, windows, tray.
fn finish_setup(
    app: &AppHandle,
    start: Start,
    opened: Opened,
) -> Result<(), Box<dyn std::error::Error>> {
    let Start {
        dir,
        mut notes,
        old_settings,
        webview_dir,
        data_dir,
    } = start;
    let Opened {
        db,
        path: db_path,
        key,
        ..
    } = opened;
    // A file picked at start replaces the one in tinkerbell.toml.
    if dbfile::to_setting(&dir, &db_path) != old_settings.database.trim() {
        let _ = dbfile::save_choice(&dir, &db_path);
    }
    if db.is_read_only() {
        let n = "This database is newer than this TinkerBell. Read-only: please update TinkerBell.";
        log(&dir, n);
        notes.push(n.to_string());
    }
    // First start after the upgrade: take the old toml and window-state values once.
    let _ = db.seed_settings(&old_settings);
    let old_state = dir.join("data").join(window_state::FILE_NAME);
    if matches!(
        db.seed_window_state(&WindowState::load(&data_dir)),
        Ok(true)
    ) {
        let _ = std::fs::remove_file(old_state);
    }
    let settings = db.settings().unwrap_or(old_settings);
    SPARK_PINNED.store(settings.spark_pinned, Ordering::SeqCst);
    let db_window_state = db.window_state().unwrap_or_default();
    db.set_rules(settings.rules());
    let can_hide = capture_supported();
    std::fs::create_dir_all(dir.join(DROP_FOLDER))?;
    // Keeps the Run entry pointing at the current exe, also after a move.
    // A locked-down laptop may refuse the registry: only complain when the user asked for autostart.
    let autostart_on = sync_autostart(&db, &settings);
    if let Err(e) = apply_autostart(autostart_on) {
        log(&dir, &format!("autostart: {e}"));
        if autostart_on {
            notes.push(format!("Autostart could not be set: {e}"));
        }
    }

    let hotkey_ok = match app.global_shortcut().register(settings.hotkey.as_str()) {
        Ok(()) => true,
        Err(e) => {
            notes.push(format!("Hotkey not accepted: {e}"));
            false
        }
    };

    // The pages start loading as soon as a window exists and call commands at once: the shared
    // state must be there first, or a command panics ("state() called before manage()").
    let welcome_pending = db.welcome_pending().unwrap_or(false);
    app.manage(AppState {
        status: Mutex::new(Status {
            hotkey: portable::display_hotkey(&settings.hotkey),
            hotkey_ok,
            hide_spark: settings.hide_spark && can_hide,
            hide_main: settings.hide_main && can_hide,
            spark_pinned: settings.spark_pinned,
            capture_supported: can_hide,
            theme: settings.theme_name().to_string(),
            autostart: autostart_on,
            note: (!notes.is_empty()).then(|| notes.join(" ")),
        }),
        db: Mutex::new(db),
        generation: AtomicU64::new(0),
        db_path: Mutex::new(db_path),
        key: Mutex::new(key),
        dir: dir.clone(),
    });

    let _ = wifi::ensure(app);
    let window = WebviewWindowBuilder::new(app, SPARK, WebviewUrl::App("bar.html".into()))
        .title("TinkerBell Spark")
        .inner_size(SPARK_WIDTH, SPARK_HEIGHT)
        .min_inner_size(SPARK_MIN_WIDTH, SPARK_MIN_HEIGHT)
        .max_inner_size(16000.0, SPARK_MAX_HEIGHT)
        .resizable(true)
        .decorations(false)
        .always_on_top(settings.spark_pinned)
        .skip_taskbar(true)
        .content_protected(settings.hide_spark && can_hide)
        .data_directory(webview_dir.clone())
        // Files dropped on the window reach the page, not the shell.
        .disable_drag_drop_handler()
        .build()?;
    // The list popup: built once, hidden, and it never takes focus, so typing stays in Spark's line.
    // On Windows a hidden window that never takes focus can still appear at creation (an empty
    // white card on top of everything). So it is hidden again right after the build and once more
    // when its page has loaded, unless Spark has already opened it on purpose.
    let list = WebviewWindowBuilder::new(app, LIST, WebviewUrl::App("popup.html".into()))
        .title("TinkerBell list")
        .inner_size(LIST_WIDTH, 120.0)
        .resizable(false)
        .decorations(false)
        .transparent(true)
        .always_on_top(true)
        .skip_taskbar(true)
        .visible(false)
        .focused(false)
        .focusable(false)
        // Spark owns the list: on Windows it stays above Spark, hides when Spark is minimized and is
        // covered together with it. (It is an extension of Spark, never a window of its own.)
        .parent(&window)?
        .content_protected(settings.hide_spark && can_hide)
        .data_directory(webview_dir)
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished)
                && LIST_SHOWN_MS.load(Ordering::Relaxed) == 0
            {
                let _ = webview.hide();
            }
        })
        .build()?;
    let _ = list.hide();
    let shared: SharedState = Arc::new(Mutex::new(db_window_state));
    let saved = *shared.lock().expect("window state lock");
    restore_spark(&window, &saved);
    {
        let shared = shared.clone();
        let app_handle = app.clone();
        let areas_window = window.clone();
        window.on_window_event(move |event| {
            if matches!(event, WindowEvent::Moved(_) | WindowEvent::Resized(_)) {
                follow_list(&app_handle);
            }
            if let WindowEvent::Resized(size) = event
                && size.width > 0
                && size.height > 0
                && !areas_window.is_minimized().unwrap_or(false)
                && !is_auto_size(size.width, size.height)
            {
                let size = Size {
                    width: size.width,
                    height: size.height,
                };
                remember(&shared, &app_handle, |state| state.spark_size = Some(size));
            }
            if let WindowEvent::Moved(pos) = event
                && reachable(
                    pos.x,
                    pos.y,
                    SPARK_WIDTH as u32,
                    &monitor_areas(&areas_window),
                )
            {
                let pos = Pos { x: pos.x, y: pos.y };
                remember(&shared, &app_handle, |state| state.spark = Some(pos));
            }
        });
    }

    // Spark always comes up in front when TinkerBell starts, whatever the pin or hide settings say.
    // (The morning brief follows a moment later.)
    {
        let _ = window.unminimize();
        let _ = window.show();
        if !settings.spark_pinned {
            let _ = window.set_always_on_top(true);
        }
        let _ = window.set_focus();
        if !settings.spark_pinned {
            let _ = window.set_always_on_top(false);
        }
    }

    // The main window is built once, hidden. Closing it only hides it, so it
    // reopens instantly and keeps its state.
    let main_window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("main.html".into()))
        .title(concat!("TinkerBell ", env!("CARGO_PKG_VERSION")))
        .inner_size(960.0, 640.0)
        .min_inner_size(640.0, 420.0)
        .decorations(false)
        .visible(false)
        .content_protected(settings.hide_main && can_hide)
        .data_directory(dir.join("data").join("webview"))
        .disable_drag_drop_handler()
        .build()?;
    #[cfg(target_os = "linux")]
    main_window.with_webview(|webview| {
        use webkit2gtk::{SettingsExt, WebViewExt};
        if let Some(settings) = webview.inner().settings() {
            settings.set_enable_media_stream(true);
        }
    })?;
    restore_main(&main_window, &saved);
    let hide_target = main_window.clone();
    let main_shared = shared.clone();
    main_window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            let _ = hide_target.eval("window.__tbQuit?.()");
        }
        WindowEvent::Focused(true) => {
            let app = hide_target.app_handle().clone();
            tauri::async_runtime::spawn_blocking(move || {
                let _ = wifi::wifi_sync(app);
            });
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => {
            track_main(&hide_target, &main_shared);
        }
        _ => {}
    });
    // First start on an empty database: a small welcome popup, centered, on top.
    // Closing it any other way than its button shows it again next start.
    if welcome_pending {
        build_welcome(app, &dir, false)?;
    }
    build_tray(app)?;

    backup_today(&app.state::<AppState>());
    watch_drop_folder(app.clone());
    Ok(())
}

fn main() {
    #[cfg(target_os = "macos")]
    if let Err(error) = portable::data_root().and_then(|dir| {
        std::fs::create_dir_all(&dir)?;
        let probe = dir.join(format!(".tinkerbell-write-probe-{}", std::process::id()));
        let file = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&probe)?;
        drop(file);
        std::fs::remove_file(probe)
    }) {
        rfd::MessageDialog::new()
            .set_title("Move TinkerBell before starting")
            .set_description(format!(
                "{error}\nChoose a writable folder and keep TinkerBell Data beside the app."
            ))
            .set_level(rfd::MessageLevel::Error)
            .show();
        std::process::exit(1);
    }
    #[cfg(target_os = "linux")]
    if let Err(error) = portable::normalize_appimage_launch() {
        eprintln!("TinkerBell could not start: {error}");
        std::process::exit(1);
    }
    if let Ok(day) = env!("TB_BUILD_DAY").parse::<i64>()
        && day > 0
    {
        tinkerbell_core::update::set_build_day(day);
    }
    if let Ok(dir) = exe_dir() {
        std::panic::set_hook(Box::new(move |info| log(&dir, &format!("panic: {info}"))));
    }
    tauri::Builder::default()
        .manage(Pending(Mutex::new(None)))
        .manage(attachments::Files::default())
        // Must be first: a second start brings the running app to front.
        .plugin(tauri_plugin_single_instance::init(|app, args, cwd| {
            if let Some(other) = other_copy(&args, &cwd) {
                tell_other_copy(&other);
            }
            if app.try_state::<AppState>().is_some() {
                if portable::wants_spark(&args) {
                    summon(app);
                } else {
                    show_main(app);
                }
            } else if let Some(w) = app.get_webview_window(UNLOCK) {
                // V2: still locked.
                let _ = w.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        summon(app);
                    }
                })
                .build(),
        )
        .manage(wifi::Runtime::default())
        .invoke_handler(tauri::generate_handler![
            wifi::wifi_status,
            wifi::wifi_enable,
            wifi::wifi_pair,
            wifi::wifi_pair_cancel,
            wifi::wifi_sync,
            attachments::attachment_files,
            attachments::attachment_upload_start,
            attachments::attachment_upload_chunk,
            attachments::attachment_upload_finish,
            attachments::attachment_upload_cancel,
            attachments::attachment_preview,
            attachments::attachment_open,
            attachments::attachment_close,
            status,
            release_focus,
            open_url,
            api,
            export_csv,
            add_to_calendar,
            set_autostart,
            set_theme,
            set_hotkey,
            last_backup,
            database_info,
            database_show_folder,
            database_open,
            database_create,
            database_move,
            unlock_start,
            protection_info,
            protect_database,
            change_protection,
            unprotect_database,
            remove_plain_backups,
            set_hide_from_capture,
            set_spark_pinned,
            open_main,
            hand_over,
            minimize_window,
            toggle_maximize,
            close_window,
            close_welcome,
            show_welcome,
            welcome_fly,
            set_spark_height,
            spark_first_width,
            list_show,
            list_place,
            list_pick,
            list_close,
            list_keep_open
        ])
        .setup(setup)
        .run(tauri::generate_context!())
        .expect("error while running TinkerBell");
}
