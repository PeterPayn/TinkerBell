# Recipe: check the Tauri app crate in the Linux workspace

Why: `tinkerbell-app` needs GTK and WebKit headers to compile. Without them the shell check stops in a system-library build script. When the headers are available, check the shell here.

Verified 2026-12-15: restricted-workspace fallback on TinkerBell 0.14.0, Rust 1.100.1 and Node 24.24.0. Core tests: 300 passed, 1 ignored; native transport listener test, core/transport clippy, 218 JavaScript tests, Svelte diagnostics and UI build passed. Full Tauri shell compilation remained blocked by missing development libraries and package-install permissions.

## Once per session, when package installation is available

Check for the libraries first:

```sh
pkg-config --exists gtk+-3.0 webkit2gtk-4.1 ayatana-appindicator3-0.1
```

If they are missing and this workspace permits system package installation:

```sh
apt-get update -qq
apt-get install -y -qq libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev
```

`libsoup` is pulled in with WebKit; it needs no separate install command. If the package manager reports permission errors, use the restricted-workspace fallback below.

## Check

```sh
npm run build --prefix ui          # the crate needs ui/dist
cargo clippy -p tinkerbell-app --all-targets -- -D warnings
```

Or `make check` (the whole workspace, about 30 min; only on the owner's yes, see `CLAUDE.md`).

## Restricted-workspace fallback

When GTK/WebKit development libraries cannot be installed, run the checks relevant to the changed code. For Wi-Fi sync (SY1), the verified commands were:

```sh
cargo test -p tinkerbell-core
cargo test -p tinkerbell-wifi
cargo clippy -p tinkerbell-core -p tinkerbell-wifi --all-targets -- -D warnings
bash tools/js-test.sh
npm run check --prefix ui
npm run build --prefix ui
```

These check the domain logic, the independent native network transport and the UI source/build. They do not compile the Tauri adapter or verify native window behavior. Record the full shell check as blocked, with the missing-library or permission error, even when every fallback check passes. A shell compile still needs an environment with the development libraries.

The fallback does not run the app, take screenshots or authorize `make check`; the normal repository permissions still apply.

## What this does not cover

Code under `#[cfg(windows)]` (autostart registry entry, message box, hotkey focus, hide from capture) is not compiled on Linux. Only a Windows build checks it. Say so in the report, and keep that code small and plain.

## Snags seen

- 2026-12-15: the shell check stopped at missing `glib-2.0` development metadata. The package manager also reported permission errors, so installing GTK/WebKit was unavailable. The core/transport tests and compile checks plus UI diagnostics/build ran successfully; the full shell check stayed blocked.
