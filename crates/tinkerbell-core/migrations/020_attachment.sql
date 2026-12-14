CREATE TABLE attachment (
    uid TEXT PRIMARY KEY,
    entry_id INTEGER NOT NULL REFERENCES entry(id),
    name TEXT NOT NULL,
    media_type TEXT NOT NULL,
    size INTEGER NOT NULL CHECK(size >= 0),
    sha256 TEXT NOT NULL,
    origin_device TEXT NOT NULL,
    added_at INTEGER NOT NULL,
    deleted_at INTEGER
);
CREATE INDEX attachment_entry ON attachment(entry_id, deleted_at);
CREATE INDEX attachment_hash ON attachment(sha256);
