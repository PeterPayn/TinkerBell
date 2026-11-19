-- Lines that came in from the phone (Pocket Spark). The phone id is kept so
-- scanning the same batch again changes nothing, also after a restart or update.
CREATE TABLE phone_import (
    phone_id    TEXT PRIMARY KEY,
    entry_id    INTEGER NOT NULL,
    imported_at INTEGER NOT NULL
);
