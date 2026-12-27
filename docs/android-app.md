# TinkerBell Pocket as an Android app (P8, P9)

App name "TinkerBell Pocket", package `app.tinkerbell.pocketspark`. A Capacitor shell (`android-app/`) wraps `phone/`: the page ships inside the app, no hosting, data stays on each phone. Target API 36, min 24.

## How it is built

- Workflow `android-app` (manual, Actions tab; free, the repo is public). It syncs `phone/` into the shell and builds.
- Version (owner rule, 2026-11-20): a run takes the highest of `VERSION-DESKTOP` and `VERSION-ANDROID`, adds 1 to the third number, writes its own file and commits to `main`. The desktop build does the same (`tools/next-version.sh`), so builds started together get the same number. The APK build writes `phone/version.json` for the About screen.
- Always: debug APK (`app-debug.apk` in the public `android-vX.Y.Z` prerelease). Sideload it to test; it is not for Play.
- With the four secrets below: also the signed bundle `app-release.aab` in the same prerelease for Play. `versionCode` is the run number, so every upload is higher.
- A change to `phone/` needs no shell change: the next run picks it up.
- The manifest declares camera access (Get from PC and Wi-Fi pairing need it) and INTERNET for optional local Wi-Fi sync. Android asks once on first use.
- Native plugins (Android and iOS; the page (`phone/app/`) falls back to web APIs in a plain browser): Preferences keeps a safe copy of the data next to web storage (`savedAt`, the newer copy wins at start; old installs move over on the first save), Haptics for the vibrate setting, StatusBar follows the theme, Keyboard shrinks the page on iOS (`resize: native`). App handles Back (Android): it closes the topmost layer (`phone/back.js` holds the order), on the plain list it minimizes the app; predictive back is on in the manifest. New plugin: `npm install` in `android-app/`, then `npx cap sync` and commit the generated files.

## Play Console steps: The owner (P9)

1. Create the upload key once, on your PC (keep the file and passwords safe; losing it means a Play reset request):
   `keytool -genkeypair -v -keystore upload.keystore -alias upload -keyalg RSA -keysize 2048 -validity 10000`
2. Base64 it (PowerShell): `[Convert]::ToBase64String([IO.File]::ReadAllBytes("upload.keystore")) | Set-Clipboard`
3. TinkerBell repo, Settings, Secrets and variables, Actions, four secrets: `ANDROID_KEYSTORE_BASE64` (the clipboard), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`upload`), `ANDROID_KEY_PASSWORD`.
4. Play Console: create app "TinkerBell Pocket" (app, free), turn on Play App Signing, fill the store listing and the data safety form (no developer collection; optional encrypted device sync and user-directed exports). Privacy policy URL: the GitHub link to `docs/privacy.md`, once the repo is public. The INTERNET permission supports opt-in local Wi-Fi sync; no developer service receives data. Check camera, pairing and task/file exchange on a phone.
5. Tell Claude "key is in". Claude runs the workflow once; you upload the `.aab` to open testing and share the opt-in link.

## Not covered

iPhone: see `recipes/ios-sideload.md` and PL3. SY1 includes local-network permission text, Bonjour discovery and chunked file reads on iOS. Icons and splash screens come from `tools/logo/build.py` (`docs/recipes/logo-update.md`).

## Optional Wi-Fi sync (SY1)

`WifiDiscoveryPlugin` is registered before the Android bridge starts. It resolves `_tinkerbell._tcp` with Android NSD and reads bounded ranges from app-owned attachment files. iOS registers the same plugin name in `PocketBridgeViewController` (`SceneDelegate.swift`). CapacitorHttp carries sealed frames; redirects are disabled and `phone/wifi.js` accepts private IPv4 addresses and TinkerBell `.local` names only. The WebView still forbids mixed content. Android's network security config permits native cleartext because paired local addresses are dynamic; the authenticated application frame protects every payload. No exact alarm, background service or cloud permission is added.

The committed `phone/wifi-crypto.js` bundle is rebuilt with `npm run wifi-crypto --prefix android-app`. Source imports, package versions and licences are kept alongside it. Normal builds use that committed bundle.
