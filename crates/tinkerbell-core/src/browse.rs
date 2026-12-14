//! The main window's list: one query for list choice, text search and sort.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::db::{Db, Result};
use crate::entry::{Entry, Status};
use crate::folder::FolderKind;
use crate::review::{BriefWindow, Reason, brief_rank};

/// Shown in place of the text of a private entry until it is revealed (C8).
pub const PRIVATE_PLACEHOLDER: &str = "Private entry";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
#[derive(ts_rs::TS)]
pub enum List {
    /// Entries flagged inbox that are still open or waiting, and everything that needs
    /// attention (due, snooze ended, untouched for too long; see `review`).
    Inbox,
    Open,
    Waiting,
    /// Done, closed within the last 30 days.
    Done,
    /// Everything that is not deleted.
    #[default]
    All,
    /// Soft-deleted entries, kept for restore.
    Deleted,
    /// Today's morning brief; needs a `BriefWindow` (see `browse_brief`).
    Brief,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
#[derive(ts_rs::TS)]
pub enum Sort {
    /// Newest first.
    #[default]
    Created,
    /// Last changed first.
    Modified,
    /// Open, waiting, done.
    Status,
    /// First tag name, A to Z; untagged entries last.
    Tag,
    /// Soonest due first, like the Today panel; entries without a time by last change, oldest first.
    Due,
}

/// Hide the text of a private entry until it is revealed (C8).
pub(crate) fn mask_private(entry: &mut Entry) {
    if entry.private {
        entry.text = PRIVATE_PLACEHOLDER.to_string();
        entry.description = String::new();
    }
}

/// One list row: the entry plus its tag and person names. Private text is
/// withheld, and so are the person names (the filter still counts them).
#[derive(Debug, Clone, Serialize, ts_rs::TS)]
pub struct Row {
    #[serde(flatten)]
    pub entry: Entry,
    pub tags: Vec<String>,
    pub persons: Vec<String>,
    pub attachment_count: i64,
}

#[derive(Debug, Serialize)]
pub struct ListCounts {
    pub all: usize,
    pub inbox: usize,
    pub open: usize,
    pub waiting: usize,
    pub done: usize,
    pub deleted: usize,
}

impl Db {
    /// Sidebar counts use one transport call and the same filter semantics as browse.
    pub fn list_counts(
        &self,
        tag_ids: &[i64],
        person_ids: &[i64],
        tag_folder_ids: &[i64],
        person_folder_ids: &[i64],
    ) -> Result<ListCounts> {
        let cutoff = self.now() - self.rules.get().closed_hide_days * 24 * 3600;
        if tag_ids.is_empty()
            && person_ids.is_empty()
            && tag_folder_ids.is_empty()
            && person_folder_ids.is_empty()
        {
            let (all, open, waiting, done, deleted): (i64, i64, i64, i64, i64) =
                self.conn.query_row(
                    "SELECT
                     COUNT(CASE WHEN deleted_at IS NULL AND status IN ('open','waiting') THEN 1 END),
                     COUNT(CASE WHEN deleted_at IS NULL AND status = 'open' THEN 1 END),
                     COUNT(CASE WHEN deleted_at IS NULL AND status = 'waiting' THEN 1 END),
                     COUNT(CASE WHEN deleted_at IS NULL AND status IN ('done','dropped') AND closed_at >= ?1 THEN 1 END),
                     COUNT(CASE WHEN deleted_at IS NOT NULL THEN 1 END)
                     FROM entry",
                    [cutoff], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
                )?;
            let inbox = self
                .list_entries(None)?
                .iter()
                .filter(|e| self.in_list(List::Inbox, e, cutoff, false))
                .count();
            return Ok(ListCounts {
                all: all as usize,
                inbox,
                open: open as usize,
                waiting: waiting as usize,
                done: done as usize,
                deleted: deleted as usize,
            });
        }
        let tag_groups: Vec<HashSet<i64>> = tag_folder_ids
            .iter()
            .map(|&id| self.folder_member_ids(FolderKind::Tag, id))
            .collect::<Result<_>>()?;
        let person_groups: Vec<HashSet<i64>> = person_folder_ids
            .iter()
            .map(|&id| self.folder_member_ids(FolderKind::Person, id))
            .collect::<Result<_>>()?;
        let tag_links: HashSet<(i64, i64)> = {
            let mut q = self
                .conn
                .prepare("SELECT entry_id, tag_id FROM entry_tag")?;
            let rows = q.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
            rows.collect::<std::result::Result<_, _>>()?
        };
        let person_links: HashSet<(i64, i64)> = {
            let mut q = self
                .conn
                .prepare("SELECT entry_id, person_id FROM entry_person")?;
            let rows = q.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?;
            rows.collect::<std::result::Result<_, _>>()?
        };
        let matches = |id| {
            tag_ids.iter().all(|&tag| tag_links.contains(&(id, tag)))
                && person_ids
                    .iter()
                    .all(|&person| person_links.contains(&(id, person)))
                && tag_groups
                    .iter()
                    .all(|group| group.iter().any(|&tag| tag_links.contains(&(id, tag))))
                && person_groups.iter().all(|group| {
                    group
                        .iter()
                        .any(|&person| person_links.contains(&(id, person)))
                })
        };
        let mut counts = ListCounts {
            all: 0,
            inbox: 0,
            open: 0,
            waiting: 0,
            done: 0,
            deleted: 0,
        };
        for e in self
            .list_entries(None)?
            .into_iter()
            .chain(self.deleted_entries()?)
        {
            if !matches(e.id) {
                continue;
            }
            if e.deleted_at.is_some() {
                counts.deleted += 1;
                continue;
            }
            if self.in_list(List::All, &e, cutoff, false) {
                counts.all += 1;
            }
            if self.in_list(List::Inbox, &e, cutoff, false) {
                counts.inbox += 1;
            }
            if self.in_list(List::Open, &e, cutoff, false) {
                counts.open += 1;
            }
            if self.in_list(List::Waiting, &e, cutoff, false) {
                counts.waiting += 1;
            }
            if self.in_list(List::Done, &e, cutoff, false) {
                counts.done += 1;
            }
        }
        Ok(counts)
    }
    /// One entry as a list row, whatever list it sits in (deleted included).
    /// The main window pins it on top when it is opened from outside the list.
    pub fn row(&self, id: i64) -> Result<Row> {
        let mut entry = self.get_entry(id)?;
        let tags = self
            .tags_of_entry(id)?
            .into_iter()
            .map(|t| t.name)
            .collect();
        let persons = if entry.private {
            Vec::new()
        } else {
            self.persons_of_entry(id)?
                .into_iter()
                .map(|p| p.name)
                .collect()
        };
        mask_private(&mut entry);
        Ok(Row {
            attachment_count: self.attachment_count(id)?,
            entry,
            tags,
            persons,
        })
    }

    /// Whether `entry` belongs to `list`. `searching` lets closed entries into All open.
    fn in_list(&self, list: List, entry: &Entry, cutoff: i64, searching: bool) -> bool {
        match list {
            List::Inbox => {
                (entry.inbox && !entry.status.is_closed()) || self.review_reason(entry).is_some()
            }
            List::Open => entry.status == Status::Open,
            List::Waiting => entry.status == Status::Waiting,
            List::Done => entry.status.is_closed() && entry.closed_at.unwrap_or(0) >= cutoff,
            // "All open": everything not done or deleted. Closed entries stay searchable.
            List::All => searching || !entry.status.is_closed(),
            List::Deleted => true,
            // Only `browse_brief` knows the day; without it the brief is empty.
            List::Brief => false,
        }
    }

    /// Ids of the entries in `list`, no search. The sidebar counts follow the selected status.
    pub fn list_entry_ids(&self, list: List) -> Result<HashSet<i64>> {
        let found = if list == List::Deleted {
            self.deleted_entries()?
        } else {
            self.list_entries(None)?
        };
        let cutoff = self.now() - self.rules.get().closed_hide_days * 24 * 3600;
        Ok(found
            .iter()
            .filter(|e| self.in_list(list, e, cutoff, false))
            .map(|e| e.id)
            .collect())
    }

    /// Entries for the main window. A blank `query` means no search. With
    /// `tag_ids`, an entry must sit in every one of those tags or below it.
    pub fn browse(&self, list: List, query: &str, sort: Sort, tag_ids: &[i64]) -> Result<Vec<Row>> {
        self.browse_with(list, query, sort, tag_ids, &[])
    }

    /// Like `browse`, and an entry must also carry every one of `person_ids`.
    /// Persons are a flat list: no children, no inheritance.
    pub fn browse_with(
        &self,
        list: List,
        query: &str,
        sort: Sort,
        tag_ids: &[i64],
        person_ids: &[i64],
    ) -> Result<Vec<Row>> {
        self.browse_filtered(list, query, sort, tag_ids, person_ids, &[], &[])
    }

    /// Like `browse_with`, plus folder filters. A folder filter is an OR over the
    /// tags (or persons) inside the folder: the entry must carry at least one of
    /// them. Several folders, tags and persons all combine with AND.
    #[allow(clippy::too_many_arguments)]
    pub fn browse_filtered(
        &self,
        list: List,
        query: &str,
        sort: Sort,
        tag_ids: &[i64],
        person_ids: &[i64],
        tag_folder_ids: &[i64],
        person_folder_ids: &[i64],
    ) -> Result<Vec<Row>> {
        self.browse_inner(
            list,
            query,
            sort,
            [tag_ids, person_ids, tag_folder_ids, person_folder_ids],
            None,
        )
    }

    /// Today's brief with the usual search, sort and filters. Rows come grouped
    /// (due, soon, untouched); inside a group the chosen sort stays.
    #[allow(clippy::too_many_arguments)]
    pub fn browse_brief(
        &self,
        w: &BriefWindow,
        query: &str,
        sort: Sort,
        tag_ids: &[i64],
        person_ids: &[i64],
        tag_folder_ids: &[i64],
        person_folder_ids: &[i64],
    ) -> Result<Vec<Row>> {
        self.browse_inner(
            List::Brief,
            query,
            sort,
            [tag_ids, person_ids, tag_folder_ids, person_folder_ids],
            Some(w),
        )
    }

    fn browse_inner(
        &self,
        list: List,
        query: &str,
        sort: Sort,
        [tag_ids, person_ids, tag_folder_ids, person_folder_ids]: [&[i64]; 4],
        brief: Option<&BriefWindow>,
    ) -> Result<Vec<Row>> {
        let seen = match brief {
            Some(w) => self.brief_seen(w.today_end)?,
            None => HashSet::new(),
        };
        let mut groups: std::collections::HashMap<i64, u8> = Default::default();
        let tag_groups: Vec<HashSet<i64>> = tag_folder_ids
            .iter()
            .map(|&f| self.folder_member_ids(FolderKind::Tag, f))
            .collect::<Result<_>>()?;
        let person_groups: Vec<HashSet<i64>> = person_folder_ids
            .iter()
            .map(|&f| self.folder_member_ids(FolderKind::Person, f))
            .collect::<Result<_>>()?;
        let wanted: Vec<HashSet<i64>> = tag_ids
            .iter()
            .map(|&id| Ok(HashSet::from([id])))
            .collect::<Result<_>>()?;
        let found = if list == List::Deleted {
            self.deleted_entries()?
        } else if query.trim().is_empty() {
            self.list_entries(None)?
        } else {
            self.search_tagged(query)?
        };
        let cutoff = self.now() - self.rules.get().closed_hide_days * 24 * 3600;
        let searching = !query.trim().is_empty();
        let mut rows = Vec::new();
        // Important entries that are due go to the top, whatever the sort.
        let mut top: HashSet<i64> = HashSet::new();
        let attachment_counts = self.attachment_counts()?;
        for entry in found {
            let keep = match brief {
                Some(w) => match self.day_group(&entry, w, Some(&seen)) {
                    Some(g) => {
                        groups.insert(entry.id, g);
                        true
                    }
                    None => false,
                },
                None => self.in_list(list, &entry, cutoff, searching),
            };
            if !keep {
                continue;
            }
            let of_entry = self.tags_of_entry(entry.id)?;
            if !wanted
                .iter()
                .all(|set| of_entry.iter().any(|t| set.contains(&t.id)))
            {
                continue;
            }
            if !tag_groups
                .iter()
                .all(|set| of_entry.iter().any(|t| set.contains(&t.id)))
            {
                continue;
            }
            let persons = self.persons_of_entry(entry.id)?;
            if !person_ids
                .iter()
                .all(|id| persons.iter().any(|p| p.id == *id))
            {
                continue;
            }
            if !person_groups
                .iter()
                .all(|set| persons.iter().any(|p| set.contains(&p.id)))
            {
                continue;
            }
            if entry.important && self.review_reason(&entry) == Some(Reason::FollowUp) {
                top.insert(entry.id);
            }
            let tags = of_entry.into_iter().map(|t| t.name).collect();
            let persons = if entry.private {
                Vec::new()
            } else {
                persons.into_iter().map(|p| p.name).collect()
            };
            let mut entry = entry;
            mask_private(&mut entry);
            rows.push(Row {
                attachment_count: *attachment_counts.get(&entry.id).unwrap_or(&0),
                entry,
                tags,
                persons,
            });
        }
        sort_rows(&mut rows, sort, searching);
        // Stable: inside each group the chosen sort stays.
        if sort != Sort::Due {
            rows.sort_by_key(|r| !top.contains(&r.entry.id));
        }
        if brief.is_some() {
            rows.sort_by_key(|r| groups.get(&r.entry.id).copied().map(brief_rank));
        }
        Ok(rows)
    }
}

fn status_rank(s: Status) -> u8 {
    match s {
        Status::Open => 0,
        Status::Waiting => 1,
        Status::Done => 2,
        Status::Dropped => 3,
    }
}

fn sort_rows(rows: &mut [Row], sort: Sort, searching: bool) {
    // Search results arrive best match first; "created" keeps that order.
    if searching && sort == Sort::Created {
        return;
    }
    match sort {
        Sort::Created => rows.sort_by_key(|r| (-r.entry.created_at, -r.entry.id)),
        Sort::Modified => rows.sort_by_key(|r| (-r.entry.modified_at, -r.entry.id)),
        Sort::Status => rows.sort_by_key(|r| {
            (
                status_rank(r.entry.status),
                -r.entry.created_at,
                -r.entry.id,
            )
        }),
        Sort::Due => rows.sort_by_key(|r| {
            let when = r.entry.follow_up_at.or(r.entry.snooze_until);
            // Same keys as the Today panel: the time, then the id; no time: last change, then the id.
            (
                when.is_none(),
                when,
                if when.is_none() {
                    r.entry.modified_at
                } else {
                    0
                },
                r.entry.id,
            )
        }),
        Sort::Tag => rows.sort_by_key(|r| {
            (
                r.tags.is_empty(),
                r.tags.first().map(|t| t.to_lowercase()),
                -r.entry.created_at,
                -r.entry.id,
            )
        }),
    }
}

#[cfg(test)]
mod load_test {
    use super::*;
    use rusqlite::params;
    use std::time::Instant;

    #[test]
    fn counts_match_filtered_lists() {
        let db = Db::open_in_memory().unwrap();
        let tag = db.create_tag("Work").unwrap();
        let person = db.create_person("Alex").unwrap();
        let keep = db
            .create_entry_tagged("Keep", "test", &[tag], false, false, None)
            .unwrap();
        db.attach_person(keep, person).unwrap();
        let done = db
            .create_entry_tagged("Done", "test", &[tag], false, false, None)
            .unwrap();
        db.attach_person(done, person).unwrap();
        db.set_status(done, Status::Done).unwrap();
        let gone = db
            .create_entry_tagged("Gone", "test", &[tag], false, false, None)
            .unwrap();
        db.attach_person(gone, person).unwrap();
        db.delete_entry(gone).unwrap();
        let counts = db.list_counts(&[tag], &[person], &[], &[]).unwrap();
        for (list, actual) in [
            (List::All, counts.all),
            (List::Inbox, counts.inbox),
            (List::Open, counts.open),
            (List::Waiting, counts.waiting),
            (List::Done, counts.done),
            (List::Deleted, counts.deleted),
        ] {
            let expected = db
                .browse_filtered(list, "", Sort::Created, &[tag], &[person], &[], &[])
                .unwrap()
                .len();
            assert_eq!(actual, expected, "{list:?}");
        }
    }

    #[test]
    #[ignore = "run with cargo test -p tinkerbell-core -- --ignored bench"]
    fn bench_10k_refresh() {
        let db = Db::open_in_memory().unwrap();
        let tag = db.create_tag("Benchmark").unwrap();
        let person = db.create_person("Tester").unwrap();
        let tx = db.conn.unchecked_transaction().unwrap();
        for n in 0..10_000_i64 {
            tx.execute(
                "INSERT INTO entry (text, source, created_at, modified_at, timing_at,
                 status, closed_at, deleted_at, follow_up_at)
                 VALUES (?1, 'benchmark', ?2, ?2, ?2, ?3, ?4, ?5, ?6)",
                params![
                    format!("Task {n}"),
                    1_800_000_000 - n,
                    if n % 7 == 0 {
                        "done"
                    } else if n % 5 == 0 {
                        "waiting"
                    } else {
                        "open"
                    },
                    (n % 7 == 0).then_some(1_800_000_000 - n),
                    (n % 19 == 0).then_some(1_800_000_000 - n),
                    (n % 3 == 0).then_some(1_800_000_000 + n)
                ],
            )
            .unwrap();
            let id = tx.last_insert_rowid();
            if n % 2_000 == 0 {
                tx.execute(
                    "INSERT INTO recurrence (kind, next_date) VALUES ('weekly', '2027-01-01')",
                    [],
                )
                .unwrap();
                tx.execute(
                    "UPDATE entry SET recurrence_id = ?1 WHERE id = ?2",
                    params![tx.last_insert_rowid(), id],
                )
                .unwrap();
            }
            if n % 2 == 0 {
                tx.execute(
                    "INSERT INTO entry_tag (entry_id, tag_id) VALUES (?1, ?2)",
                    params![id, tag],
                )
                .unwrap();
            }
            if n % 3 == 0 {
                tx.execute(
                    "INSERT INTO entry_person (entry_id, person_id) VALUES (?1, ?2)",
                    params![id, person],
                )
                .unwrap();
            }
        }
        tx.commit().unwrap();
        let start = Instant::now();
        let rows = db
            .browse_filtered(List::Open, "", Sort::Created, &[], &[], &[], &[])
            .unwrap();
        let list = start.elapsed();
        let start = Instant::now();
        let old_counts: Vec<_> = [
            List::All,
            List::Inbox,
            List::Open,
            List::Waiting,
            List::Done,
            List::Deleted,
        ]
        .into_iter()
        .map(|list| {
            db.browse_filtered(list, "", Sort::Created, &[], &[], &[], &[])
                .unwrap()
                .len()
        })
        .collect();
        let old_count = start.elapsed();
        let start = Instant::now();
        let counts = db.list_counts(&[], &[], &[], &[]).unwrap();
        let count = start.elapsed();
        assert_eq!(
            old_counts,
            vec![
                counts.all,
                counts.inbox,
                counts.open,
                counts.waiting,
                counts.done,
                counts.deleted
            ]
        );
        let start = Instant::now();
        let tags = db.tag_counts_for(List::Open).unwrap();
        let people = db.person_counts_for(List::Open).unwrap();
        let folders = db.folder_nodes(FolderKind::Tag, List::Open).unwrap();
        let sidebar = start.elapsed();
        let start = Instant::now();
        let brief = db
            .brief(1_800_000_000 + 36_000, 1_800_000_000 + 3 * 86_400)
            .unwrap();
        let brief_time = start.elapsed();
        eprintln!(
            "10k: list={list:?} old counts={old_count:?} counts={count:?} sidebar={sidebar:?} brief={brief_time:?}; rows={} all={} tags={} people={} folders={} brief={}",
            rows.len(),
            counts.all,
            tags.len(),
            people.len(),
            folders.len(),
            brief.due.len() + brief.added.len() + brief.soon.len() + brief.untouched.len()
        );
    }
}
