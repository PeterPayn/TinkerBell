-- Persons (`+Name`): a flat list like tags, with no tree and no color.
-- A person is attached to entries many-to-many. Deleting is soft, so a
-- restore brings the links back.
CREATE TABLE person (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    use_count  INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER
);
CREATE UNIQUE INDEX person_unique_name
    ON person (name COLLATE NOCASE)
    WHERE deleted_at IS NULL;

CREATE TABLE entry_person (
    entry_id  INTEGER NOT NULL REFERENCES entry (id),
    person_id INTEGER NOT NULL REFERENCES person (id),
    PRIMARY KEY (entry_id, person_id)
);
CREATE INDEX entry_person_person ON entry_person (person_id);
