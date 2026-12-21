-- The phone keeps its own changes to this task and sends none of them to the PC; PC changes still arrive there.
ALTER TABLE sync_base ADD COLUMN one_way INTEGER NOT NULL DEFAULT 0;
-- Tasks the user took off the phone ("Remove from phone"). The message tells the partner to stop linking them, so a
-- task made on the phone stays off until it is put on the phone again.
CREATE TABLE sync_left (
    partner TEXT NOT NULL,
    uid     TEXT NOT NULL,
    PRIMARY KEY (partner, uid)
);
