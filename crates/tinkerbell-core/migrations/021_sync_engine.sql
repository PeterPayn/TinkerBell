-- Sync engine (PF2): a global `uid` for entries, tags, people and folders, so two devices name the same thing alike,
-- and per-partner state: when we last sent and received, the agreed state of every linked entry, open conflicts.
ALTER TABLE entry ADD COLUMN uid TEXT;
ALTER TABLE tag ADD COLUMN uid TEXT;
ALTER TABLE person ADD COLUMN uid TEXT;
ALTER TABLE folder ADD COLUMN uid TEXT;
UPDATE entry SET uid = lower(hex(randomblob(16)));
UPDATE tag SET uid = lower(hex(randomblob(16)));
UPDATE person SET uid = lower(hex(randomblob(16)));
UPDATE folder SET uid = lower(hex(randomblob(16)));
CREATE UNIQUE INDEX entry_uid ON entry (uid);
CREATE UNIQUE INDEX tag_uid ON tag (uid);
CREATE UNIQUE INDEX person_uid ON person (uid);
CREATE UNIQUE INDEX folder_uid ON folder (uid);

-- Rows made later get their uid at insert, so no insert site has to know about it.
CREATE TRIGGER entry_uid_new AFTER INSERT ON entry WHEN new.uid IS NULL BEGIN
    UPDATE entry SET uid = lower(hex(randomblob(16))) WHERE id = new.id;
END;
CREATE TRIGGER tag_uid_new AFTER INSERT ON tag WHEN new.uid IS NULL BEGIN
    UPDATE tag SET uid = lower(hex(randomblob(16))) WHERE id = new.id;
END;
CREATE TRIGGER person_uid_new AFTER INSERT ON person WHEN new.uid IS NULL BEGIN
    UPDATE person SET uid = lower(hex(randomblob(16))) WHERE id = new.id;
END;
CREATE TRIGGER folder_uid_new AFTER INSERT ON folder WHEN new.uid IS NULL BEGIN
    UPDATE folder SET uid = lower(hex(randomblob(16))) WHERE id = new.id;
END;

CREATE TABLE sync_partner (
    device_id     TEXT PRIMARY KEY,
    name          TEXT NOT NULL DEFAULT '',
    last_sent     INTEGER,
    last_received INTEGER
);
-- One row per linked entry and partner. `base` is the field set both sides last agreed on (null until the first
-- answer); `peer_hash` is what the partner last showed it holds. A row existing means the entry is linked.
CREATE TABLE sync_base (
    partner   TEXT NOT NULL REFERENCES sync_partner (device_id),
    uid       TEXT NOT NULL,
    base      TEXT,
    peer_hash TEXT,
    PRIMARY KEY (partner, uid)
);
-- A field both sides changed to different values. Our value stays until the user decides.
CREATE TABLE sync_conflict (
    partner TEXT NOT NULL REFERENCES sync_partner (device_id),
    uid     TEXT NOT NULL,
    field   TEXT NOT NULL,
    remote  TEXT NOT NULL,
    at      INTEGER NOT NULL,
    PRIMARY KEY (partner, uid, field)
);
