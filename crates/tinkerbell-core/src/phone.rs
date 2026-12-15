//! Lines handed over from the phone (TinkerBell Pocket, `docs/phone-capture.md`).
//! The phone page keeps a random id per line. The ids that were imported are
//! stored, so scanning the same batch twice does nothing.

use rusqlite::{OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::db::{Db, Result};
use crate::entry::{EntryPatch, Status};

/// The tag that marks an entry for the phone. A normal tag, made on first use.
pub const TO_PHONE_TAG: &str = "ToPhone";
/// The tag phone lines carry until reviewed. It means nothing on the phone.
const PHONE_DROP_TAG: &str = "FromPhone";

/// A tag or person name with its color, as the phone shows it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct OutName {
    pub name: String,
    pub color: Option<String>,
    /// Hidden on the laptop: the phone keeps it out of its lists until "Show hidden". Typing it still works.
    pub hidden: bool,
}

/// An entry waiting to go to the phone.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct OutEntry {
    pub id: i64,
    pub text: String,
    pub due: Option<i64>,
    pub waiting: bool,
    pub important: bool,
    pub snooze: Option<i64>,
    /// The entry's `modified_at`: the phone keeps it as the point both sides agreed on.
    pub modified: i64,
    /// The entry's `timing_at`: when its follow-up or snooze last changed (settles a run-out snooze).
    pub timing: i64,
    /// The entry's description, shown on the phone as its note.
    pub note: String,
}

/// A phone-made line the laptop changed after the last agreement (tagged FromPhone). The phone offers to take it over.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct OutLine {
    /// The phone's own line id (the key in `phone_import`).
    pub phone_id: String,
    /// The task line without tags and people (the phone keeps its own tag words).
    pub text: String,
    /// `open`, `waiting`, `done` or `dropped` (deleted here).
    pub state: String,
    /// The entry's `modified_at` (epoch seconds): the phone settles a clash by the newer time.
    pub modified: i64,
    pub note: String,
}

/// One change made on the phone to a laptop entry. `field` is `status`
/// (`waiting`, `open`, or `dropped`, which deletes the entry), `important` (`1` or `0`), `snooze` (unix
/// seconds, empty clears it) or `text` (the new task line).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
pub struct PhoneMark {
    pub id: i64,
    pub field: String,
    pub value: String,
}

/// Everything the laptop shows to the phone as QR codes.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, ts_rs::TS)]
pub struct Outbox {
    pub tags: Vec<OutName>,
    pub persons: Vec<OutName>,
    pub entries: Vec<OutEntry>,
    /// Phone-made lines changed here since the last agreement (FromPhone tag), so the phone can update its copy.
    pub lines: Vec<OutLine>,
    /// Private entries left out because the setting is off.
    pub private_skipped: usize,
    /// Fingerprint of the tag and person lists as sent. The phone sends it back, so the laptop can tell
    /// whether the phone's copy is out of date (`Db::phone_stale`).
    pub stamp: String,
    /// ID of this database (`Db::database_id`). The phone keeps it and sends it back, so a transfer from another
    /// database never acts on this one's entries.
    pub db_id: Option<String>,
}

/// Fingerprint of the shared lists (FNV-1a, 40 bits as hex). Same lists, same stamp.
fn list_stamp(tags: &[OutName], persons: &[OutName]) -> String {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut eat = |s: &str| {
        for b in s.bytes().chain(std::iter::once(0u8)) {
            h = (h ^ u64::from(b)).wrapping_mul(0x0100_0000_01b3);
        }
    };
    for (kind, list) in [("T", tags), ("P", persons)] {
        for n in list {
            eat(kind);
            eat(&n.name);
            eat(n.color.as_deref().unwrap_or(""));
            if n.hidden {
                eat("hidden");
            }
        }
    }
    format!("{:010x}", h & 0xff_ffff_ffff)
}

impl Db {
    /// The ids from `ids` that were imported before.
    pub fn phone_seen(&self, ids: &[String]) -> Result<Vec<String>> {
        let mut stmt = self
            .conn
            .prepare("SELECT 1 FROM phone_import WHERE phone_id = ?1")?;
        let mut seen = Vec::new();
        for id in ids {
            if stmt.exists(params![id])? && !seen.contains(id) {
                seen.push(id.clone());
            }
        }
        Ok(seen)
    }

    /// Records a phone line as imported as `entry_id` and gives the entry the
    /// time it was typed on the phone (never later than now: phone clocks drift).
    pub(crate) fn phone_mark(&self, phone_id: &str, entry_id: i64, typed_at: i64) -> Result<()> {
        self.writable()?;
        let now = self.now();
        let tx = self.atomic()?;
        tx.execute(
            "INSERT INTO phone_import (phone_id, entry_id, imported_at) VALUES (?1, ?2, ?3)",
            params![phone_id, entry_id, now],
        )?;
        if typed_at > 0 {
            tx.execute(
                "UPDATE entry SET created_at = ?1 WHERE id = ?2",
                params![typed_at.min(now), entry_id],
            )?;
        }
        tx.commit()?;
        self.phone_baseline_entry(entry_id)?;
        Ok(())
    }

    /// The laptop and the phone agree on this entry right now: its `modified_at`
    /// becomes the starting point for the next change check.
    pub(crate) fn phone_baseline_entry(&self, entry_id: i64) -> Result<()> {
        self.conn.execute(
            "UPDATE phone_import SET synced_at = (SELECT modified_at FROM entry WHERE id = ?1) WHERE entry_id = ?1",
            params![entry_id],
        )?;
        Ok(())
    }

    /// Same, by the phone's line id (the import calls it after its last change to the new entry).
    pub fn phone_baseline(&self, phone_id: &str) -> Result<()> {
        self.writable()?;
        self.conn.execute(
            "UPDATE phone_import SET synced_at = (SELECT modified_at FROM entry WHERE id = phone_import.entry_id) WHERE phone_id = ?1",
            params![phone_id],
        )?;
        Ok(())
    }

    /// Closes an entry that came in from the phone already ticked off. Its done
    /// time is the phone's tick time, kept between the entry's creation and now.
    pub(crate) fn phone_close(&self, entry_id: i64, done_at: i64) -> Result<()> {
        let e = self.set_status(entry_id, Status::Done)?;
        let at = done_at.clamp(e.created_at, self.now().max(e.created_at));
        self.conn.execute(
            "UPDATE entry SET closed_at = ?1 WHERE id = ?2",
            params![at, entry_id],
        )?;
        self.phone_baseline_entry(entry_id)?;
        Ok(())
    }

    /// A phone line that was imported before and was ticked off on the phone
    /// afterwards: closes the imported entry. Unknown, deleted and already
    /// closed entries are skipped. Returns whether an entry was closed.
    pub fn phone_close_seen(&self, phone_id: &str, done_at: i64) -> Result<bool> {
        self.writable()?;
        let id: Option<i64> = self
            .conn
            .query_row(
                "SELECT entry_id FROM phone_import WHERE phone_id = ?1",
                params![phone_id],
                |r| r.get(0),
            )
            .optional()?;
        let Some(id) = id else { return Ok(false) };
        let Ok(e) = self.get_entry(id) else {
            return Ok(false);
        };
        if e.deleted_at.is_some() || e.status.is_closed() {
            return Ok(false);
        }
        self.phone_close(id, done_at)?;
        Ok(true)
    }

    /// Tag and person names (hidden ones flagged, the two phone tags left out) and
    /// the open entries tagged ToPhone. Private entries go only when the
    /// setting `phone_private` is on.
    pub fn phone_outbox(&self) -> Result<Outbox> {
        let with_private = self.settings()?.phone_private;
        let skip = |n: &str| {
            n.eq_ignore_ascii_case(TO_PHONE_TAG) || n.eq_ignore_ascii_case(PHONE_DROP_TAG)
        };
        let tags: Vec<OutName> = self
            .list_tags()?
            .into_iter()
            .filter(|t| !skip(&t.name))
            .map(|t| OutName {
                name: t.name,
                color: t.color,
                hidden: t.hidden,
            })
            .collect();
        let persons: Vec<OutName> = self
            .list_persons()?
            .into_iter()
            .map(|p| OutName {
                name: p.name,
                color: p.color,
                hidden: p.hidden,
            })
            .collect();
        let mut entries = Vec::new();
        let mut private_skipped = 0;
        if let Some(tag) = self.to_phone_tag()? {
            let mut found = self.entries_with_tag(tag)?;
            found.reverse(); // oldest first
            for e in found.into_iter().filter(|e| !e.status.is_closed()) {
                if e.private && !with_private {
                    private_skipped += 1;
                } else {
                    entries.push(OutEntry {
                        id: e.id,
                        text: e.text,
                        due: e.follow_up_at,
                        waiting: e.status == Status::Waiting,
                        important: e.important,
                        snooze: e.snooze_until,
                        modified: e.modified_at,
                        timing: e.timing_at,
                        note: e.description,
                    });
                }
            }
        }
        let lines = self.phone_changed_lines(with_private)?;
        let stamp = list_stamp(&tags, &persons);
        Ok(Outbox {
            tags,
            persons,
            entries,
            lines,
            private_skipped,
            stamp,
            db_id: self.database_id()?,
        })
    }

    /// Phone-made lines (tagged FromPhone) whose entry changed here after the phone and the laptop last agreed.
    /// Done and deleted ones count, so the phone can close or drop its copy. Private ones follow the same setting.
    fn phone_changed_lines(&self, with_private: bool) -> Result<Vec<OutLine>> {
        let mut stmt = self.conn.prepare(
            "SELECT pi.phone_id, e.text, e.description, e.status, e.deleted_at IS NOT NULL, e.modified_at
             FROM phone_import pi
             JOIN entry e ON e.id = pi.entry_id
             WHERE e.modified_at > COALESCE(pi.synced_at, pi.imported_at)
               AND (?1 OR e.private = 0)
               AND EXISTS (SELECT 1 FROM entry_tag et JOIN tag t ON t.id = et.tag_id
                           WHERE et.entry_id = e.id AND t.name = ?2 COLLATE NOCASE)
             ORDER BY e.modified_at, e.id",
        )?;
        let rows = stmt.query_map(params![with_private, PHONE_DROP_TAG], |r| {
            let status: String = r.get(3)?;
            let deleted: bool = r.get(4)?;
            Ok(OutLine {
                phone_id: r.get(0)?,
                text: r.get::<_, String>(1)?.trim().to_string(),
                note: r
                    .get::<_, Option<String>>(2)?
                    .unwrap_or_default()
                    .trim()
                    .to_string(),
                state: if deleted {
                    "dropped".into()
                } else if status == "done" || status == "dropped" {
                    "done".into()
                } else if status == "waiting" {
                    "waiting".into()
                } else {
                    "open".into()
                },
                modified: r.get(5)?,
            })
        })?;
        Ok(rows.collect::<rusqlite::Result<_>>()?)
    }

    /// Is the phone's copy of the laptop data out of date? `stamp` is the list stamp the phone last
    /// received (None: an older phone page, nothing to compare). `held` are the laptop entries the phone
    /// holds, as (id, modified_at as the laptop sent it). Out of date means: the tag or person lists
    /// differ, an entry the laptop would send now is missing on the phone, or one changed since.
    /// Entries the laptop no longer lists are fine: the phone keeps them until they are confirmed.
    pub fn phone_stale(&self, stamp: Option<&str>, held: &[(i64, i64)]) -> Result<bool> {
        let Some(stamp) = stamp else { return Ok(false) };
        let now = self.phone_outbox()?;
        if now.stamp != stamp {
            return Ok(true);
        }
        Ok(now.entries.iter().any(|e| {
            held.iter()
                .find(|(id, _)| *id == e.id)
                .is_none_or(|(_, m)| *m != e.modified)
        }))
    }

    pub(crate) fn to_phone_tag(&self) -> Result<Option<i64>> {
        Ok(self
            .list_tags()?
            .into_iter()
            .find(|t| t.name.eq_ignore_ascii_case(TO_PHONE_TAG))
            .map(|t| t.id))
    }

    /// The user confirmed that the phone got these entries. The ToPhone tag
    /// stays: they go out again with every Send to phone, and the phone refuses
    /// a copy that is not newer than its own. With `delete` they are deleted
    /// here (a soft delete, so Undo works). Returns how many were confirmed.
    ///
    /// Each item is an entry id and, when known, the `modified_at` the code carried. An entry changed here
    /// since then is left alone (never deleted): the phone has an older version of it, so the next
    /// Send to phone must carry the new one. Returns (confirmed, changed since the code was made).
    pub fn phone_confirm(
        &self,
        items: &[(i64, Option<i64>)],
        delete: bool,
    ) -> Result<(usize, usize)> {
        self.writable()?;
        let mut n = 0;
        let mut changed = 0;
        for &(id, seen) in items {
            let Ok(entry) = self.get_entry(id) else {
                continue;
            };
            if seen.is_some_and(|s| s != entry.modified_at) {
                changed += 1;
                continue;
            }
            if delete {
                self.delete_entry(id)?;
            }
            n += 1;
        }
        Ok((n, changed))
    }

    /// Changes made on the phone to laptop entries: Waiting or Open, Important
    /// on or off, a snooze time. Unknown, deleted and closed entries are
    /// skipped. Setting a value an entry already has changes nothing, so
    /// scanning the same batch twice is safe. Returns how many marks were read.
    pub fn phone_apply(&self, marks: &[PhoneMark]) -> Result<usize> {
        self.writable()?;
        let mut n = 0;
        for m in marks {
            let Ok(e) = self.get_entry(m.id) else {
                continue;
            };
            if e.deleted_at.is_some() || e.status.is_closed() {
                continue;
            }
            match m.field.as_str() {
                "status" => {
                    let want = match m.value.as_str() {
                        "waiting" => Status::Waiting,
                        "open" => Status::Open,
                        "dropped" => Status::Dropped,
                        _ => continue,
                    };
                    if e.status != want {
                        self.set_status(m.id, want)?;
                    }
                }
                "text" => {
                    let want = m.value.trim();
                    if want.is_empty() {
                        continue;
                    }
                    if e.text != want {
                        self.update_entry(
                            m.id,
                            &EntryPatch {
                                text: Some(want.to_string()),
                                ..EntryPatch::default()
                            },
                        )?;
                    }
                }
                "important" => {
                    let want = match m.value.as_str() {
                        "1" => true,
                        "0" => false,
                        _ => continue,
                    };
                    if e.important != want {
                        self.update_entry(
                            m.id,
                            &EntryPatch {
                                important: Some(want),
                                ..EntryPatch::default()
                            },
                        )?;
                    }
                }
                "snooze" => {
                    let want = if m.value.is_empty() {
                        None
                    } else {
                        match m.value.parse::<i64>() {
                            Ok(t) if t > 0 => Some(t),
                            _ => continue,
                        }
                    };
                    if e.snooze_until != want || e.snooze_never {
                        self.update_entry(
                            m.id,
                            &EntryPatch {
                                snooze_until: Some(want),
                                snooze_never: Some(false),
                                ..EntryPatch::default()
                            },
                        )?;
                    }
                }
                _ => continue,
            }
            n += 1;
        }
        Ok(n)
    }

    /// Entries ticked off on the phone: marked done here, tag removed.
    /// Unknown, deleted and already closed entries are skipped, so scanning
    /// the same batch twice does nothing. Returns how many were marked.
    pub fn phone_done(&self, ids: &[i64]) -> Result<usize> {
        self.writable()?;
        let tag = self.to_phone_tag()?;
        let mut n = 0;
        for &id in ids {
            let Ok(e) = self.get_entry(id) else { continue };
            if e.deleted_at.is_some() || e.status.is_closed() {
                continue;
            }
            self.set_status(id, Status::Done)?;
            if let Some(t) = tag {
                self.detach_tag(id, t)?;
            }
            n += 1;
        }
        Ok(n)
    }
}

/// One phone line, read by the UI (tags, people, due word, repeat) and ready to be stored as one entry.
#[derive(Debug, Clone, Deserialize, ts_rs::TS)]
pub struct PhoneLineImport {
    pub phone_id: String,
    pub text: String,
    #[serde(default)]
    pub tag_ids: Vec<i64>,
    #[serde(default)]
    pub person_ids: Vec<i64>,
    #[serde(default)]
    pub private: bool,
    #[serde(default)]
    pub inbox: bool,
    #[serde(default)]
    pub important: bool,
    #[serde(default)]
    pub follow_up_at: Option<i64>,
    /// Repeat rule and the local day it starts from. Ignored for a line that arrives closed.
    #[serde(default)]
    pub repeat: Option<crate::recurrence::Rule>,
    #[serde(default)]
    pub today: Option<String>,
    /// Second the line was typed on the phone.
    #[serde(default)]
    pub created: i64,
    /// Second the line was ticked off on the phone: it arrives done.
    #[serde(default)]
    pub done_at: Option<i64>,
    /// An old phone's dropped line arrives done and deleted (restorable).
    #[serde(default)]
    pub deleted: bool,
    /// `waiting` or empty.
    #[serde(default)]
    pub state: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
}

impl Db {
    /// Imports one phone line: the entry, its tags and people, repeat, status, note and the `phone_import`
    /// mapping in ONE transaction. Any failure writes nothing, so a retry imports the line cleanly.
    /// A line imported before is refused with `AlreadyImported`.
    pub fn import_phone_line(&self, l: &PhoneLineImport) -> Result<i64> {
        self.writable()?;
        let text = l.text.trim();
        if text.is_empty() {
            return Err(crate::db::DbError::EmptyText);
        }
        if !self
            .phone_seen(std::slice::from_ref(&l.phone_id))?
            .is_empty()
        {
            return Err(crate::db::DbError::AlreadyImported);
        }
        // Check everything that can fail before the first write.
        let mut tag_ids: Vec<i64> = Vec::new();
        for id in &l.tag_ids {
            self.get_tag(*id)?;
            if !tag_ids.contains(id) {
                tag_ids.push(*id);
            }
        }
        let mut person_ids: Vec<i64> = Vec::new();
        for id in &l.person_ids {
            self.get_person(*id)?;
            if !person_ids.contains(id) {
                person_ids.push(*id);
            }
        }
        let closed = l.done_at.is_some() || l.deleted;
        let repeat = match (&l.repeat, closed) {
            (Some(rule), false) => {
                let today = l
                    .today
                    .as_deref()
                    .and_then(crate::smart::parse_date)
                    .ok_or(crate::db::DbError::BadSchedule)?;
                Some((*rule, crate::smart::format_date(rule.next_after(today))))
            }
            _ => None,
        };
        let now = self.now();
        let created = if l.created > 0 {
            l.created.min(now)
        } else {
            now
        };
        let status = if closed {
            "done"
        } else if l.state.as_deref() == Some("waiting") {
            "waiting"
        } else {
            "open"
        };
        let closed_at = if let Some(at) = l.done_at {
            Some(at.clamp(created, now.max(created)))
        } else if l.deleted {
            Some(now)
        } else {
            None
        };
        let note = l.note.as_deref().map(str::trim).filter(|n| !n.is_empty());
        // An open or waiting phone line arrives in the Inbox to be sorted on the PC (owner rule, 2026-11-27); a done or
        // deleted one has nothing left to sort. The phone adds no Inbox word.
        let inbox = !closed;
        let tx = self.atomic()?;
        tx.execute(
            "INSERT INTO entry (text, description, status, closed_at, deleted_at, follow_up_at, private, inbox,
             important, source, created_at, modified_at, timing_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'phone', ?10, ?11, ?11)",
            params![
                text,
                note.unwrap_or(""),
                status,
                closed_at,
                l.deleted.then_some(now),
                l.follow_up_at,
                l.private,
                inbox,
                l.important,
                created,
                now
            ],
        )?;
        let id = tx.last_insert_rowid();
        self.log(id, "created", None, Some(text))?;
        if status != "open" {
            self.log(id, "status", Some("open"), Some(status))?;
        }
        for tag_id in &tag_ids {
            tx.execute(
                "INSERT INTO entry_tag (entry_id, tag_id) VALUES (?1, ?2)",
                params![id, tag_id],
            )?;
            tx.execute(
                "UPDATE tag SET use_count = use_count + 1 WHERE id = ?1",
                [tag_id],
            )?;
        }
        for person_id in &person_ids {
            tx.execute(
                "INSERT INTO entry_person (entry_id, person_id) VALUES (?1, ?2)",
                params![id, person_id],
            )?;
            tx.execute(
                "UPDATE person SET use_count = use_count + 1 WHERE id = ?1",
                [person_id],
            )?;
        }
        if let Some((rule, next)) = repeat {
            tx.execute(
                "INSERT INTO recurrence (kind, weekday, month_day, next_date) VALUES (?1, ?2, ?3, ?4)",
                params![rule.kind.as_str(), rule.weekday, rule.month_day, next],
            )?;
            tx.execute(
                "UPDATE entry SET recurrence_id = ?1 WHERE id = ?2",
                params![tx.last_insert_rowid(), id],
            )?;
        }
        tx.execute(
            "INSERT INTO phone_import (phone_id, entry_id, imported_at, synced_at)
             VALUES (?1, ?2, ?3, (SELECT modified_at FROM entry WHERE id = ?2))",
            params![l.phone_id, id, now],
        )?;
        tx.commit()?;
        Ok(id)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marked_ids_are_seen_and_keep_the_phone_time() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 5_000);
        let id = db.create_entry("call Frank", "phone").unwrap();
        db.phone_mark("abc12345", id, 1_000).unwrap();
        let ask = ["abc12345".to_string(), "zzz99999".to_string()];
        assert_eq!(db.phone_seen(&ask).unwrap(), vec!["abc12345".to_string()]);
        assert_eq!(db.get_entry(id).unwrap().created_at, 1_000);
        // The same id twice is refused by the table, not silently doubled.
        assert!(db.phone_mark("abc12345", id, 1_000).is_err());
    }

    #[test]
    fn a_phone_time_in_the_future_is_clamped_to_now() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 5_000);
        let id = db.create_entry("x", "phone").unwrap();
        db.phone_mark("fut00001", id, 9_999_999).unwrap();
        assert_eq!(db.get_entry(id).unwrap().created_at, 5_000);
    }

    #[test]
    fn a_ticked_phone_line_arrives_done_with_the_phone_time() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 5_000);
        let id = db.create_entry("buy milk", "phone").unwrap();
        db.phone_mark("tick0001", id, 1_000).unwrap();
        db.phone_close(id, 3_000).unwrap();
        let e = db.get_entry(id).unwrap();
        assert_eq!(e.status, Status::Done);
        assert_eq!(e.closed_at, Some(3_000));
        // A tick time before the line was typed, or in the future, is clamped.
        let b = db.create_entry("x", "phone").unwrap();
        db.phone_mark("tick0002", b, 2_000).unwrap();
        db.phone_close(b, 1).unwrap();
        assert_eq!(db.get_entry(b).unwrap().closed_at, Some(2_000));
        let c = db.create_entry("y", "phone").unwrap();
        db.phone_close(c, 9_999_999).unwrap();
        assert_eq!(db.get_entry(c).unwrap().closed_at, Some(5_000));
    }

    #[test]
    fn pc_changes_to_a_fromphone_line_go_back_to_the_phone_until_agreed() {
        use std::sync::Arc;
        use std::sync::atomic::{AtomicI64, Ordering};
        let now = Arc::new(AtomicI64::new(5_000));
        let mut db = Db::open_in_memory().unwrap();
        let n = now.clone();
        db.set_clock(move || n.load(Ordering::SeqCst));
        let tag = db.find_or_create_tag(PHONE_DROP_TAG).unwrap();
        let line = |id: &str, tags: Vec<i64>| -> PhoneLineImport {
            serde_json::from_value(
                serde_json::json!({"phone_id": id, "text": "buy milk", "tag_ids": tags}),
            )
            .unwrap()
        };
        let a = db.import_phone_line(&line("p1", vec![tag.id])).unwrap();
        let other = db.import_phone_line(&line("p2", vec![])).unwrap();
        assert!(db.phone_outbox().unwrap().lines.is_empty());
        // Changed on the PC after the agreement: the tagged line comes back, the untagged one does not.
        now.store(6_000, Ordering::SeqCst);
        db.set_status(a, Status::Done).unwrap();
        db.set_status(other, Status::Done).unwrap();
        let lines = db.phone_outbox().unwrap().lines;
        assert_eq!(lines.len(), 1);
        assert_eq!(
            (
                lines[0].phone_id.as_str(),
                lines[0].state.as_str(),
                lines[0].modified
            ),
            ("p1", "done", 6_000)
        );
        // Deleted on the PC: the phone is told to drop it.
        now.store(7_000, Ordering::SeqCst);
        db.delete_entry(a).unwrap();
        assert_eq!(db.phone_outbox().unwrap().lines[0].state, "dropped");
        // Once the phone sends the same values back, the laptop agrees and stops listing it.
        db.phone_baseline_entry(a).unwrap();
        assert!(db.phone_outbox().unwrap().lines.is_empty());
    }

    #[test]
    fn a_line_ticked_after_it_was_imported_closes_the_entry_once() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 5_000);
        let id = db.create_entry("call Frank", "phone").unwrap();
        db.phone_mark("seen0001", id, 1_000).unwrap();
        assert!(db.phone_close_seen("seen0001", 4_000).unwrap());
        assert_eq!(db.get_entry(id).unwrap().closed_at, Some(4_000));
        assert!(!db.phone_close_seen("seen0001", 4_500).unwrap());
        assert!(!db.phone_close_seen("nope0000", 4_000).unwrap());
    }

    fn tagged(db: &Db, text: &str) -> i64 {
        let id = db.create_entry(text, "app").unwrap();
        let tag = db.find_or_create_tag(TO_PHONE_TAG).unwrap();
        db.attach_tag(id, tag.id).unwrap();
        id
    }

    #[test]
    fn outbox_has_names_and_tagged_open_entries_only() {
        let db = Db::open_in_memory().unwrap();
        db.find_or_create_tag("Work").unwrap();
        db.find_or_create_tag(PHONE_DROP_TAG).unwrap();
        db.find_or_create_person("Frank").unwrap();
        let a = tagged(&db, "buy milk");
        let done = tagged(&db, "old");
        db.set_status(done, Status::Done).unwrap();
        db.create_entry("not for phone", "app").unwrap();
        let o = db.phone_outbox().unwrap();
        let names: Vec<_> = o.tags.iter().map(|t| t.name.as_str()).collect();
        assert_eq!(names, vec!["Work"]);
        assert_eq!(o.persons.len(), 1);
        assert_eq!(o.entries.len(), 1);
        assert_eq!(o.entries[0].id, a);
    }

    #[test]
    fn hidden_names_go_to_the_phone_flagged() {
        let db = Db::open_in_memory().unwrap();
        let work = db.find_or_create_tag("Work").unwrap();
        let home = db.find_or_create_tag("Home").unwrap();
        let frank = db.find_or_create_person("Frank").unwrap();
        db.find_or_create_person("Gina").unwrap();
        let before = db.phone_outbox().unwrap();
        db.set_tag_hidden(home.id, true).unwrap();
        db.set_person_hidden(frank.id, true).unwrap();
        let o = db.phone_outbox().unwrap();
        let flag = |list: &[OutName], n: &str| list.iter().find(|x| x.name == n).unwrap().hidden;
        assert!(flag(&o.tags, "Home") && !flag(&o.tags, "Work"));
        assert!(flag(&o.persons, "Frank") && !flag(&o.persons, "Gina"));
        // Hiding changes the lists, so a phone with the old copy is out of date.
        assert_ne!(before.stamp, o.stamp);
        let _ = work;
    }

    #[test]
    fn private_entries_wait_for_the_setting() {
        let db = Db::open_in_memory().unwrap();
        let id = tagged(&db, "secret");
        db.update_entry(
            id,
            &crate::entry::EntryPatch {
                private: Some(true),
                ..Default::default()
            },
        )
        .unwrap();
        let o = db.phone_outbox().unwrap();
        assert!(o.entries.is_empty());
        assert_eq!(o.private_skipped, 1);
        db.set_flag("phone_private", true).unwrap();
        let o = db.phone_outbox().unwrap();
        assert_eq!(o.entries.len(), 1);
        assert_eq!(o.private_skipped, 0);
    }

    #[test]
    fn confirm_keeps_the_tag_or_deletes() {
        let db = Db::open_in_memory().unwrap();
        let keep = tagged(&db, "keep me");
        let gone = tagged(&db, "delete me");
        assert_eq!(db.phone_confirm(&[(keep, None)], false).unwrap(), (1, 0));
        assert!(db.get_entry(keep).unwrap().deleted_at.is_none());
        assert_eq!(db.phone_confirm(&[(gone, None)], true).unwrap(), (1, 0));
        assert!(db.get_entry(gone).unwrap().deleted_at.is_some());
        let out = db.phone_outbox().unwrap().entries;
        assert_eq!(
            out.len(),
            1,
            "the kept entry keeps its tag and goes out again"
        );
        assert_eq!(out[0].id, keep);
        assert_eq!(db.phone_confirm(&[(9999, None)], true).unwrap(), (0, 0));
    }

    #[test]
    fn done_back_marks_once_and_skips_deleted() {
        let db = Db::open_in_memory().unwrap();
        let a = tagged(&db, "a");
        let b = tagged(&db, "b");
        db.delete_entry(b).unwrap();
        assert_eq!(db.phone_done(&[a, b, 4242]).unwrap(), 1);
        assert_eq!(db.get_entry(a).unwrap().status, Status::Done);
        assert_eq!(db.phone_done(&[a]).unwrap(), 0);
        assert!(db.tags_of_entry(a).unwrap().is_empty());
    }

    #[test]
    fn phone_marks_set_waiting_important_and_snooze_once() {
        let db = Db::open_in_memory().unwrap();
        let a = tagged(&db, "a");
        let b = tagged(&db, "b");
        let mk = |id, field: &str, value: &str| PhoneMark {
            id,
            field: field.into(),
            value: value.into(),
        };
        let marks = [
            mk(a, "status", "waiting"),
            mk(a, "important", "1"),
            mk(a, "snooze", "99999"),
            mk(b, "status", "bogus"),
            mk(4242, "important", "1"),
        ];
        assert_eq!(db.phone_apply(&marks).unwrap(), 3);
        let e = db.get_entry(a).unwrap();
        assert_eq!(e.status, Status::Waiting);
        assert!(e.important);
        assert_eq!(e.snooze_until, Some(99999));
        // The outbox carries the three values back.
        let o = db.phone_outbox().unwrap();
        let out = o.entries.iter().find(|x| x.id == a).unwrap();
        assert!(out.waiting && out.important);
        assert_eq!(out.snooze, Some(99999));
        // The same batch twice changes nothing; the reverse marks undo it.
        assert_eq!(db.phone_apply(&marks).unwrap(), 3);
        let back = [
            mk(a, "status", "open"),
            mk(a, "important", "0"),
            mk(a, "snooze", ""),
        ];
        db.phone_apply(&back).unwrap();
        let e = db.get_entry(a).unwrap();
        assert_eq!(e.status, Status::Open);
        assert!(!e.important);
        assert_eq!(e.snooze_until, None);
        // The phone can rewrite the task line and drop a task.
        assert_eq!(
            db.phone_apply(&[mk(b, "text", "  New wording ")]).unwrap(),
            1
        );
        assert_eq!(db.get_entry(b).unwrap().text, "New wording");
        assert_eq!(db.phone_apply(&[mk(b, "text", "  ")]).unwrap(), 0);
        assert_eq!(db.phone_apply(&[mk(b, "status", "dropped")]).unwrap(), 1);
        let e = db.get_entry(b).unwrap();
        assert_eq!((e.status, e.deleted_at.is_some()), (Status::Done, true));
        // Closed entries are left alone.
        db.set_status(a, Status::Done).unwrap();
        assert_eq!(db.phone_apply(&[mk(a, "status", "waiting")]).unwrap(), 0);
        assert_eq!(db.get_entry(a).unwrap().status, Status::Done);
    }
    fn held_of(db: &Db) -> Vec<(i64, i64)> {
        db.phone_outbox()
            .unwrap()
            .entries
            .iter()
            .map(|e| (e.id, e.modified))
            .collect()
    }

    #[test]
    fn the_phone_is_stale_when_the_laptop_changed_what_it_sent() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 1_000);
        db.find_or_create_tag("Work").unwrap();
        let a = tagged(&db, "buy milk");
        let sent = db.phone_outbox().unwrap();
        let held = held_of(&db);
        // An older phone page sends no stamp: nothing to compare.
        assert!(!db.phone_stale(None, &[]).unwrap());
        assert!(!db.phone_stale(Some(&sent.stamp), &held).unwrap());
        // A new tag on the laptop.
        db.find_or_create_tag("Home").unwrap();
        assert!(db.phone_stale(Some(&sent.stamp), &held).unwrap());
        // A laptop entry the phone does not have yet.
        let db2 = Db::open_in_memory().unwrap();
        let x = tagged(&db2, "one");
        let s2 = db2.phone_outbox().unwrap().stamp;
        let held2 = held_of(&db2);
        tagged(&db2, "two");
        assert!(db2.phone_stale(Some(&s2), &held2).unwrap());
        // The laptop changed an entry after it was sent.
        let mut db3 = Db::open_in_memory().unwrap();
        db3.set_clock(|| 1_000);
        let y = tagged(&db3, "three");
        let s3 = db3.phone_outbox().unwrap().stamp;
        let held3 = held_of(&db3);
        db3.set_clock(|| 2_000);
        db3.set_status(y, Status::Waiting).unwrap();
        assert!(db3.phone_stale(Some(&s3), &held3).unwrap());
        let _ = (a, x);
    }

    #[test]
    fn an_entry_that_left_the_laptop_list_does_not_make_the_phone_stale() {
        let db = Db::open_in_memory().unwrap();
        let a = tagged(&db, "buy milk");
        let stamp = db.phone_outbox().unwrap().stamp;
        let held = held_of(&db);
        db.phone_confirm(&[(a, None)], false).unwrap();
        assert!(!db.phone_stale(Some(&stamp), &held).unwrap());
    }

    fn line(id: &str, text: &str) -> PhoneLineImport {
        serde_json::from_value(serde_json::json!({"phone_id": id, "text": text, "created": 100}))
            .unwrap()
    }

    #[test]
    fn a_phone_line_imports_in_one_step_with_its_mapping() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 1_000);
        let tag = db.create_tag("FromPhone").unwrap();
        let mut l = line("p1", "call Frank");
        l.tag_ids = vec![tag];
        l.note = Some(" bring plans ".into());
        l.state = Some("waiting".into());
        let id = db.import_phone_line(&l).unwrap();
        let e = db.get_entry(id).unwrap();
        assert_eq!(
            (e.status.as_str(), e.created_at, e.description.as_str()),
            ("waiting", 100, "bring plans")
        );
        assert!(e.inbox, "a tagged phone line arrives in the Inbox too");
        assert_eq!(
            db.phone_seen(&["p1".into()]).unwrap(),
            vec!["p1".to_string()]
        );
        assert!(matches!(
            db.import_phone_line(&l),
            Err(crate::db::DbError::AlreadyImported)
        ));
    }

    #[test]
    fn a_line_with_a_bad_repeat_imports_nothing_and_a_retry_then_works() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 1_000);
        let mut l = line("p2", "water plants");
        l.repeat = Some(crate::recurrence::Rule {
            kind: crate::recurrence::Kind::Weekly,
            weekday: Some(1),
            month_day: None,
        });
        l.today = Some("not a date".into());
        assert!(db.import_phone_line(&l).is_err());
        assert!(db.phone_seen(&["p2".into()]).unwrap().is_empty());
        assert!(db.recent_entries(10).unwrap().is_empty());
        l.today = Some("2025-11-18".into());
        let id = db.import_phone_line(&l).unwrap();
        assert!(db.schedule_of_entry(id).unwrap().is_some());
    }

    #[test]
    fn a_closed_phone_line_arrives_done_or_deleted() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 1_000);
        let mut a = line("p3", "ticked");
        a.done_at = Some(500);
        let ea = db.get_entry(db.import_phone_line(&a).unwrap()).unwrap();
        assert_eq!((ea.status.as_str(), ea.closed_at), ("done", Some(500)));
        assert!(!ea.inbox, "a done phone line has nothing to sort");
        let mut b = line("p4", "dropped");
        b.deleted = true;
        let eb = db.get_entry(db.import_phone_line(&b).unwrap()).unwrap();
        assert!(eb.deleted_at.is_some() && eb.status.as_str() == "done" && !eb.inbox);
    }

    #[test]
    fn confirm_skips_an_entry_changed_after_the_code_was_made() {
        let mut db = Db::open_in_memory().unwrap();
        db.set_clock(|| 1_000);
        let a = tagged(&db, "edited later");
        let b = tagged(&db, "untouched");
        let seen_a = db.get_entry(a).unwrap().modified_at;
        let seen_b = db.get_entry(b).unwrap().modified_at;
        db.set_clock(|| 2_000);
        db.update_entry(
            a,
            &EntryPatch {
                text: Some("edited later, new words".into()),
                ..Default::default()
            },
        )
        .unwrap();
        let r = db
            .phone_confirm(&[(a, Some(seen_a)), (b, Some(seen_b))], true)
            .unwrap();
        assert_eq!(r, (1, 1));
        assert!(
            db.get_entry(a).unwrap().deleted_at.is_none(),
            "the PC edit is not deleted"
        );
        assert!(db.get_entry(b).unwrap().deleted_at.is_some());
        assert_eq!(
            db.phone_outbox().unwrap().entries.len(),
            1,
            "a goes out again: the tag stays"
        );
    }
}
