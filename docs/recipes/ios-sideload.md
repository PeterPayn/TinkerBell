# TinkerBell Pocket on iPhone (sideload)

No store, no paid Apple account. The workflow builds an unsigned `.ipa` (the iOS version of an APK). The iPhone owner signs it with their own free Apple ID.

## PL3 native features

Local reminders, native storage, haptics, keyboard, attachment sharing and Wi-Fi discovery are included. App-icon shortcuts open New task, Brief and Today. The widget extension offers Quick capture, Today and Brief; interactive Done requires iOS 17+, otherwise tap a task to open it. Open Pocket daily to refresh widget counts and periodically to renew the reminder horizon. Private widget titles are redacted.

Apple's [supported capabilities table](https://developer.apple.com/help/account/reference/supported-capabilities-ios/) lists App Groups for the free Apple Developer tier (checked 2026-12-16). Free membership alone therefore does not require deferring widgets. The signer must still preserve and provision both the app and `PocketWidgets.appex` with the same App Group. Unsigned CI cannot validate an Apple ID's provisioning profile.

Both targets default to `POCKET_APP_GROUP=group.app.tinkerbell.pocketspark`. Entitlements and the `TinkerBellAppGroup` Info key take that setting. For an Xcode install with a different group, pass the same setting when building both targets and register/provision that group in the selected team. If a sideloading tool rewrites group IDs, verify its output uses the same value in the entitlements and Info keys of both bundles. If it strips extensions or cannot provision the group, widgets will be absent/unavailable; Pocket still works. Preserve the existing app identifier when upgrading to keep data.

Incoming Share-to-Pocket and persistent cloud-file access still need separate iPhone work. Use Add file / Take photo inside Pocket; opening an attachment uses the system share sheet. No remote push capability is needed for local reminders.

## Build

- Workflow `ios-app` (`.github/workflows/ios-app.yml`), manual only. Part of `/wf tb all` (owner rule, 2026-12-01; before that, only when named).
- macOS runner: free, because the repo is public. Run it when asked for the iPhone build.
- `gh workflow run ios-app.yml --ref main -R PeterPayn/TinkerBell`, public prerelease `ios-vX.Y.Z-buildN`, containing `TinkerBell-Pocket-X.Y.Z.ipa` and `SHA256SUMS.txt`. Download from [Releases](https://github.com/PeterPayn/TinkerBell/releases) or the job summary; no GitHub login or artifact expiry. The IPA still needs signing before installation.
- Downloads upload directly to a draft Release, then become public after all assets are verified; no Actions artifact storage. The iOS release tag includes the run number so rebuilding the same app version keeps separate downloads, and targets the exact checked-out commit. An upload failure keeps a private draft.
- Version: the current `VERSION-ANDROID`, no bump; build number = run number.
- The Xcode project lives in `android-app/ios/` (Capacitor, Swift Package Manager). Icons come from `tools/logo/build.py`.

- Before packaging, the workflow checks the iOS configuration, runs native widget persistence/queue tests, builds both app and extension, and verifies the extension and group settings in the payload.
- To validate a branch: `gh workflow run ios-app.yml --ref <branch> -R PeterPayn/TinkerBell`. No version bump and no publishing from a branch; its unsigned package is checked on the runner only. Public publishing is restricted to `main`.
- Local configuration check: `python3 tools/ios-contract.py` after `npm ci` and `npx cap sync ios` in `android-app`.

## Limits of a free Apple ID

- The app stops opening after 7 days until it is signed again. Data stays.
- Deleting the app deletes its data. Install new versions over the old one.
- At most 3 sideloaded apps per free Apple ID.
- Each person signs with their own Apple ID: one signed file cannot be handed on.

## For the iPhone owner (once, 20–30 min)

1. On a Windows PC or Mac, install Sideloadly. On Windows also iTunes and iCloud from apple.com (not the Microsoft Store versions).
2. Connect the iPhone by cable, drop the `.ipa` into Sideloadly, sign in with an Apple ID, Start.
3. iPhone: Settings > Privacy & Security > Developer Mode on (restart). Then Settings > General > VPN & Device Management > your Apple ID > Trust.
4. Every 7 days: refresh in Sideloadly (cable or Wi-Fi). SideStore can refresh on the phone, after a harder first setup.
5. New version: install the new `.ipa` the same way, over the old app.

## Check on a real iPhone (cannot run here)

1. Install over the existing app; check tasks, notes and attachments after restart. Never uninstall to refresh signing.
2. Test camera permission/QR scan, keyboard-open capture, native date picker, haptics and both status-bar themes. Inputs are 16 px to avoid iOS zoom.
3. Set a near-future due time or snooze, allow notifications, leave Pocket, and tap the delivered reminder. Check task and Brief taps from a cold start too. Test denied permission without data loss.
4. Press and hold the app icon: New task preserves a draft and focuses capture; Today and Brief route correctly, both cold and warm.
5. Add all three widgets. Private titles show Private item. On iOS 17+, tick a Today task twice, open Pocket, confirm it is Done once, then restart. On older iOS tap its text. Check the midnight refresh prompt.
6. Deny/re-enable local network access; pair with the PC and transfer a file. Add a photo/file and open it through the share chooser.
7. Refresh signing with the widget extension kept. If widgets are absent, inspect the signed group and extension before changing app data.


## Validation

Verified 2026-12-16: local publisher failure/retry tests and YAML/shell validation (live publication still pending); local Capacitor iOS sync and configuration contract; native build evidence is recorded in the PL3 tracker row. Device-only checks above remain required.

## Snags seen

- App Groups can be available on a free account while a sideloading tool drops or rewrites the extension. Match both bundles' entitlements and Info keys; do not treat an unsigned build as proof of provisioning.
