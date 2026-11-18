#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! TinkerBell app shell. Spark (the capture bar) and the generic `api` command.

mod focus;

use std::path::PathBuf;
use std::sync::Mutex;

use serde::Serialize;
use serde_json::Value;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, State, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use tinkerbell_core::Db;
use tinkerbell_core::settings::Settings;

/// Window label of Spark, the capture bar.
const SPARK: &str = "bar";
/// Window label of the main window.
const MAIN: &str = "main";
/// Spark's size in logical pixels.
const SPARK_WIDTH: f64 = 640.0;
const SPARK_HEIGHT: f64 = 196.0;

#[derive(Serialize, Clone)]
struct Status {
    hotkey: String,
    hotkey_ok: bool,
    hide_from_capture: bool,
    autostart: bool,
    note: Option<String>,
}

struct AppState {
    status: Mutex<Status>,
    db: Mutex<Db>,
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
fn api(state: State<AppState>, name: String, args: Value) -> Result<Value, String> {
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    tinkerbell_core::api::dispatch(&db, &name, args).map_err(|e| e.to_string())
}

/// Write all entries as CSV into the `export` folder next to the exe.
/// Returns the file path, for the UI to show.
#[tauri::command]
fn export_csv(state: State<AppState>) -> Result<String, String> {
    let db = state
        .db
        .lock()
        .map_err(|_| "database lock poisoned".to_string())?;
    db.export_csv_file(&state.dir.join("export"))
        .map(|p| p.display().to_string())
        .map_err(|e| e.to_string())
}

/// Daily backup; the first call of a day makes the file, later calls only
/// look. A failure goes to the log and never stops the app.
fn backup_today(state: &AppState) {
    let Ok(db) = state.db.lock() else { return };
    let dir = state.dir.join("data").join("backups");
    if let Err(e) = tinkerbell_core::safety::daily_backup(&db, &dir) {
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
fn apply_autostart(_enabled: bool) -> Result<(), String> {
    Ok(())
}

/// Switch autostart on or off: registry entry and settings file together.
#[tauri::command]
fn set_autostart(state: State<AppState>, enabled: bool) -> Result<bool, String> {
    apply_autostart(enabled)?;
    Settings::set_key(&state.dir, "autostart", toml::Value::Boolean(enabled))
        .map_err(|e| e.to_string())?;
    state.status.lock().map_err(|_| "status lock")?.autostart = enabled;
    Ok(enabled)
}

/// Startup failed before any window exists: log it and tell the user.
fn fatal(dir: &std::path::Path, message: &str) {
    log(dir, message);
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

/// Checks the drop folder every minute and tells the windows what came in.
fn watch_drop_folder(app: AppHandle) {
    std::thread::spawn(move || {
        loop {
            std::thread::sleep(DROP_EVERY);
            let state = app.state::<AppState>();
            backup_today(&state);
            let report = match state.db.lock() {
                Ok(db) => db.import_drop_folder(&state.dir.join(DROP_FOLDER)),
                Err(_) => return,
            };
            if let Ok(r) = report
                && r.files > 0
            {
                let _ = app.emit("tinkerbell-imported", r);
            }
        }
    });
}

/// Give focus back to the window that was in front before Spark.
#[tauri::command]
fn release_focus() {
    focus::restore();
}

/// Show the main window and give it keyboard focus.
fn show_main(app: &AppHandle) {
    if let Some(window) = app.get_webview_window(MAIN) {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Open the main window (the Main chip on Spark).
#[tauri::command]
fn open_main(app: AppHandle) {
    show_main(&app);
}

/// Tray icon: click opens the main window; the menu has Open and Quit.
fn build_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let open = MenuItem::with_id(app, "open", "Open TinkerBell", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &quit])?;
    let mut tray = TrayIconBuilder::new()
        .tooltip("TinkerBell")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_main(app),
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_main(tray.app_handle());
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
    if let Some(window) = app.get_webview_window(SPARK) {
        focus::remember();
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
    let exe = std::env::current_exe()?;
    let dir = exe
        .parent()
        .ok_or_else(|| anyhow::anyhow!("the exe has no folder"))?;
    Ok(dir.to_path_buf())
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

fn setup(app: &mut tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    unblock_self();
    let dir = exe_dir()?;
    let mut notes = Vec::new();

    let (settings, settings_note) = Settings::load_or_recover(&dir);
    if let Some(n) = settings_note {
        log(&dir, &n);
        notes.push(n);
    }

    // WebView2 keeps its profile inside the exe's folder, never in AppData.
    let webview_dir = dir.join("data").join("webview");
    std::fs::create_dir_all(&webview_dir)?;

    let data_dir = dir.join("data");
    std::fs::create_dir_all(&data_dir)?;
    let mut db = match Db::open(&data_dir.join("tinkerbell.db")) {
        Ok(db) => db,
        Err(e) => {
            fatal(
                &dir,
                &format!("TinkerBell could not open its database. Your data was not changed. {e}"),
            );
            return Err(e.into());
        }
    };
    if db.is_read_only() {
        let n = "This database is newer than this TinkerBell. Read-only: please update TinkerBell.";
        log(&dir, n);
        notes.push(n.to_string());
    }
    db.set_rules(settings.rules());
    std::fs::create_dir_all(dir.join(DROP_FOLDER))?;
    // Keeps the Run entry pointing at the current exe, also after a move.
    // A locked-down laptop may refuse the registry: only complain when the user asked for autostart.
    if let Err(e) = apply_autostart(settings.autostart) {
        log(&dir, &format!("autostart: {e}"));
        if settings.autostart {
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

    let window = WebviewWindowBuilder::new(app, SPARK, WebviewUrl::App("bar.html".into()))
        .title("TinkerBell Spark")
        .inner_size(SPARK_WIDTH, SPARK_HEIGHT)
        .resizable(false)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .content_protected(settings.hide_from_capture)
        .data_directory(webview_dir)
        // Files dropped on the window reach the page, not the shell.
        .disable_drag_drop_handler()
        .build()?;
    place_at_bottom(&window);

    // The main window is built once, hidden. Closing it only hides it, so it
    // reopens instantly and keeps its state.
    let main_window = WebviewWindowBuilder::new(app, MAIN, WebviewUrl::App("main.html".into()))
        .title("TinkerBell")
        .inner_size(960.0, 640.0)
        .min_inner_size(640.0, 420.0)
        .visible(false)
        .content_protected(settings.hide_from_capture)
        .data_directory(dir.join("data").join("webview"))
        .disable_drag_drop_handler()
        .build()?;
    let hide_target = main_window.clone();
    main_window.on_window_event(move |event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = hide_target.hide();
        }
    });
    build_tray(app)?;

    app.manage(AppState {
        status: Mutex::new(Status {
            hotkey: settings.hotkey.replace("Super", "Win"),
            hotkey_ok,
            hide_from_capture: settings.hide_from_capture,
            autostart: settings.autostart,
            note: (!notes.is_empty()).then(|| notes.join(" ")),
        }),
        db: Mutex::new(db),
        dir,
    });
    backup_today(&app.state::<AppState>());
    watch_drop_folder(app.handle().clone());
    Ok(())
}

fn main() {
    if let Ok(dir) = exe_dir() {
        std::panic::set_hook(Box::new(move |info| log(&dir, &format!("panic: {info}"))));
    }
    tauri::Builder::default()
        // Must be first: a second start brings the running app to front.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main(app);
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
        .invoke_handler(tauri::generate_handler![
            status,
            release_focus,
            api,
            export_csv,
            set_autostart,
            open_main
        ])
        .setup(setup)
        .run(tauri::generate_context!())
        .expect("error while running TinkerBell");
}
