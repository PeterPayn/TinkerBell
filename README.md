# TinkerBell

Faster than forgetting.

TinkerBell is a small to-do and quick-note tool for a Windows work laptop. Spark, a tiny capture bar, opens on a hotkey. Everything stays in one portable folder. TinkerBell Pocket is the phone companion: it captures notes and hands them to the PC through QR codes.

## Download

[Public prerelease downloads](https://github.com/PeterPayn/TinkerBell/releases) are published by the manual Windows, Android and iPhone workflows. Each run's summary links to its exact files and SHA-256 checksums. Downloads need no GitHub account.

| File | Use |
|---|---|
| `tinkerbell.exe` | Portable Windows app |
| `app-debug.apk` | Android sideload test |
| `app-release.aab` | Play Console upload; included when signing secrets are configured |
| `TinkerBell-Pocket-X.Y.Z.ipa` | Unsigned iPhone app; sign with your own Apple ID before sideloading |

These are prerelease builds. iPhone signing and widgets have [sideloading limits](docs/recipes/ios-sideload.md). Linux AppImage and macOS desktop workflows still use Actions artifacts.

## Build

- `make check` runs format, lint, tests and the UI checks. CI runs it once a night when `main` changed, or on request; agents run it locally only when the owner says yes.
- Linux AppImage setup and limits: `docs/recipes/linux-appimage.md`.
- Linux build notes for Tauri: `docs/recipes/build-tauri-linux.md`.
- Where to start reading: `docs/README.md`.

## Licence

MIT, see `LICENSE`. Third-party notices for the phone page: `phone/THIRD-PARTY.txt`. The desktop About screen lists what ships in the exe. Privacy: `docs/privacy.md`.

## AI note

Written with AI assistance. Directed and tested by PeterPain Studios.
