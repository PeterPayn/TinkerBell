-- The Important flag: a smart tag like Inbox and Private. Important entries
-- that are due go to the top of the lists.
ALTER TABLE entry ADD COLUMN important INTEGER NOT NULL DEFAULT 0;
