-- Hidden tags and persons: out of the sidebar list and off Spark's chips until
-- shown again. Typing them still works. Nothing else about them changes.
ALTER TABLE tag ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
ALTER TABLE person ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;
