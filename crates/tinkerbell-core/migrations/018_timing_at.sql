-- When the follow-up date or the snooze last changed (owner decision 2026-11-23). Only such a
-- change settles a snooze that ran out; editing text, description or tags does not.
-- Existing entries: the latest such change in the history, else when the entry was made.
ALTER TABLE entry ADD COLUMN timing_at INTEGER NOT NULL DEFAULT 0;
UPDATE entry SET timing_at = COALESCE(
    (SELECT MAX(h.at) FROM history h
      WHERE h.entry_id = entry.id AND h.field IN ('follow_up_at', 'snooze_until', 'snooze_never')),
    created_at);
