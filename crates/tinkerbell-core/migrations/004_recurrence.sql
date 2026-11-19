-- Recurring entries: one row per schedule (fixed dates, not completion-based).
-- Copies are normal entries that point back with entry.recurrence_id.
CREATE TABLE recurrence (
    id        INTEGER PRIMARY KEY,
    kind      TEXT NOT NULL CHECK (kind IN ('daily', 'weekdays', 'weekly', 'monthly')),
    weekday   INTEGER,               -- weekly: 0 = Sunday .. 6 = Saturday
    month_day INTEGER,               -- monthly: 1..31 (short months use their last day)
    next_date TEXT NOT NULL,         -- local "YYYY-MM-DD" of the next copy
    paused    INTEGER NOT NULL DEFAULT 0,
    asked     INTEGER NOT NULL DEFAULT 0  -- the pile-up question was answered
);
ALTER TABLE entry ADD COLUMN recurrence_id INTEGER REFERENCES recurrence (id);
CREATE INDEX entry_recurrence ON entry (recurrence_id) WHERE recurrence_id IS NOT NULL;
