# Recipe: check the Tauri app crate in the Linux workspace

Why: `tinkerbell-app` needs GTK and WebKit headers to compile. Without them `cargo clippy --workspace` dies in `gdk-sys`. With them, the crate is checked here, not first in CI.

## Once per session (about 2 min)

```
apt-get update -qq
apt-get install -y -qq libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
```

Do not add `libsoup-3.0-dev`; it is pulled in already and the name fails.

## Check

```
npm run build --prefix ui          # the crate needs ui/dist
cargo clippy -p tinkerbell-app --all-targets -- -D warnings
```

Or `make check` (the whole workspace, about 30 min; only on the owner's yes, see `CLAUDE.md`).

## What this does not cover

Code under `#[cfg(windows)]` (autostart registry entry, message box, hotkey focus, hide from capture) is not compiled on Linux. Only CI's Windows build checks it. Say so in the report, and keep that code small and plain.
