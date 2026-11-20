-- Saved views: a named filter (status, tags, people, folders) listed in the sidebar.
-- The filter is stored as JSON in `spec`. Deleting a view is soft, so Undo can bring it back.
CREATE TABLE saved_view (
    id         INTEGER PRIMARY KEY,
    name       TEXT NOT NULL,
    spec       TEXT NOT NULL,
    position   INTEGER NOT NULL DEFAULT 0,
    deleted_at INTEGER
);
CREATE UNIQUE INDEX saved_view_unique_name
    ON saved_view (name COLLATE NOCASE)
    WHERE deleted_at IS NULL;

CREATE TRIGGER saved_view_position_last AFTER INSERT ON saved_view BEGIN
    UPDATE saved_view SET position = (SELECT ifnull(max(position), 0) + 1 FROM saved_view) WHERE id = new.id;
END;
