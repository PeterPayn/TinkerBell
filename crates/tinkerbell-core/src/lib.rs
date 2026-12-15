//! TinkerBell core: domain logic with no UI. Fully unit-tested.

pub mod api;
pub mod attachment;
pub mod batch;
pub mod browse;
pub mod celebrate;
pub mod crypt;
pub mod db;
pub mod dbfile;
pub mod detail;
pub mod entry;
pub mod folder;
pub mod holidays;
pub mod ics;
pub mod import;
pub mod llm_batch;
pub mod palette;
pub mod person;
pub mod phone;
pub mod phone_sync;
pub mod prefs;
pub mod recurrence;
pub mod review;
pub mod safety;
pub mod settings;
pub mod smart;
pub mod sync;
pub mod sync_file;
pub mod system;
pub mod tag;
pub mod update;
pub mod view;
pub mod wifi;
pub mod window_state;

pub use db::{Db, DbError, SCHEMA_VERSION};
