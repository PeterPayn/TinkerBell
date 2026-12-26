# Recipe: build Windows EXE and Android APK

GitHub Actions comes first (owner rule, 2026-12-01). Use the manual workflows on `main`: `windows-build` and `android-app`.
They build the current `main` and publish versioned public prereleases with direct download links. Standard hosted runners are free for public repositories; Actions artifact storage has a separate allowance. These workflows upload directly to GitHub Releases and do not use that artifact allowance: start requested builds without asking. Build locally only when Actions cannot do it (for example a workflow is broken and a fix is being tested); the local Windows commands below are that fallback.

## Before starting

- Read `AGENTS.md` and `CLAUDE.md`. Check the tracker for work already owned.
- The request to build is enough: no extra question. The repo is public, so standard hosted runner time is free. Downloads use Release assets, not Actions artifacts.
- Explain that a successful release also commits its version bump to `main`.
- Check that required fixes are merged to `main`. A workflow run from another branch still checks out `main`; it cannot validate an unmerged fix.
- If the release raises the schema version (a new migration since the last release), add its fixture first: `cargo run -p tinkerbell-core --example make_fixture -- crates/tinkerbell-core/tests/fixtures/vN.db` (architecture §6b), commit it to `main`.
- Run the workflows one at a time. Wait for the first version commit before starting the second, so each gets the next version.

## Windows prerequisite: native Perl

The core uses `rusqlite` with bundled SQLCipher and vendored OpenSSL. OpenSSL's configuration step needs native Windows Perl and its modules, even when the Rust code itself is unchanged.

GitHub's Windows image provides Strawberry Perl at `C:\Strawberry\perl\bin\perl.exe`.
Git Bash can put its own incomplete MSYS Perl first on PATH. That caused the Windows build to fail with `Can't locate Locale/Maketext/Simple.pm` while compiling `openssl-sys`.

The workflow's PowerShell preflight checks the native executable and loads `IPC::Cmd` and `Locale::Maketext::Simple`. It writes the full path to `OPENSSL_SRC_PERL` in `GITHUB_ENV`, so the release step uses the native Perl. Do not rely on whichever `perl` Git Bash finds, or disable SQLCipher.

Builds for download run no test suites: the UI build and the release compile are the smoke check (owner rule, 2026-12-07). Full checks run in the nightly `check` workflow.

For a local Windows build, use PowerShell with Rust MSVC, Visual Studio C++ build tools/Windows SDK, Node 22 and native Strawberry Perl installed:

```powershell
$env:OPENSSL_SRC_PERL = 'C:\Strawberry\perl\bin\perl.exe'
& $env:OPENSSL_SRC_PERL -MIPC::Cmd -MLocale::Maketext::Simple -e 'print "$^X\n"'
# Stop if that command fails.
npm ci --prefix ui
npm run build --prefix ui
cargo build --release -p tinkerbell-app --features custom-protocol
```

The result is `target/release/tinkerbell.exe`. `custom-protocol` embeds the built UI.
The manual workflow handles release versioning; these local commands do not.

## Start and monitor the builds

In GitHub, open Actions, select the workflow, choose Run workflow, and select `main`.

With an authenticated GitHub CLI:

```sh
gh workflow run android-app.yml --repo PeterPayn/TinkerBell --ref main
gh run list --repo PeterPayn/TinkerBell --workflow android-app.yml --event workflow_dispatch --limit 5
gh run watch ANDROID_RUN_ID --repo PeterPayn/TinkerBell --exit-status
# Only after Android succeeds and commits its version:
gh workflow run windows-build.yml --repo PeterPayn/TinkerBell --ref main
gh run list --repo PeterPayn/TinkerBell --workflow windows-build.yml --event workflow_dispatch --limit 5
gh run watch WINDOWS_RUN_ID --repo PeterPayn/TinkerBell --exit-status
```

Replace the run IDs with the newly created runs; do not silently use old downloads.
If the connector cannot dispatch workflows, use the signed-in GitHub Actions page or authenticated CLI. A rerun may be used only if its workflow definition matches the intended version: reruns reuse the original workflow definition, even though checkout explicitly fetches current `main`. After fixing the YAML, start a fresh run.

Each workflow takes the higher of `VERSION-DESKTOP` and `VERSION-ANDROID`, adds one to the patch number, and commits its own version files only after its build succeeds. The Windows workflow also takes an optional `version` input (`gh workflow run windows-build.yml -f version=0.3.9`) to match an Android build instead of bumping again. On failure, inspect the failed job logs; do not report an EXE or APK as built merely because an older artifact exists.

## Android outputs

`android-app` syncs `phone/` into the Capacitor shell and runs `assembleDebug`.
The debug APK can be sideloaded. If the upload-key secrets are present, it also builds a signed Play bundle.

| Workflow | Release tag | Download | Purpose |
|---|---|---|---|
| `windows-build` | `desktop-vX.Y.Z` | `tinkerbell.exe` | Portable Windows app |
| `android-app` | `android-vX.Y.Z` | `app-debug.apk` | Android sideload test |
| `android-app` | `android-vX.Y.Z` | `app-release.apk` | Signed release APK; only with signing secrets |
| `android-app` | `android-vX.Y.Z` | `app-release.aab` | Play Console; only with signing secrets |

The Play version code is the workflow's run number, so every run can be uploaded.

## Download and handover

Open [Releases](https://github.com/PeterPayn/TinkerBell/releases), or use the direct links in the successful workflow's job summary. Public Release downloads need no GitHub account and have no Actions artifact expiry. These are prereleases, so use the Releases page rather than `/releases/latest` (which selects stable releases).

```sh
gh release download android-vX.Y.Z --repo PeterPayn/TinkerBell --pattern '*.apk' --dir build-downloads/android
gh release download desktop-vX.Y.Z --repo PeterPayn/TinkerBell --pattern '*.exe' --dir build-downloads/windows
```

Replace `X.Y.Z` with the version in the completed run. The EXE, APK and AAB download directly, without an artifact ZIP. Every release includes `SHA256SUMS.txt`. Each asset must be under 2 GiB; GitHub documents no total release-size or bandwidth limit. See [GitHub release limits](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases#storage-and-bandwidth-quotas).

`tools/publish-release.py` checks every expected file before creating a draft release, uploads only the explicit outputs and checksums, and verifies the uploaded names, sizes and states before publishing it as a prerelease. A failed upload leaves a private draft; published releases are never overwritten. The Android keystore is never an upload input. A missing AAB fails publishing when signing was configured; without signing, the release explicitly describes the APK-only output. Caches remain separate and may be evicted; no old artifacts are deleted by these workflows.

For upload-only recovery, use the same source tag and original built files with the publisher's documented environment variables in the workflows; it resumes a draft. A full workflow rerun rebuilds and may allocate another desktop/Android version. Never relabel an old output as a newer version.

Verify the compile, version commit, tag and public Release upload all succeeded. Report each platform separately if one fails, with its concrete error. Provide the public release URL and exact asset links from the summary. Do not claim a download exists while its release is still a draft.

Each successful desktop/Android build still pushes its exact-source tag: `desktop-vX.Y.Z` or `android-vX.Y.Z`. To look at what a tester runs: `git fetch origin tag desktop-v0.3.9 --depth=1`, then check it out. iOS publishing and its separate build tag are in [the iPhone recipe](ios-sideload.md).

## Validation

Verified 2026-12-17: `/wf tb all` ran green (exe, APK, AAB, iOS) with live public Releases at version 0.14.3.

## Snags seen

- Public runner compute being free does not make Actions artifact storage unlimited. Direct Release uploads avoid an exhausted artifact allowance. Existing artifacts expire independently.
- The release target must be a commit SHA (`${{ github.sha }}`), never a tag name: the tag is already pushed when the release is created, and GitHub rejects it with "Release.target_commitish is invalid". A failed publish step still leaves the version bump and tags on `main`, so the rerun takes the next number.
- iOS takes `VERSION-ANDROID` when it starts. Start it after the Android bump, or it carries the previous number.
