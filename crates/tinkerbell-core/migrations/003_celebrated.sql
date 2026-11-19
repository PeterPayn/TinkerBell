-- End-of-day celebration: when a done entry was last celebrated.
-- NULL = not celebrated yet. Reopening and closing again clears it.
ALTER TABLE entry ADD COLUMN celebrated_at INTEGER;
