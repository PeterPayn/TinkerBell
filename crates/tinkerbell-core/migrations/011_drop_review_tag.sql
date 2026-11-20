-- Review and Inbox are one list now, called Inbox. A tag named "review" (made by hand)
-- goes away: its entries land in the Inbox so nothing is lost, its child tags move up.
UPDATE entry SET inbox = 1
 WHERE id IN (SELECT et.entry_id FROM entry_tag et
              JOIN tag t ON t.id = et.tag_id
              WHERE lower(t.name) = 'review');
UPDATE tag SET parent_id = NULL
 WHERE parent_id IN (SELECT id FROM tag WHERE lower(name) = 'review');
DELETE FROM entry_tag WHERE tag_id IN (SELECT id FROM tag WHERE lower(name) = 'review');
DELETE FROM tag WHERE lower(name) = 'review';
