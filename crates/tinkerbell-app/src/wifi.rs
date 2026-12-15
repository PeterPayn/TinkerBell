//! Local listener lifetime belongs to the shell. The core authenticates every request under the
//! database lock. Switching databases invalidates the listener before it can process another frame.
use crate::{AppState, ENTRIES_CHANGED};
use serde::Serialize;
use std::sync::{Mutex, atomic::Ordering};
use tauri::{AppHandle, Emitter, Manager};

#[derive(Default)]
pub struct Runtime(Mutex<Option<Running>>);
struct Running {
    host: tinkerbell_wifi::Host,
    generation: u64,
}
#[derive(Serialize)]
pub struct Status {
    enabled: bool,
    addresses: Vec<String>,
    paired: Vec<tinkerbell_core::sync::SyncPeer>,
}

pub fn ensure(app: &AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let runtime = app.state::<Runtime>();
    let mut slot = runtime.0.lock().map_err(|_| "Wi-Fi lock failed.")?;
    let generation = state.generation.load(Ordering::SeqCst);
    let db = state.db.lock().map_err(|_| "Database lock failed.")?;
    let config = db.wifi_config().map_err(|e| e.to_string())?;
    if slot.as_ref().is_some_and(|h| h.generation != generation) || !config.enabled {
        slot.take();
    }
    if !config.enabled || slot.is_some() {
        return Ok(());
    }
    let me = db.sync_device_id().map_err(|e| e.to_string())?;
    let name = db.sync_device_name().map_err(|e| e.to_string())?;
    db.meta_set("wifi_request", &tinkerbell_core::attachment::new_token())
        .map_err(|e| e.to_string())?;
    drop(db);
    let active_app = app.clone();
    let handle_app = app.clone();
    let host = tinkerbell_wifi::Host::start(
        &me,
        &name,
        move || {
            active_app
                .state::<AppState>()
                .generation
                .load(Ordering::SeqCst)
                == generation
        },
        move |frame| {
            let state = handle_app.state::<AppState>();
            let db = state.db.lock().map_err(|_| "Database lock failed.")?;
            if state.generation.load(Ordering::SeqCst) != generation {
                return Err("Database changed.".into());
            }
            let (response, changed) = db
                .wifi_receive_changed(frame, &state.dir.join("data"))
                .map_err(|e| e.to_string())?;
            drop(db);
            if changed {
                let _ = handle_app.emit(ENTRIES_CHANGED, ());
            }
            Ok(response)
        },
    )?;
    *slot = Some(Running { host, generation });
    Ok(())
}
#[tauri::command]
pub fn wifi_status(app: AppHandle) -> Result<Status, String> {
    ensure(&app)?;
    let state = app.state::<AppState>();
    let db = state.db.lock().map_err(|_| "Database lock failed.")?;
    let c = db.wifi_config().map_err(|e| e.to_string())?;
    let paired = c
        .peers
        .iter()
        .map(|(id, p)| {
            let (_, last_sent, last_received) = db.sync_stamps(id).map_err(|e| e.to_string())?;
            Ok(tinkerbell_core::sync::SyncPeer {
                id: id.clone(),
                name: p.name.clone(),
                last_sent,
                last_received,
            })
        })
        .collect::<Result<Vec<_>, String>>()?;
    drop(db);
    let runtime = app.state::<Runtime>();
    let host = runtime.0.lock().map_err(|_| "Wi-Fi lock failed.")?;
    Ok(Status {
        enabled: c.enabled,
        addresses: host
            .as_ref()
            .map(|h| h.host.addresses.clone())
            .unwrap_or_default(),
        paired,
    })
}
#[tauri::command]
pub fn wifi_enable(app: AppHandle, on: bool) -> Result<Status, String> {
    app.state::<AppState>()
        .db
        .lock()
        .map_err(|_| "Database lock failed.")?
        .wifi_enable(on)
        .map_err(|e| e.to_string())?;
    if !on {
        let _ = std::fs::remove_dir_all(app.state::<AppState>().dir.join("data/wifi-incoming"));
    }
    ensure(&app)?;
    wifi_status(app)
}
#[tauri::command]
pub fn wifi_pair(app: AppHandle) -> Result<String, String> {
    ensure(&app)?;
    let runtime = app.state::<Runtime>();
    let host = runtime.0.lock().map_err(|_| "Wi-Fi lock failed.")?;
    let h = host.as_ref().ok_or("Turn Wi-Fi sync on first.")?;
    let state = app.state::<AppState>();
    let db = state.db.lock().map_err(|_| "Database lock failed.")?;
    let me = db.sync_device_id().map_err(|e| e.to_string())?;
    let mut addresses = h.host.addresses.clone();
    addresses.push(format!(
        "http://tinkerbell-{}.local:{}",
        &me[..me.len().min(12)],
        h.host.port
    ));
    Ok(serde_json::json!({"tinkerbell_pair":1,"device":me,"name":db.sync_device_name().map_err(|e|e.to_string())?,"secret":db.wifi_pair_code().map_err(|e|e.to_string())?,"addresses":addresses}).to_string())
}
#[tauri::command]
pub fn wifi_sync(app: AppHandle) -> Result<(), String> {
    ensure(&app)?;
    let state = app.state::<AppState>();
    let db = state.db.lock().map_err(|_| "Database lock failed.")?;
    if !db.wifi_config().map_err(|e| e.to_string())?.enabled {
        return Err("Turn Wi-Fi sync on first.".into());
    }
    db.meta_set("wifi_request", &tinkerbell_core::attachment::new_token())
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn wifi_pair_cancel(app: AppHandle) -> Result<(), String> {
    let state = app.state::<AppState>();
    let db = state.db.lock().map_err(|_| "Database lock failed.")?;
    let mut c = db.wifi_config().map_err(|e| e.to_string())?;
    c.pending = None;
    db.wifi_save(&c).map_err(|e| e.to_string())
}
