-- Two-way phone sync (docs/phone-capture.md, "Two-way sync"). `synced_at` is the
-- entry's `modified_at` as it was when the phone and the laptop last agreed on
-- this line. A later `modified_at` means the laptop changed the entry since.
ALTER TABLE phone_import ADD COLUMN synced_at INTEGER;
UPDATE phone_import SET synced_at = imported_at;
