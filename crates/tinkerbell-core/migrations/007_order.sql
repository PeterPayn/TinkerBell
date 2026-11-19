-- A hand-made order for tags and persons (drag to reorder). Until now both
-- were sorted by name, so the start order is the name order. New rows go last.
ALTER TABLE tag ADD COLUMN position INTEGER NOT NULL DEFAULT 0;
ALTER TABLE person ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

UPDATE tag SET position = (
    SELECT count(*) FROM tag o
    WHERE o.name COLLATE NOCASE < tag.name COLLATE NOCASE
       OR (o.name COLLATE NOCASE = tag.name COLLATE NOCASE AND o.id < tag.id));
UPDATE person SET position = (
    SELECT count(*) FROM person o
    WHERE o.name COLLATE NOCASE < person.name COLLATE NOCASE
       OR (o.name COLLATE NOCASE = person.name COLLATE NOCASE AND o.id < person.id));

CREATE TRIGGER tag_position_last AFTER INSERT ON tag BEGIN
    UPDATE tag SET position = (SELECT ifnull(max(position), 0) + 1 FROM tag) WHERE id = new.id;
END;
CREATE TRIGGER person_position_last AFTER INSERT ON person BEGIN
    UPDATE person SET position = (SELECT ifnull(max(position), 0) + 1 FROM person) WHERE id = new.id;
END;
