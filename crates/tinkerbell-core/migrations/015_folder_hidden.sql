-- A folder can be hidden from the sidebar like a tag or person. The tags inside keep their own state.
ALTER TABLE folder ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
