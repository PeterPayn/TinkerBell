//! PC file dialogs and OS hand-offs. Paths sent by the page are never opened.
use crate::AppState;
use std::collections::HashMap;
use std::io::Write;
use std::path::PathBuf;
use std::sync::Mutex;
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager, State};
use tinkerbell_core::attachment::{self, Attachment};

pub struct Upload {
    id: i64,
    name: String,
    generation: u64,
    path: PathBuf,
}
#[derive(Default)]
pub struct Files {
    uploads: Mutex<HashMap<String, Upload>>,
    opened: Mutex<HashMap<String, PathBuf>>,
}
fn data(state: &AppState) -> PathBuf {
    state.dir.join("data")
}

#[tauri::command]
pub async fn attachment_files(app: AppHandle, id: i64) -> Result<Vec<Attachment>, String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    let paths = rfd::AsyncFileDialog::new()
        .set_title("Attach files to this task")
        .pick_files()
        .await;
    let Some(paths) = paths else {
        return Ok(Vec::new());
    };
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let db = state.db.lock().map_err(|_| "Database lock failed.")?;
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("The database changed. Attach the files again.".into());
        }
        let paths = paths
            .iter()
            .map(|p| p.path().to_path_buf())
            .collect::<Vec<_>>();
        let result = db
            .add_attachment_files(&data(&state), id, &paths)
            .map_err(|e| e.to_string())?;
        drop(db);
        let _ = app.emit(crate::ENTRIES_CHANGED, ());
        Ok(result)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Chunks keep pasted images and dragged files out of a single huge IPC/JS allocation.
#[tauri::command]
pub fn attachment_upload_start(
    state: State<AppState>,
    files: State<Files>,
    id: i64,
    name: String,
) -> Result<String, String> {
    let db = state.db.lock().map_err(|_| "Database lock failed.")?;
    db.get_entry(id).map_err(|e| e.to_string())?;
    let generation = state.generation.load(Ordering::SeqCst);
    let token = attachment::new_token();
    let dir = data(&state).join("tmp").join(&token);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let path = dir.join("upload");
    let mut options = std::fs::OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options.open(&path).map_err(|e| e.to_string())?;
    files
        .uploads
        .lock()
        .map_err(|_| "File lock failed.")?
        .insert(
            token.clone(),
            Upload {
                id,
                name,
                generation,
                path,
            },
        );
    Ok(token)
}
#[tauri::command]
pub async fn attachment_upload_chunk(
    app: AppHandle,
    token: String,
    offset: u64,
    bytes: Vec<u8>,
) -> Result<(), String> {
    if bytes.len() > 256 * 1024 {
        return Err("This file chunk is too large.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let files = app.state::<Files>();
        let uploads = files.uploads.lock().map_err(|_| "File lock failed.")?;
        let upload = uploads
            .get(&token)
            .ok_or("The file upload expired. Try again.")?;
        let mut out = std::fs::OpenOptions::new()
            .append(true)
            .open(&upload.path)
            .map_err(|e| e.to_string())?;
        if out.metadata().map_err(|e| e.to_string())?.len() != offset {
            return Err("The file transfer was interrupted. Try again.".into());
        }
        out.write_all(&bytes).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn attachment_upload_finish(app: AppHandle, token: String) -> Result<Attachment, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let files = app.state::<Files>();
        let u = files
            .uploads
            .lock()
            .map_err(|_| "File lock failed.")?
            .remove(&token)
            .ok_or("The file upload expired.")?;
        let result = (|| {
            let state = app.state::<AppState>();
            let db = state.db.lock().map_err(|_| "Database lock failed.")?;
            if state.generation.load(Ordering::SeqCst) != u.generation {
                return Err("The database changed. Attach the file again.".into());
            }
            let a = db
                .add_attachment(
                    &data(&state),
                    u.id,
                    &u.name,
                    attachment::media_type(&u.name),
                    std::fs::File::open(&u.path).map_err(|e| e.to_string())?,
                )
                .map_err(|e| e.to_string())?;
            drop(db);
            let _ = app.emit(crate::ENTRIES_CHANGED, ());
            Ok(a)
        })();
        if let Some(dir) = u.path.parent() {
            let _ = std::fs::remove_dir_all(dir);
        }
        result
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn attachment_upload_cancel(files: State<Files>, token: String) -> Result<(), String> {
    if let Some(u) = files
        .uploads
        .lock()
        .map_err(|_| "File lock failed.")?
        .remove(&token)
    {
        if let Some(dir) = u.path.parent() {
            let _ = std::fs::remove_dir_all(dir);
        }
    }
    Ok(())
}
#[tauri::command]
pub async fn attachment_preview(app: AppHandle, uid: String) -> Result<Vec<u8>, String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let db = state.db.lock().map_err(|_| "Database lock failed.")?;
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("The database changed.".into());
        }
        db.attachment_preview(&data(&state), &uid)
            .map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn attachment_open(
    app: AppHandle,
    uid: String,
    action: String,
) -> Result<String, String> {
    let generation = app.state::<AppState>().generation.load(Ordering::SeqCst);
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let db = state.db.lock().map_err(|_| "Database lock failed.")?;
        if state.generation.load(Ordering::SeqCst) != generation {
            return Err("The database changed.".into());
        }
        let path = db
            .materialize_attachment(&data(&state), &uid)
            .map_err(|e| e.to_string())?;
        let launch = launch(&path, &action);
        if let Err(e) = launch {
            if let Some(dir) = path.parent() {
                let _ = std::fs::remove_dir_all(dir);
            }
            return Err(e);
        }
        let token = attachment::new_token();
        app.state::<Files>()
            .opened
            .lock()
            .map_err(|_| "File lock failed.")?
            .insert(token.clone(), path);
        Ok(token)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub fn attachment_close(files: State<Files>, token: String) -> Result<(), String> {
    let mut opened = files.opened.lock().map_err(|_| "File lock failed.")?;
    if let Some(path) = opened.get(&token) {
        // Keep the handle if Windows reports that the external app still has it open.
        if let Some(dir) = path.parent() {
            std::fs::remove_dir_all(dir)
                .map_err(|_| "Close the file in the other app, then try Done again.")?;
        }
        opened.remove(&token);
    }
    Ok(())
}
fn launch(path: &std::path::Path, action: &str) -> Result<(), String> {
    use std::process::Command;
    let mut c;
    #[cfg(windows)]
    {
        c = match action {
            "open" => {
                let mut c = Command::new("explorer");
                c.arg(path);
                c
            }
            "open_with" => {
                let mut c = Command::new("rundll32.exe");
                c.arg("shell32.dll,OpenAs_RunDLL").arg(path);
                c
            }
            // File Explorer owns the installed apps' Share extensions and their permission flow.
            "share" => {
                let mut c = Command::new("explorer");
                c.arg(format!("/select,{}", path.display()));
                c
            }
            _ => return Err("Unknown file action.".into()),
        };
    }
    #[cfg(not(windows))]
    {
        c = match action {
            "open" => {
                let mut c = Command::new(if cfg!(target_os = "macos") {
                    "open"
                } else {
                    "xdg-open"
                });
                c.arg(path);
                c
            }
            "open_with" | "share" => {
                let mut c = Command::new(if cfg!(target_os = "macos") {
                    "open"
                } else {
                    "xdg-open"
                });
                c.arg(path.parent().ok_or("File folder missing.")?);
                c
            }
            _ => return Err("Unknown file action.".into()),
        };
    }
    c.spawn().map_err(|e| e.to_string())?;
    Ok(())
}
