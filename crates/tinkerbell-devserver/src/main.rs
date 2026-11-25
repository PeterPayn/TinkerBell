//! Dev server for tests and screenshots.
//!
//! Serves `ui/dist` and the same commands as the Tauri exe (`POST /api/<name>`),
//! on a fresh temp data folder seeded from `seed.json`, with a settable clock.
//! Same input gives the same screenshot. Not part of the shipped app.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};
use serde::Deserialize;
use serde_json::{Value, json};
use time::OffsetDateTime;
use time::format_description::well_known::Rfc3339;
use tinkerbell_core::Db;
use tinkerbell_core::api::dispatch;
use tinkerbell_core::entry::{EntryPatch, Status};
use tinkerbell_core::folder::FolderKind;
use tiny_http::{Header, Method, Request, Response, Server};

const SEED: &str = include_str!("../seed.json");
const DAY: i64 = 86_400;

#[derive(Deserialize)]
struct Seed {
    tags: Vec<SeedTag>,
    entries: Vec<SeedEntry>,
    #[serde(default)]
    folders: Vec<SeedFolder>,
}

/// A sidebar folder with the names of the tags or persons filed in it.
#[derive(Deserialize)]
struct SeedFolder {
    kind: FolderKind,
    name: String,
    members: Vec<String>,
}

#[derive(Deserialize)]
struct SeedTag {
    name: String,
    #[serde(default)]
    pinned: bool,
}

#[derive(Deserialize)]
struct SeedEntry {
    text: String,
    #[serde(default)]
    tags: Vec<String>,
    #[serde(default)]
    persons: Vec<String>,
    status: Option<Status>,
    handed_to: Option<String>,
    #[serde(default)]
    description: String,
    follow_up_days: Option<i64>,
    #[serde(default)]
    private: bool,
    #[serde(default = "yes")]
    inbox: bool,
    #[serde(default)]
    important: bool,
    #[serde(default)]
    age_days: i64,
}

fn yes() -> bool {
    true
}

/// Fill a fresh database. Entries are created `age_days` in the past; the
/// clock ends at `now`.
fn seed(db: &mut Db, text: &str, now: i64) -> Result<()> {
    let seed: Seed = serde_json::from_str(text).context("seed file")?;
    let mut tag_ids: HashMap<String, i64> = HashMap::new();
    db.set_clock(move || now);
    for t in &seed.tags {
        let id = db.create_tag(&t.name)?;
        if t.pinned {
            db.set_tag_pinned(id, true)?;
        }
        tag_ids.insert(t.name.clone(), id);
    }
    for e in &seed.entries {
        let created = now - e.age_days * DAY;
        db.set_clock(move || created);
        let id = db.create_entry(&e.text, "seed")?;
        for name in &e.tags {
            let tag = *tag_ids
                .get(name)
                .with_context(|| format!("unknown tag {name}"))?;
            db.attach_tag(id, tag)?;
        }
        for name in &e.persons {
            let person = db.find_or_create_person(name)?;
            db.attach_person(id, person.id)?;
        }
        db.update_entry(
            id,
            &EntryPatch {
                description: Some(e.description.clone()),
                handed_to: e.handed_to.clone().map(Some),
                follow_up_at: e.follow_up_days.map(|d| Some(now + d * DAY)),
                private: Some(e.private),
                inbox: Some(e.inbox),
                important: Some(e.important),
                ..Default::default()
            },
        )?;
        if let Some(status) = e.status {
            db.set_status(id, status)?;
        }
    }
    for f in &seed.folders {
        let folder = db.create_folder(f.kind, &f.name)?;
        for name in &f.members {
            match f.kind {
                FolderKind::Tag => {
                    let tag = *tag_ids
                        .get(name)
                        .with_context(|| format!("unknown tag {name}"))?;
                    db.set_tag_folder(tag, Some(folder))?;
                }
                FolderKind::Person => {
                    let person = db.find_or_create_person(name)?;
                    db.set_person_folder(person.id, Some(folder))?;
                }
            }
        }
    }
    db.set_clock(move || now);
    Ok(())
}

struct Options {
    port: u16,
    dist: PathBuf,
    now: i64,
    data: PathBuf,
    seed: Option<PathBuf>,
}

fn parse_args() -> Result<Options> {
    let mut o = Options {
        port: 8780,
        dist: PathBuf::from("ui/dist"),
        now: OffsetDateTime::now_utc().unix_timestamp(),
        data: std::env::temp_dir().join(format!("tinkerbell-dev-{}", std::process::id())),
        seed: None,
    };
    let mut args = std::env::args().skip(1);
    while let Some(flag) = args.next() {
        let mut value = || args.next().with_context(|| format!("{flag} needs a value"));
        match flag.as_str() {
            "--port" => o.port = value()?.parse().context("--port")?,
            "--dist" => o.dist = PathBuf::from(value()?),
            "--data" => o.data = PathBuf::from(value()?),
            "--seed" => o.seed = Some(PathBuf::from(value()?)),
            "--now" => {
                o.now = OffsetDateTime::parse(&value()?, &Rfc3339)
                    .context("--now needs a time like 2026-01-15T09:00:00Z")?
                    .unix_timestamp()
            }
            other => bail!(
                "unknown option {other}\nusage: tinkerbell-devserver [--port N] [--dist DIR] [--now RFC3339] [--data DIR] [--seed FILE]"
            ),
        }
    }
    Ok(o)
}

fn mime(path: &Path) -> &'static str {
    match path.extension().and_then(|e| e.to_str()) {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") => "application/json",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        _ => "application/octet-stream",
    }
}

fn header(name: &str, value: &str) -> Header {
    Header::from_bytes(name, value).expect("static header")
}

fn json_response(status: u16, body: &Value) -> Response<std::io::Cursor<Vec<u8>>> {
    Response::from_string(body.to_string())
        .with_status_code(status)
        .with_header(header("Content-Type", "application/json"))
}

/// Commands that only exist in the real shell. The dev server answers them
/// with fixed values so the UI runs unchanged.
fn shell_command(name: &str, args: &Value) -> Option<Value> {
    match name {
        "status" => Some(json!({
            "hotkey": "Win+Y", "hotkey_ok": true,
            "hide_spark": false, "hide_main": false, "spark_pinned": true, "capture_supported": true, "theme": "dark", "autostart": false, "note": null
        })),
        "release_focus" | "open_main" | "hand_over" | "minimize_window" | "toggle_maximize"
        | "close_window" | "set_spark_height" => Some(Value::Null),
        "set_autostart" => Some(json!(false)),
        "set_theme" => Some(args.get("theme").cloned().unwrap_or(json!("dark"))),
        "set_hotkey" => Some(args.get("hotkey").cloned().unwrap_or(json!("Win+Y"))),
        "last_backup" => Some(Value::Null),
        "database_info" | "database_open" | "database_create" | "database_move" => {
            let info = json!({"path": "data/tinkerbell.db (dev server)", "default": true, "read_only": false});
            Some(if name == "database_info" {
                info
            } else {
                json!({"changed": false, "info": info})
            })
        }
        "database_show_folder" | "add_to_calendar" => Some(Value::Null),
        "set_spark_pinned" => Some(args.get("pinned").cloned().unwrap_or(json!(true))),
        "set_hide_from_capture" => Some(args.get("hidden").cloned().unwrap_or(json!(false))),
        _ => None,
    }
}

fn handle_api(
    db: &Db,
    data: &Path,
    name: &str,
    request: &mut Request,
) -> Response<std::io::Cursor<Vec<u8>>> {
    // The real shell writes next to the exe; here it is the data folder.
    if name == "export_csv" {
        return match db.export_csv_file(&data.join("export")) {
            Ok(path) => json_response(200, &json!(path.display().to_string())),
            Err(e) => json_response(400, &json!({ "error": e.to_string() })),
        };
    }
    let mut body = String::new();
    let _ = request.as_reader().read_to_string(&mut body);
    let args = if body.trim().is_empty() {
        Value::Null
    } else {
        match serde_json::from_str(&body) {
            Ok(v) => v,
            Err(e) => return json_response(400, &json!({ "error": e.to_string() })),
        }
    };
    if let Some(v) = shell_command(name, &args) {
        return json_response(200, &v);
    }
    match dispatch(db, name, args) {
        Ok(v) => json_response(200, &v),
        Err(e) => json_response(
            400,
            &json!({ "error": e.to_string(), "code": e.code() }),
        ),
    }
}

fn serve_file(dist: &Path, url_path: &str) -> Response<std::io::Cursor<Vec<u8>>> {
    let rel = url_path.trim_start_matches('/');
    let rel = if rel.is_empty() { "bar.html" } else { rel };
    // Only plain names: no "..", no absolute parts.
    let clean = Path::new(rel)
        .components()
        .all(|c| matches!(c, std::path::Component::Normal(_)));
    let file = dist.join(rel);
    match (clean, fs::read(&file)) {
        (true, Ok(bytes)) => Response::from_data(bytes)
            .with_header(header("Content-Type", mime(&file)))
            .with_header(header("Cache-Control", "no-store")),
        _ => Response::from_string("not found").with_status_code(404),
    }
}

fn main() -> Result<()> {
    let o = parse_args()?;
    let _ = fs::remove_dir_all(&o.data);
    fs::create_dir_all(&o.data)?;
    let mut db = Db::open(&o.data.join("tinkerbell.db"))?;
    match &o.seed {
        Some(file) => seed(
            &mut db,
            &fs::read_to_string(file).context("--seed file")?,
            o.now,
        )?,
        None => seed(&mut db, SEED, o.now)?,
    }

    let server = Server::http(("127.0.0.1", o.port))
        .map_err(|e| anyhow::anyhow!("cannot listen on port {}: {e}", o.port))?;
    println!(
        "tinkerbell-devserver on http://127.0.0.1:{} (data {}, now {})",
        o.port,
        o.data.display(),
        o.now
    );
    for mut request in server.incoming_requests() {
        let url = request.url().split('?').next().unwrap_or("/").to_string();
        let response = match (request.method(), url.strip_prefix("/api/")) {
            (Method::Post, Some(name)) => handle_api(&db, &o.data, name, &mut request),
            (Method::Get, _) => serve_file(&o.dist, &url),
            _ => Response::from_string("method not allowed").with_status_code(405),
        };
        let _ = request.respond(response);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seed_loads_and_is_repeatable() {
        let now = 1_768_467_600; // 2026-01-15T09:00:00Z
        let mut db = Db::open_in_memory().unwrap();
        seed(&mut db, SEED, now).unwrap();
        let all = db.list_entries(None).unwrap();
        assert_eq!(all.len(), 8); // the ninth ("dropped" in the seed) is in Deleted
        assert_eq!(db.deleted_entries().unwrap().len(), 1);
        assert_eq!(db.now(), now);
        let overdue = all
            .iter()
            .filter(|e| e.follow_up_at.is_some_and(|t| t < now))
            .count();
        assert_eq!(overdue, 1);
        assert_eq!(db.list_tags().unwrap().len(), 6); // 5 seeded plus ToPhone (migration 019)
        let inbox = all.iter().filter(|e| e.inbox).count();
        assert_eq!(inbox, 1);
    }

    #[test]
    fn dispatch_through_the_server_path() {
        let mut db = Db::open_in_memory().unwrap();
        seed(&mut db, SEED, 1_768_467_600).unwrap();
        let v = dispatch(&db, "list_entries", Value::Null).unwrap();
        assert_eq!(v.as_array().unwrap().len(), 8);
    }
}
