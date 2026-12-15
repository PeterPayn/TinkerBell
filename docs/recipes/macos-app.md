# macOS app

## Build and download

Run the manual `macos-build` workflow on the ref to package. It compiles the embedded UI and native desktop app on macOS 15 runners for Apple Silicon (`arm64`) and Intel (`x86_64`), targeting macOS 12 or newer. It does not publish a release or advance the version. Each artifact is named `tinkerbell-<version>-macos-<architecture>-release-<commit>` and contains a DMG, a ZIP preserving the `.app` bundle, and SHA256SUMS. No test suites or app launch run in this workflow. The smoke checks verify bundle identity, camera permission text, Mach-O architecture, ad-hoc signature integrity and disk-image integrity.

The Tauri CLI generates the `.icns` from the existing app icon during the build. The separate macOS config enables app/DMG bundling and the camera permission text. The bundle has an ad-hoc signature (needed on Apple Silicon), no developer identity and no notarization. This is the unsigned distribution in the plan; it does not bypass Gatekeeper.

## Start, move and upgrade

Choose the download for your Mac. Verify `shasum -a 256 -c SHA256SUMS` after extracting the artifact. Open the DMG and copy TinkerBell.app into a writable folder, such as a user-writable Applications folder, or extract the app ZIP there. Do not start it on the disk image. If macOS blocks the downloaded app, use System Settings, Privacy & Security, Open Anyway. Device management may disallow unsigned apps entirely.

Data lives in `TinkerBell Data` beside the `.app`: its database, backups, settings, attachments and other task files. Nothing is written inside the app bundle. A translocated download is rejected before creating data; a read-only destination fails visibly and asks you to move the app. A writable external volume is allowed. Do not use an administrator-only folder. Close the app before replacing it or moving it together with `TinkerBell Data`. Replacing the app alone in the same folder keeps its data. A separately launched unbundled development binary uses its own folder.

## Desktop limits

- Spark's default shortcut is Cmd+Shift+Y. Custom shortcuts are retained. The tray is the macOS menu bar icon: click it for Open TinkerBell, Hide Spark and Quit. Window buttons remain available. Native focus and window positioning need Mac review.
- Password and recovery-key protection work through the shared core. Windows-login protection and Start with Windows are unavailable. Use macOS Login Items if you want to arrange login start yourself.
- Camera QR scanning asks for camera permission with the bundle's usage text. Real WKWebView camera scanning still needs a Mac check; the phone can scan codes displayed on the Mac.
- The eye uses Tauri's window sharing protection. Newer macOS recording APIs may ignore it. Test your actual recorder before relying on it.
- Links, calendar files, and attachment hand-offs use the system `open` command. Open with and Share use Finder's actions, as described in Help.
- Tauri/WKWebView may keep engine-managed caches in macOS-managed locations; only application task data is promised portable. Never put task data into browser storage as a substitute for the database.

## Review on a Mac

With permission to run the app: test both architectures where hardware is available. Start an extracted app from a path with spaces. Save, close, reopen from Finder and verify the task; move app and data together and repeat. Check that the bundle itself is unchanged and no database is created under Contents/MacOS. Starting a translocated download or read-only DMG must show the move instruction before a database is created.

Check Cmd+Shift+Y, a custom shortcut and reset; menu bar actions; ordinary second launch and `--spark`; close/minimize/hand-over; password unlock; camera permission and a real QR transfer; default browser/calendar and attachment opening. Check capture hiding with the actual recorder. These device checks are not replaced by a successful package build.

## Verification

Verified 2026-12-15: eight standalone Rust launcher tests (including macOS bundle paths with spaces, writable external volumes and translocation rejection) and seven package-verification tests and nine core settings tests passed on Linux with mocked native packaging commands. Svelte diagnostics (zero errors/warnings), UI production build, workflow/config/plist validation and rustfmt passed. macOS package compilation, native signature/disk-image tools and app behaviour require the manual workflow and Mac review; they have not run in this workspace.

## Snags seen

- The workspace runs Linux, so it cannot produce or run macOS bundles. Native packaging stays in the manual macOS workflow. A local shell compile also stops at missing GLib development headers; this does not verify the macOS compilation.
