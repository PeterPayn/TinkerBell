-- Persons get their own color, picked like a tag color (palette.rs).
-- Existing persons get theirs at the next start.
ALTER TABLE person ADD COLUMN color TEXT;
