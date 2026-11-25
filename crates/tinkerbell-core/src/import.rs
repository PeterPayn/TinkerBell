//! Import and export (text, CSV, drop folder).
//!
//! Every imported line or row is remembered in `import_item` under its file
//! name plus its normalized text, so running the same file twice adds nothing
//! (also when the entry was deleted since), while a new file may repeat a line.
//! CSV times are ISO 8601 with an offset (`2026-11-20T09:00:00+01:00`); a time
//! without one is read as local time (`Db::local_offset`).

use std::path::{Path, PathBuf};
use std::time::Duration;

use rusqlite::params;
use serde::Serialize;

use crate::db::{Db, DbError, Result};
use crate::entry::{EntryPatch, Status};
use crate::system::{SystemWord, system_word};

/// `source` of imported entries and of their `import_item` rows.
const SOURCE: &str = "import";
/// CSV separator on export. German Excel opens `;` files without a wizard.
/// Import detects `;`, `,` and tab by itself.
const EXPORT_SEPARATOR: u8 = b';';
/// A drop file younger than this may still be copied in: wait.
const SETTLE: Duration = Duration::from_secs(2);

/// What one import did.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
#[derive(ts_rs::TS)]
pub struct ImportReport {
    /// New entries.
    pub added: u32,
    /// Lines or rows already imported before.
    pub skipped: u32,
    /// Rows that could not be read (no text, unknown status, bad date).
    pub failed: u32,
}

impl ImportReport {
    fn add(&mut self, other: ImportReport) {
        self.added += other.added;
        self.skipped += other.skipped;
        self.failed += other.failed;
    }
}

/// What one pass over the drop folder did.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct DropReport {
    pub files: u32,
    #[serde(flatten)]
    pub items: ImportReport,
    /// Files that could not be read at all (moved to `failed`).
    pub failed_files: u32,
}

#[derive(Default)]
struct Item {
    text: String,
    description: String,
    tags: Vec<String>,
    persons: Vec<String>,
    status: Option<Status>,
    created_at: Option<i64>,
    private: bool,
    raw: String,
}

fn normalize(text: &str) -> String {
    text.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn parse_status(s: &str) -> Option<Option<Status>> {
    match s.trim().to_lowercase().as_str() {
        "" => Some(None),
        "open" => Some(Some(Status::Open)),
        "waiting" => Some(Some(Status::Waiting)),
        "done" => Some(Some(Status::Done)),
        "dropped" => Some(Some(Status::Dropped)),
        _ => None,
    }
}

fn truthy(s: &str) -> bool {
    matches!(
        s.trim().to_lowercase().as_str(),
        "1" | "true" | "yes" | "ja" | "x"
    )
}

// Days since 1970-01-01 <-> calendar date (proleptic Gregorian).
fn days_from_civil(y: i64, m: i64, d: i64) -> i64 {
    let y = if m <= 2 { y - 1 } else { y };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn civil_from_days(z: i64) -> (i64, i64, i64) {
    let z = z + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (
        if m <= 2 {
            yoe + era * 400 + 1
        } else {
            yoe + era * 400
        },
        m,
        d,
    )
}

/// `2026-11-18T16:58:00Z` (UTC).
fn format_time(secs: i64, offset: i32) -> String {
    let local = secs + i64::from(offset);
    let (y, m, d) = civil_from_days(local.div_euclid(86_400));
    let t = local.rem_euclid(86_400);
    let sign = if offset < 0 { '-' } else { '+' };
    let off = offset.unsigned_abs();
    format!(
        "{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}{sign}{:02}:{:02}",
        t / 3600,
        t % 3600 / 60,
        t % 60,
        off / 3600,
        off % 3600 / 60
    )
}

/// Reads Unix seconds, `YYYY-MM-DD[ T]HH:MM[:SS]` with an optional `Z` or `+HH:MM` / `-HH:MM`
/// offset, or `DD.MM.YYYY[ HH:MM[:SS]]`. A time without an offset is `local_offset` (seconds east of UTC).
fn parse_time(input: &str, local_offset: i32) -> Option<i64> {
    let s = input.trim();
    if s.is_empty() {
        return None;
    }
    if s.bytes().all(|b| b.is_ascii_digit()) {
        return s.parse().ok();
    }
    let (date, time) = match s.split_once(['T', ' ']) {
        Some((d, t)) => (d, t.trim()),
        None => (s, ""),
    };
    // Offset: `Z`, or a sign after the time (the date's own dashes are already split off).
    let (time, offset) = if let Some(t) = time.strip_suffix('Z') {
        (t, 0)
    } else if let Some(i) = time.rfind(['+', '-']) {
        let (t, o) = time.split_at(i);
        let sign = if o.starts_with('-') { -1 } else { 1 };
        let digits: String = o[1..].chars().filter(|c| *c != ':').collect();
        let (hh, mm) = match digits.len() {
            2 => (digits.parse::<i32>().ok()?, 0),
            4 => (
                digits[..2].parse::<i32>().ok()?,
                digits[2..].parse::<i32>().ok()?,
            ),
            _ => return None,
        };
        (t, sign * (hh * 3600 + mm * 60))
    } else {
        (time, local_offset)
    };
    let nums = |part: &str, sep: char| -> Option<Vec<i64>> {
        part.split(sep).map(|n| n.trim().parse().ok()).collect()
    };
    let (y, m, d) = if date.contains('.') {
        match nums(date, '.')?[..] {
            [d, m, y] => (y, m, d),
            _ => return None,
        }
    } else {
        match nums(date, '-')?[..] {
            [y, m, d] => (y, m, d),
            _ => return None,
        }
    };
    let (h, mi, sec) = if time.is_empty() {
        (0, 0, 0)
    } else {
        match nums(time, ':')?[..] {
            [h, mi] => (h, mi, 0),
            [h, mi, s] => (h, mi, s),
            _ => return None,
        }
    };
    let ok = (1..=12).contains(&m)
        && (1..=31).contains(&d)
        && (0..24).contains(&h)
        && (0..60).contains(&mi)
        && (0..60).contains(&sec)
        && (1970..=9999).contains(&y);
    ok.then(|| days_from_civil(y, m, d) * 86_400 + h * 3600 + mi * 60 + sec - i64::from(offset))
}

fn strip_bom(s: &str) -> &str {
    s.strip_prefix('\u{feff}').unwrap_or(s)
}

impl Db {
    /// Adds one item unless the same line of the same file was imported before. `None` means duplicate.
    fn import_one(&self, file: &str, item: &Item) -> Result<Option<i64>> {
        let text = normalize(&item.text);
        if text.is_empty() {
            return Err(DbError::EmptyText);
        }
        // Idempotency key: file name plus line text. A new file may repeat a line.
        let key = format!("{file}\n{text}");
        let known: i64 = self.conn.query_row(
            "SELECT COUNT(*) FROM import_item WHERE source = ?1 AND source_key = ?2",
            params![SOURCE, key],
            |r| r.get(0),
        )?;
        if known > 0 {
            return Ok(None);
        }
        // A system word in the tags sets its flag instead of making a tag (#45).
        let (mut private, mut review, mut important) = (item.private, false, false);
        let mut tag_ids = Vec::new();
        for name in &item.tags {
            match system_word(name) {
                Some(SystemWord::Private) => private = true,
                Some(SystemWord::Review) => review = true,
                Some(SystemWord::Important) => important = true,
                // A date word in a file has no "today" to read it against: left out.
                Some(SystemWord::Due | SystemWord::Every) => {}
                None => {
                    let id = self.find_or_create_tag(name)?.id;
                    if !tag_ids.contains(&id) {
                        tag_ids.push(id);
                    }
                }
            }
        }
        let id = self.create_entry_tagged(&item.text, SOURCE, &tag_ids, private, review, None)?;
        if important {
            self.update_entry(
                id,
                &EntryPatch {
                    important: Some(true),
                    ..EntryPatch::default()
                },
            )?;
        }
        for name in &item.persons {
            let person = self.find_or_create_person(name)?;
            self.attach_person(id, person.id)?;
        }
        if !item.description.is_empty() {
            self.update_entry(
                id,
                &EntryPatch {
                    description: Some(item.description.clone()),
                    ..EntryPatch::default()
                },
            )?;
        }
        if let Some(status) = item.status {
            self.set_status(id, status)?;
        }
        if let Some(at) = item.created_at {
            self.conn.execute(
                "UPDATE entry SET created_at = ?1, modified_at = ?1 WHERE id = ?2",
                params![at, id],
            )?;
        }
        self.conn.execute(
            "INSERT INTO import_item (source, source_key, raw, imported_at, entry_id)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![SOURCE, key, item.raw, self.now(), id],
        )?;
        Ok(Some(id))
    }

    fn import_items(
        &self,
        file: &str,
        items: impl Iterator<Item = Option<Item>>,
    ) -> Result<ImportReport> {
        self.writable()?;
        let mut report = ImportReport::default();
        for item in items {
            let Some(item) = item else {
                report.failed += 1;
                continue;
            };
            match self.import_one(file, &item) {
                Ok(Some(_)) => report.added += 1,
                Ok(None) => report.skipped += 1,
                Err(DbError::EmptyText) => report.failed += 1,
                Err(e) => return Err(e),
            }
        }
        Ok(report)
    }

    /// One non-empty line = one entry.
    pub fn import_text(&self, file: &str, content: &str) -> Result<ImportReport> {
        let items = strip_bom(content)
            .lines()
            .map(str::trim)
            .filter(|l| !l.is_empty())
            .map(|l| {
                Some(Item {
                    text: l.to_string(),
                    raw: l.to_string(),
                    ..Item::default()
                })
            });
        self.import_items(file, items)
    }

    /// CSV with a header row. Columns (any order, any case): `text` (required),
    /// `description`, `tags` and `people` (each separated by `;`), `status`, `created_at`, `private`.
    /// Other columns, such as those of an export, are ignored.
    pub fn import_csv(&self, file: &str, content: &str) -> Result<ImportReport> {
        let offset = self.local_offset();
        let content = strip_bom(content);
        let first = content.lines().next().unwrap_or("");
        let delimiter = b";\t,"
            .iter()
            .copied()
            .max_by_key(|d| first.bytes().filter(|b| b == d).count())
            .unwrap_or(b',');
        let mut reader = csv::ReaderBuilder::new()
            .delimiter(delimiter)
            .flexible(true)
            .from_reader(content.as_bytes());
        let headers: Vec<String> = reader
            .headers()
            .map_err(|e| DbError::BadImport(e.to_string()))?
            .iter()
            .map(|h| h.trim().to_lowercase())
            .collect();
        let col = |name: &str| headers.iter().position(|h| h == name);
        let Some(text_col) = col("text") else {
            return Err(DbError::BadImport(
                "the CSV needs a header row with a text column".into(),
            ));
        };
        let (desc, tags, persons, status, created, private) = (
            col("description"),
            col("tags"),
            col("people"),
            col("status"),
            col("created_at"),
            col("private"),
        );
        let items = reader.records().filter_map(|rec| {
            let Ok(rec) = rec else { return Some(None) };
            if rec.iter().all(|f| f.trim().is_empty()) {
                return None;
            }
            let get = |i: Option<usize>| i.and_then(|i| rec.get(i)).unwrap_or("").trim();
            let text = rec.get(text_col).unwrap_or("").trim();
            let parsed = (|| {
                Some(Item {
                    text: text.to_string(),
                    description: get(desc).to_string(),
                    tags: get(tags)
                        .split(';')
                        .map(str::trim)
                        .filter(|t| !t.is_empty())
                        .map(str::to_string)
                        .collect(),
                    persons: get(persons)
                        .split(';')
                        .map(str::trim)
                        .filter(|t| !t.is_empty())
                        .map(str::to_string)
                        .collect(),
                    status: parse_status(get(status))?,
                    created_at: match get(created) {
                        "" => None,
                        s => Some(parse_time(s, offset)?),
                    },
                    private: truthy(get(private)),
                    raw: rec.iter().collect::<Vec<_>>().join(";"),
                })
            })();
            Some(parsed)
        });
        self.import_items(file, items)
    }

    /// Imports a file by its name: `.csv` as CSV, `.txt` and `.md` as lines.
    pub fn import_file(&self, name: &str, content: &str) -> Result<ImportReport> {
        match extension(name).as_str() {
            "csv" => self.import_csv(name, content),
            "txt" | "md" => self.import_text(name, content),
            _ => Err(DbError::BadImport(
                "only .txt and .csv files can be imported".into(),
            )),
        }
    }

    /// Imports every `.txt`, `.csv` and `.md` file in `dir` and moves it to
    /// `done` (or `failed` when it cannot be read). Files still being copied
    /// (changed in the last seconds) wait for the next pass.
    pub fn import_drop_folder(&self, dir: &Path) -> Result<DropReport> {
        self.import_drop_folder_after(dir, SETTLE)
    }

    fn import_drop_folder_after(&self, dir: &Path, settle: Duration) -> Result<DropReport> {
        self.writable()?;
        let mut report = DropReport::default();
        let Ok(read) = std::fs::read_dir(dir) else {
            return Ok(report);
        };
        let mut files: Vec<PathBuf> = read
            .filter_map(|e| e.ok().map(|e| e.path()))
            .filter(|p| p.is_file() && matches!(extension_of(p).as_str(), "txt" | "csv" | "md"))
            .collect();
        files.sort();
        for path in files {
            let settled = std::fs::metadata(&path)
                .and_then(|m| m.modified())
                .ok()
                .and_then(|t| t.elapsed().ok())
                .is_some_and(|age| age >= settle);
            if !settled {
                continue;
            }
            let name = path.file_name().and_then(|n| n.to_str()).unwrap_or("");
            let outcome = std::fs::read(&path)
                .map_err(DbError::from)
                .and_then(|bytes| self.import_file(name, &String::from_utf8_lossy(&bytes)));
            report.files += 1;
            let target = match outcome {
                Ok(r) => {
                    report.items.add(r);
                    "done"
                }
                Err(DbError::ReadOnly) => return Ok(report),
                Err(_) => {
                    report.failed_files += 1;
                    "failed"
                }
            };
            move_to(&path, &dir.join(target))?;
        }
        Ok(report)
    }

    /// All entries that are not deleted, as CSV text (UTF-8 with BOM, so Excel
    /// reads it right). Private text is included: it is your own copy.
    pub fn export_csv(&self) -> Result<String> {
        let mut writer = csv::WriterBuilder::new()
            .delimiter(EXPORT_SEPARATOR)
            .terminator(csv::Terminator::CRLF)
            .from_writer(Vec::new());
        let bad = |e: csv::Error| DbError::BadImport(e.to_string());
        writer
            .write_record([
                "text",
                "description",
                "status",
                "tags",
                "people",
                "private",
                "inbox",
                "handed_to",
                "follow_up_at",
                "created_at",
                "modified_at",
                "closed_at",
            ])
            .map_err(bad)?;
        let offset = self.local_offset();
        let time = |t: Option<i64>| t.map(|t| format_time(t, offset)).unwrap_or_default();
        let mut entries = self.list_entries(None)?;
        entries.sort_by_key(|e| (e.created_at, e.id));
        for e in entries {
            let tags = self
                .tags_of_entry(e.id)?
                .into_iter()
                .map(|t| t.name)
                .collect::<Vec<_>>()
                .join(";");
            let persons = self
                .persons_of_entry(e.id)?
                .into_iter()
                .map(|p| p.name)
                .collect::<Vec<_>>()
                .join(";");
            writer
                .write_record([
                    e.text.as_str(),
                    e.description.as_str(),
                    e.status.as_str(),
                    tags.as_str(),
                    persons.as_str(),
                    if e.private { "yes" } else { "" },
                    if e.inbox { "yes" } else { "" },
                    e.handed_to.as_deref().unwrap_or(""),
                    time(e.follow_up_at).as_str(),
                    format_time(e.created_at, offset).as_str(),
                    format_time(e.modified_at, offset).as_str(),
                    time(e.closed_at).as_str(),
                ])
                .map_err(bad)?;
        }
        let bytes = writer
            .into_inner()
            .map_err(|e| DbError::BadImport(e.to_string()))?;
        Ok(format!("\u{feff}{}", String::from_utf8_lossy(&bytes)))
    }

    /// Writes the export into `dir` as `tinkerbell-export-YYYY-MM-DD.csv`
    /// (the same day overwrites). Returns the file path.
    pub fn export_csv_file(&self, dir: &Path) -> Result<PathBuf> {
        let csv = self.export_csv()?;
        std::fs::create_dir_all(dir)?;
        let day = &format_time(self.now(), self.local_offset())[..10];
        let path = dir.join(format!("tinkerbell-export-{day}.csv"));
        std::fs::write(&path, csv)?;
        Ok(path)
    }
}

fn extension(name: &str) -> String {
    extension_of(Path::new(name))
}

fn extension_of(path: &Path) -> String {
    path.extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_lowercase()
}

/// Moves a file into `folder`, adding `-2`, `-3` to the name when taken.
fn move_to(path: &Path, folder: &Path) -> Result<()> {
    std::fs::create_dir_all(folder)?;
    let stem = path.file_stem().and_then(|s| s.to_str()).unwrap_or("file");
    let ext = path.extension().and_then(|s| s.to_str()).unwrap_or("");
    let mut target = folder.join(path.file_name().unwrap_or_default());
    let mut n = 2;
    while target.exists() {
        target = folder.join(format!("{stem}-{n}.{ext}"));
        n += 1;
    }
    std::fs::rename(path, target)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn db() -> Db {
        Db::open_in_memory().unwrap()
    }

    #[test]
    fn time_round_trip() {
        for offset in [0, 3600, -5 * 3600, 19_800] {
            for t in [200_000, 1_795_000_000, 951_782_400] {
                assert_eq!(parse_time(&format_time(t, offset), 0), Some(t), "{offset}");
            }
        }
        assert_eq!(format_time(0, 0), "1970-01-01T00:00:00+00:00");
        assert_eq!(format_time(0, 3600), "1970-01-01T01:00:00+01:00");
        assert_eq!(format_time(0, -19_800), "1969-12-31T18:30:00-05:30");
        assert_eq!(parse_time("2026-11-18", 0), parse_time("18.11.2026", 0));
        assert_eq!(
            parse_time("2026-11-18 17:58", 0),
            parse_time("2026-11-18T17:58:00Z", 0)
        );
        assert_eq!(parse_time("1795000000", 0), Some(1_795_000_000));
        assert_eq!(parse_time("2026-13-01", 0), None);
        assert_eq!(parse_time("soon", 0), None);
    }

    #[test]
    fn times_with_an_offset_or_local() {
        // 09:00 at +01:00 is 08:00 UTC.
        let utc = parse_time("2026-11-20T08:00:00Z", 0).unwrap();
        assert_eq!(parse_time("2026-11-20T09:00+01:00", 0), Some(utc));
        assert_eq!(parse_time("2026-11-20T09:00:00+0100", 0), Some(utc));
        assert_eq!(parse_time("2026-11-20 03:00:00-05", 0), Some(utc));
        // No offset: local time. The given offset only applies then.
        assert_eq!(parse_time("2026-11-20 09:00", 3600), Some(utc));
        assert_eq!(parse_time("2026-11-20T09:00:00Z", 3600), Some(utc + 3600));
        assert_eq!(parse_time("2026-11-20T09:00+1", 0), None);
    }

    #[test]
    fn export_writes_local_time_with_offset() {
        let db = db();
        db.set_local_offset(3600);
        db.create_entry("x", "spark").unwrap();
        let csv = db.export_csv().unwrap();
        assert!(csv.contains("+01:00"), "{csv}");
        assert!(!csv.contains('Z'), "{csv}");
    }

    #[test]
    fn a_new_file_may_repeat_a_line() {
        let db = db();
        db.import_text("a.txt", "Call Anna").unwrap();
        let same = db.import_text("a.txt", "Call Anna").unwrap();
        assert_eq!((same.added, same.skipped), (0, 1));
        let other = db.import_text("b.txt", "Call Anna").unwrap();
        assert_eq!((other.added, other.skipped), (1, 0));
    }

    #[test]
    fn text_import_lines_and_twice() {
        let db = db();
        let r = db
            .import_text("a.txt", "\u{feff}call Bob\n\n  buy  milk \ncall Bob\n")
            .unwrap();
        assert_eq!((r.added, r.skipped, r.failed), (2, 1, 0));
        let again = db.import_text("a.txt", "buy milk\nnew thing").unwrap();
        assert_eq!((again.added, again.skipped), (1, 1));
        let all = db.list_entries(None).unwrap();
        assert_eq!(all.len(), 3);
        assert!(all.iter().all(|e| e.inbox && e.source == "import"));
    }

    #[test]
    fn deleted_entry_does_not_come_back() {
        let db = db();
        db.import_text("a.txt", "once").unwrap();
        let id = db.list_entries(None).unwrap()[0].id;
        db.delete_entry(id).unwrap();
        let r = db.import_text("a.txt", "once").unwrap();
        assert_eq!((r.added, r.skipped), (0, 1));
    }

    #[test]
    fn csv_import_columns_tags_and_odd_rows() {
        let db = db();
        let csv = "Text,Tags,Status,Created_At,Private,Description\n\
                   Call Bob,\"work; project \",done,2026-11-01 09:30,,notes here\n\
                   \"Quoted, text\",,open,,yes,\n\
                   ,work,,,,\n\
                   bad status,,later,,,\n\
                   bad date,,,yesterday,,\n\
                   ,,,,,\n";
        let r = db.import_csv("a.csv", csv).unwrap();
        assert_eq!((r.added, r.skipped, r.failed), (2, 0, 3));
        let all = db.list_entries(None).unwrap();
        let bob = all.iter().find(|e| e.text == "Call Bob").unwrap();
        assert_eq!(bob.status, Status::Done);
        assert_eq!(bob.created_at, parse_time("2026-11-01 09:30", 0).unwrap());
        assert!(!bob.inbox);
        assert_eq!(bob.description, "notes here");
        let mut tags: Vec<String> = db
            .tags_of_entry(bob.id)
            .unwrap()
            .into_iter()
            .map(|t| t.name)
            .collect();
        tags.sort();
        assert_eq!(tags, ["project", "work"]);
        let quoted = all.iter().find(|e| e.text == "Quoted, text").unwrap();
        assert!(quoted.private && quoted.inbox);
        // Same file again: nothing new, nothing failed twice more than before.
        let again = db.import_csv("a.csv", csv).unwrap();
        assert_eq!((again.added, again.skipped), (0, 2));
    }

    #[test]
    fn csv_needs_a_text_column_and_reads_semicolons() {
        let db = db();
        assert!(matches!(
            db.import_csv("a.csv", "name;tags\nx;y"),
            Err(DbError::BadImport(_))
        ));
        let r = db
            .import_csv("a.csv", "text;tags\nHallo;a\nWelt;b")
            .unwrap();
        assert_eq!(r.added, 2);
        let names: Vec<String> = db
            .list_tags()
            .unwrap()
            .into_iter()
            .map(|t| t.name)
            .collect();
        assert!(names.contains(&"a".into()) && names.contains(&"b".into()));
    }

    #[test]
    fn csv_system_words_set_flags_not_tags() {
        let db = db();
        db.import_csv(
            "a.csv",
            "text,tags\nHallo,\"Important; inbox; work; due:fri\"",
        )
        .unwrap();
        let e = &db.search("hallo").unwrap()[0];
        assert!(e.important && e.inbox);
        let names: Vec<String> = db
            .tags_of_entry(e.id)
            .unwrap()
            .into_iter()
            .map(|t| t.name)
            .collect();
        assert_eq!(names, ["work"]);
    }

    #[test]
    fn export_round_trip() {
        let a = db();
        let work = a.find_or_create_tag("work").unwrap().id;
        let home = a.find_or_create_tag("home").unwrap().id;
        a.create_entry_tagged(
            "plan; the \"week\"",
            "spark",
            &[work, home],
            false,
            false,
            None,
        )
        .unwrap();
        let secret = a.create_entry("secret idea", "spark").unwrap();
        a.update_entry(
            secret,
            &EntryPatch {
                private: Some(true),
                ..EntryPatch::default()
            },
        )
        .unwrap();
        let gone = a.create_entry("deleted one", "spark").unwrap();
        a.delete_entry(gone).unwrap();
        let csv = a.export_csv().unwrap();
        assert!(csv.starts_with('\u{feff}'));
        assert!(!csv.contains("deleted one"));
        assert!(csv.contains("secret idea"));

        let b = db();
        let r = b.import_file("backup.CSV", &csv).unwrap();
        assert_eq!((r.added, r.failed), (2, 0));
        let all = b.list_entries(None).unwrap();
        let plan = all.iter().find(|e| e.text.starts_with("plan")).unwrap();
        assert_eq!(plan.text, "plan; the \"week\"");
        assert_eq!(b.tags_of_entry(plan.id).unwrap().len(), 2);
        assert!(all.iter().any(|e| e.text == "secret idea" && e.private));
    }

    #[test]
    fn export_file_and_wrong_extension() {
        let db = db();
        db.create_entry("x", "spark").unwrap();
        let dir = tempfile::tempdir().unwrap();
        let path = db.export_csv_file(&dir.path().join("export")).unwrap();
        assert!(
            path.file_name()
                .unwrap()
                .to_str()
                .unwrap()
                .starts_with("tinkerbell-export-")
        );
        assert!(std::fs::read_to_string(path).unwrap().contains('x'));
        assert!(matches!(
            db.import_file("pic.png", "x"),
            Err(DbError::BadImport(_))
        ));
    }

    #[test]
    fn drop_folder_moves_files_and_ignores_others() {
        let db = db();
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        std::fs::write(p.join("a.txt"), "one\ntwo").unwrap();
        std::fs::write(p.join("b.csv"), "text\nthree").unwrap();
        std::fs::write(p.join("c.png"), "no").unwrap();
        std::fs::write(p.join("bad.csv"), "nothing,here\n1,2").unwrap();
        let r = db.import_drop_folder_after(p, Duration::ZERO).unwrap();
        assert_eq!((r.files, r.items.added, r.failed_files), (3, 3, 1));
        assert!(p.join("done/a.txt").exists() && p.join("done/b.csv").exists());
        assert!(p.join("failed/bad.csv").exists());
        assert!(p.join("c.png").exists());
        // A second file with the same name does not overwrite the first.
        std::fs::write(p.join("a.txt"), "one\nfour").unwrap();
        let r = db.import_drop_folder_after(p, Duration::ZERO).unwrap();
        assert_eq!((r.items.added, r.items.skipped), (1, 1));
        assert!(p.join("done/a-2.txt").exists());
        // Files that are still fresh wait.
        std::fs::write(p.join("late.txt"), "later").unwrap();
        let r = db.import_drop_folder(p).unwrap();
        assert_eq!(r.files, 0);
        assert!(p.join("late.txt").exists());
    }
}
