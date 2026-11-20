-- Tags are a flat list: no tag inside a tag (folders group them instead).
-- 1. A child tag without a color takes its parent's, so nothing changes in the look.
-- 2. Tags that would now share a name (same name under different parents) get
--    their id in brackets; the first of each name keeps it.
-- 3. The table is rebuilt without `parent_id`. SQLite cannot drop a column that
--    sits in an index and a foreign key.
UPDATE tag SET color = (SELECT p.color FROM tag p WHERE p.id = tag.parent_id)
 WHERE color IS NULL AND parent_id IS NOT NULL;
UPDATE tag SET color = (SELECT p.color FROM tag p WHERE p.id = tag.parent_id)
 WHERE color IS NULL AND parent_id IS NOT NULL;
UPDATE tag SET color = (SELECT p.color FROM tag p WHERE p.id = tag.parent_id)
 WHERE color IS NULL AND parent_id IS NOT NULL;

UPDATE tag SET name = name || ' (' || id || ')'
 WHERE deleted_at IS NULL
   AND id NOT IN (SELECT min(id) FROM tag WHERE deleted_at IS NULL GROUP BY lower(name));

CREATE TABLE tag_flat (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    color      TEXT,
    pinned     INTEGER NOT NULL DEFAULT 0,
    use_count  INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER,
    position   INTEGER NOT NULL DEFAULT 0,
    hidden     INTEGER NOT NULL DEFAULT 0,
    folder_id  INTEGER REFERENCES folder (id)
);
INSERT INTO tag_flat (id, name, color, pinned, use_count, deleted_at, position, hidden, folder_id)
SELECT id, name, color, pinned, use_count, deleted_at, position, hidden, folder_id FROM tag;
DROP TABLE tag;
ALTER TABLE tag_flat RENAME TO tag;
CREATE UNIQUE INDEX tag_unique_name ON tag (name COLLATE NOCASE) WHERE deleted_at IS NULL;
CREATE TRIGGER tag_position_last AFTER INSERT ON tag BEGIN
    UPDATE tag SET position = (SELECT ifnull(max(position), 0) + 1 FROM tag) WHERE id = new.id;
END;
