-- RV7 (2026-11-24): the data model matches the decisions of the deep review.

-- 1. Drop is removed. A dropped entry becomes done and deleted (restorable from Deleted);
--    it was deleted when it was closed. closed_at stays.
UPDATE entry
   SET deleted_at = COALESCE(deleted_at, closed_at, CAST(strftime('%s', 'now') AS INTEGER)),
       status = 'done'
 WHERE status = 'dropped';

-- 2. The ToPhone tag is always there (its twin FromPhone came with migration 016).
--    Its color is filled in when the database opens (assign_missing_colors).
INSERT INTO tag (name)
SELECT 'ToPhone'
 WHERE NOT EXISTS (SELECT 1 FROM tag WHERE name = 'ToPhone' COLLATE NOCASE AND deleted_at IS NULL);

-- 3. System words are not personal tags (#45). Entries carrying a live tag named after
--    a flag get the flag; then every tag with a system name goes, deleted ones too, so no
--    restore can bring one back. Tags named due:… or every:… stay: no date can be read from them.
UPDATE entry SET important = 1
 WHERE id IN (SELECT et.entry_id FROM entry_tag et JOIN tag t ON t.id = et.tag_id
               WHERE t.deleted_at IS NULL AND lower(t.name) = 'important');
UPDATE entry SET private = 1
 WHERE id IN (SELECT et.entry_id FROM entry_tag et JOIN tag t ON t.id = et.tag_id
               WHERE t.deleted_at IS NULL AND lower(t.name) = 'private');
UPDATE entry SET inbox = 1
 WHERE id IN (SELECT et.entry_id FROM entry_tag et JOIN tag t ON t.id = et.tag_id
               WHERE t.deleted_at IS NULL AND lower(t.name) IN ('review', 'inbox'));
DELETE FROM entry_tag
 WHERE tag_id IN (SELECT id FROM tag WHERE lower(name) IN ('important', 'private', 'review', 'inbox'));
DELETE FROM tag WHERE lower(name) IN ('important', 'private', 'review', 'inbox');
