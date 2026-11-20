-- Tags are a flat list: no tag inside a tag (folders group them instead).
-- 1. A child tag without a color takes its parent's, so nothing changes in the look.
-- 2. The same name under different parents was the same tag all along: the later
--    ones are merged into the first of that name (entry links, use count and
--    pin move over; no entry loses its tag).
-- 3. The table is rebuilt without `parent_id`. SQLite cannot drop a column that
--    sits in an index and a foreign key.
UPDATE tag SET color = (SELECT p.color FROM tag p WHERE p.id = tag.parent_id)
 WHERE color IS NULL AND parent_id IS NOT NULL;
UPDATE tag SET color = (SELECT p.color FROM tag p WHERE p.id = tag.parent_id)
 WHERE color IS NULL AND parent_id IS NOT NULL;
UPDATE tag SET color = (SELECT p.color FROM tag p WHERE p.id = tag.parent_id)
 WHERE color IS NULL AND parent_id IS NOT NULL;

CREATE TEMP TABLE tag_merge AS
SELECT t.id AS dupe,
       (SELECT min(k.id) FROM tag k WHERE k.deleted_at IS NULL AND lower(k.name) = lower(t.name)) AS keep
  FROM tag t
 WHERE t.deleted_at IS NULL
   AND t.id != (SELECT min(k.id) FROM tag k WHERE k.deleted_at IS NULL AND lower(k.name) = lower(t.name));
INSERT OR IGNORE INTO entry_tag (entry_id, tag_id)
SELECT et.entry_id, m.keep FROM entry_tag et JOIN tag_merge m ON m.dupe = et.tag_id;
UPDATE tag SET use_count = use_count + ifnull((SELECT sum(d.use_count) FROM tag d JOIN tag_merge m ON m.dupe = d.id WHERE m.keep = tag.id), 0),
               pinned = max(pinned, ifnull((SELECT max(d.pinned) FROM tag d JOIN tag_merge m ON m.dupe = d.id WHERE m.keep = tag.id), 0))
 WHERE id IN (SELECT keep FROM tag_merge);
DELETE FROM entry_tag WHERE tag_id IN (SELECT dupe FROM tag_merge);
DELETE FROM tag WHERE id IN (SELECT dupe FROM tag_merge);
DROP TABLE tag_merge;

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
