-- The tag phone lines carry is now FromPhone (it was PhoneDrop), the twin of ToPhone.
-- With no FromPhone yet the tag is renamed; with both, the links move over and the old tag goes.
UPDATE tag SET name = 'FromPhone'
 WHERE name = 'PhoneDrop' COLLATE NOCASE AND deleted_at IS NULL
   AND NOT EXISTS (SELECT 1 FROM tag WHERE name = 'FromPhone' COLLATE NOCASE AND deleted_at IS NULL);

INSERT OR IGNORE INTO entry_tag (entry_id, tag_id)
SELECT et.entry_id, (SELECT id FROM tag WHERE name = 'FromPhone' COLLATE NOCASE AND deleted_at IS NULL)
  FROM entry_tag et JOIN tag t ON t.id = et.tag_id
 WHERE t.name = 'PhoneDrop' COLLATE NOCASE AND t.deleted_at IS NULL
   AND EXISTS (SELECT 1 FROM tag WHERE name = 'FromPhone' COLLATE NOCASE AND deleted_at IS NULL);

DELETE FROM entry_tag WHERE tag_id IN (SELECT id FROM tag WHERE name = 'PhoneDrop' COLLATE NOCASE AND deleted_at IS NULL)
   AND EXISTS (SELECT 1 FROM tag WHERE name = 'FromPhone' COLLATE NOCASE AND deleted_at IS NULL);

UPDATE tag SET deleted_at = CAST(strftime('%s', 'now') AS INTEGER)
 WHERE name = 'PhoneDrop' COLLATE NOCASE AND deleted_at IS NULL
   AND EXISTS (SELECT 1 FROM tag WHERE name = 'FromPhone' COLLATE NOCASE AND deleted_at IS NULL);
