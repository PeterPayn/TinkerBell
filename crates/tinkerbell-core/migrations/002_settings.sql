-- All app settings, one row per key (value as text). Replaces tinkerbell.toml
-- and window-state.json; both are read once on the first start and then unused.
-- Unknown keys are ignored, so an older exe can read a newer file.
CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
