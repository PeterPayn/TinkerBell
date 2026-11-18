-- App preferences that the user changes in the UI (eye buttons, autostart).
-- One row per key; unknown keys are ignored, so an older exe can read a newer file.
CREATE TABLE prefs (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
