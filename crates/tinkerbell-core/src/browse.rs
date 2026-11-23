//! The main window's list: one query for list choice, text search and sort.

use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use crate::db::{Db, Result};
use crate::entry::{Entry, Status};
use crate::folder::FolderKind;
use crate::review::{BriefWindow, Reason};

/// Shown in place of the text of a private entry until it is revealed (C8).
pub const PRIVATE_PLACEHOLDER: &str = "Private entry";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "snake_case")]
pub enum List {
    /// Entries flagged inbox that are still open or waiting, and everything that needs
    /// attention (due, snooze ended, untouched for too long; see `review`).
    Inbox,
    Open,
    Waiting,
    /// Done and dropped, closed within the last 30 days.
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
pub enum Sort {
    /// Newest first.
    #[default]
    Created,
    /// Last changed first.
    Modified,
    /// Open, waiting, done, dropped.
    Status,
    /// First tag name, A to Z; untagged entries last.
    Tag,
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
#[derive(Debug, Clone, Serialize)]
pub struct Row {
    #[serde(flatten)]
    pub entry: Entry,
    pub tags: Vec<String>,
    pub persons: Vec<String>,
}

impl Db {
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
            // "All open": everything not done, dropped or deleted. Closed entries stay searchable.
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
            self.search(query)?
        };
        let cutoff = self.now() - self.rules.get().closed_hide_days * 24 * 3600;
        let searching = !query.trim().is_empty();
        let mut rows = Vec::new();
        // Important entries that are due go to the top, whatever the sort.
        let mut top: HashSet<i64> = HashSet::new();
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
                entry,
                tags,
                persons,
            });
        }
        sort_rows(&mut rows, sort, searching);
        // Stable: inside each group the chosen sort stays.
        rows.sort_by_key(|r| !top.contains(&r.entry.id));
        if brief.is_some() {
            rows.sort_by_key(|r| groups.get(&r.entry.id).copied());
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
