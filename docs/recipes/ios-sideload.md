# TinkerBell Pocket on iPhone (sideload)

No store, no paid Apple account. The workflow builds an unsigned `.ipa` (the iOS version of an APK). The iPhone owner signs it with their own free Apple ID.

## Build

- Workflow `ios-app` (`.github/workflows/ios-app.yml`), manual only. Not part of `/wf tb all`; run it only when asked by name (owner rule, 2026-11-24).
- macOS runner: free, because the repo is public. Run it when asked for the iPhone build.
- `gh workflow run ios-app.yml --ref main -R PeterPayn/TinkerBell`, artifact `tinkerbell-pocket-ios-ipa` (7 days).
- Version: the current `VERSION-ANDROID`, no bump; build number = run number.
- The Xcode project lives in `android-app/ios/` (Capacitor, Swift Package Manager). Icons come from `tools/logo/build.py`.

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

Camera permission and QR scan, data after a restart, the input line and sheet stay above the keyboard, a light tap on done, status bar readable in both themes, the due-date picker, swipes. Inputs are 16 px, so iOS should not zoom.
