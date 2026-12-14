# Linux AppImage

## Build and download

Run the manual GitHub Actions workflow `linux-build`, selecting the branch or commit to package. Download its `tinkerbell-<version>-linux-x86_64-release-<commit>` artifact. This packages the current desktop version; it does not increment a version, publish a release or write to main. The runner compiles the embedded UI and native app, bundles GStreamer, and checks the AppImage header and checksum without launching the UI or running test suites.

The build baseline is Ubuntu 22.04 x86_64 with WebKitGTK 4.1. Newer compatible distributions should work; older glibc and ARM are not covered. The separate Linux config enables AppImage bundling without changing Windows builds.

## Start, move and upgrade

Extract the artifact into a writable folder, verify `sha256sum -c SHA256SUMS`, then:

```sh
chmod +x ./tinkerbell-*.AppImage
./tinkerbell-*.AppImage
```

Keep `data/`, `tinkerbell.toml`, `calendar/`, `export/` and `inbox-drop/` in the same folder. Close the app before replacing the image or moving the whole folder. Data is rooted beside the durable image, never its temporary mount. A folder that cannot be written is an error; the app does not silently choose another location.

If FUSE is unavailable, install your distribution's FUSE 2 compatibility package, or run:

```sh
APPIMAGE_EXTRACT_AND_RUN=1 ./tinkerbell-*.AppImage
```

Do not launch a manually extracted inner binary for normal use: that changes the portable root.

## Desktop limits

- Wayland blocks the ordinary global shortcut. In desktop keyboard settings, bind `"/absolute/path/to/TinkerBell.AppImage" --spark`. An existing session brings Spark forward; a cold launch follows normal startup, including unlock or welcome when needed. A second ordinary launch opens TinkerBell.
- GNOME needs an AppIndicator extension to show the tray. Other desktops vary. The window hand-over buttons and the command above remain available.
- Linux has no hide-from-capture support; the eye control is unavailable. Password encryption works; Windows-login encryption and Windows autostart do not.
- Positioning, focus, always-on-top and hiding Spark from the taskbar depend on the compositor. Do not promise Windows behaviour on Wayland.
- Camera QR scanning needs permission, a working camera and GStreamer camera plugins (including plugins-good). The main WebKit view enables media streams and the image bundles multimedia libraries. Real camera compatibility remains unverified; codes displayed on Linux can still be scanned with the phone.

## Review on Linux

With the owner's permission to run the app: start from a folder with spaces; save a task, close, reopen from another working directory and check the same task. Move the complete folder and check again. Confirm the image folder holds the database and WebKit profile. Open a second instance with `--spark`, including while Spark is closed, and verify focus without a false different-copy warning. An ordinary second start should open TinkerBell. Test a read-only folder, GNOME tray, an X11 shortcut and a Wayland user shortcut. Test camera permission, scan a real phone transfer, and confirm the eye cannot promise capture hiding.

## Verification

Verified 2026-12-14: six launcher tests passed using Rust 1.100.1, including AppImage re-exec with spaces. Packaging checks rejected missing, corrupt and ambiguous outputs and verified artifact naming, executable mode and checksum. Workflow/config checks, locked Cargo metadata, rustfmt, Svelte diagnostics (zero errors/warnings) and Vite production build passed. A native AppImage build and desktop/camera run have not been verified in this workspace.

## Snags seen

- This workspace has WebKit runtime libraries but lacks development headers and package-install privileges. The manual workflow installs those dependencies on its runner.
