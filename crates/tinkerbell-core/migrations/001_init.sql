CREATE TABLE meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

CREATE TABLE entry (
    id            INTEGER PRIMARY KEY,
    text          TEXT NOT NULL,
    description   TEXT NOT NULL DEFAULT '',
    status        TEXT NOT NULL DEFAULT 'open'
                  CHECK (status IN ('open', 'waiting', 'done', 'dropped')),
    handed_to     TEXT,
    follow_up_at  INTEGER,
    private       INTEGER NOT NULL DEFAULT 0,
    inbox         INTEGER NOT NULL DEFAULT 1,
    snooze_until  INTEGER,
    snooze_never  INTEGER NOT NULL DEFAULT 0,
    source        TEXT NOT NULL DEFAULT 'spark',
    created_at    INTEGER NOT NULL,
    modified_at   INTEGER NOT NULL,
    closed_at     INTEGER,
    deleted_at    INTEGER
);
CREATE INDEX entry_status ON entry (status) WHERE deleted_at IS NULL;
CREATE INDEX entry_follow_up ON entry (follow_up_at) WHERE deleted_at IS NULL;

CREATE TABLE tag (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    parent_id  INTEGER REFERENCES tag (id),
    color      TEXT,
    pinned     INTEGER NOT NULL DEFAULT 0,
    use_count  INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER
);
CREATE UNIQUE INDEX tag_unique_name
    ON tag (ifnull(parent_id, 0), name COLLATE NOCASE)
    WHERE deleted_at IS NULL;

CREATE TABLE entry_tag (
    entry_id INTEGER NOT NULL REFERENCES entry (id),
    tag_id   INTEGER NOT NULL REFERENCES tag (id),
    PRIMARY KEY (entry_id, tag_id)
);
CREATE INDEX entry_tag_tag ON entry_tag (tag_id);

CREATE TABLE history (
    id       INTEGER PRIMARY KEY,
    entry_id INTEGER NOT NULL REFERENCES entry (id),
    at       INTEGER NOT NULL,
    field    TEXT NOT NULL,
    old      TEXT,
    new      TEXT
);
CREATE INDEX history_entry ON history (entry_id, at);

CREATE TABLE import_item (
    source      TEXT NOT NULL,
    source_key  TEXT NOT NULL,
    raw         TEXT NOT NULL,
    imported_at INTEGER NOT NULL,
    entry_id    INTEGER REFERENCES entry (id),
    PRIMARY KEY (source, source_key)
);

CREATE VIRTUAL TABLE entry_fts USING fts5 (
    text, description,
    content = 'entry', content_rowid = 'id'
);
CREATE TRIGGER entry_fts_insert AFTER INSERT ON entry BEGIN
    INSERT INTO entry_fts (rowid, text, description)
    VALUES (new.id, new.text, new.description);
END;
CREATE TRIGGER entry_fts_delete AFTER DELETE ON entry BEGIN
    INSERT INTO entry_fts (entry_fts, rowid, text, description)
    VALUES ('delete', old.id, old.text, old.description);
END;
CREATE TRIGGER entry_fts_update AFTER UPDATE OF text, description ON entry BEGIN
    INSERT INTO entry_fts (entry_fts, rowid, text, description)
    VALUES ('delete', old.id, old.text, old.description);
    INSERT INTO entry_fts (rowid, text, description)
    VALUES (new.id, new.text, new.description);
END;
