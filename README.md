# TinkerBell

Faster than forgetting.

TinkerBell is a small to-do and quick-note tool for a Windows work laptop. Spark, a tiny capture bar, opens on a hotkey. Everything stays in one portable folder. TinkerBell Pocket is the phone companion: it captures notes and hands them to the PC through QR codes.

## Download

For now, builds are GitHub Actions artifacts (`windows-build` for the PC, `android-app` for the phone, `linux-build` for an x86_64 Linux AppImage).

## Build

- `make check` runs format, lint, tests and the UI checks. CI runs it once a night when `main` changed, or on request; agents run it locally only when the owner says yes.
- Linux AppImage setup and limits: `docs/recipes/linux-appimage.md`.
- Linux build notes for Tauri: `docs/recipes/build-tauri-linux.md`.
- Where to start reading: `docs/README.md`.

## Licence

MIT, see `LICENSE`. Third-party notices for the phone page: `phone/THIRD-PARTY.txt`. The desktop About screen lists what ships in the exe. Privacy: `docs/privacy.md`.

## AI note

Written with AI assistance. Directed and tested by PeterPain Studios.
