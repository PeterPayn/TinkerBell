-- Folders group tags, and (separately) persons, in the sidebar. A folder is
-- not a tag: entries are never attached to it. A tag or person sits in at most
-- one folder; deleting a folder (soft) sends its members back to the top level.
CREATE TABLE folder (
    id         INTEGER PRIMARY KEY,
    kind       TEXT NOT NULL CHECK (kind IN ('tag', 'person')),
    name       TEXT NOT NULL,
    position   INTEGER NOT NULL DEFAULT 0,
    collapsed  INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER
);
CREATE UNIQUE INDEX folder_unique_name
    ON folder (kind, name COLLATE NOCASE)
    WHERE deleted_at IS NULL;

CREATE TRIGGER folder_position_last AFTER INSERT ON folder BEGIN
    UPDATE folder SET position = (SELECT ifnull(max(position), 0) + 1 FROM folder) WHERE id = new.id;
END;

ALTER TABLE tag ADD COLUMN folder_id INTEGER REFERENCES folder (id);
ALTER TABLE person ADD COLUMN folder_id INTEGER REFERENCES folder (id);
