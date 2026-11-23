fn main() {
    // The day this exe was built (days since 1970), for the offline update nudge.
    let secs = std::env::var("SOURCE_DATE_EPOCH")
        .ok()
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or_else(|| {
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map_or(0, |d| d.as_secs())
        });
    println!("cargo:rustc-env=TB_BUILD_DAY={}", secs / 86_400);
    tauri_build::build();
}
