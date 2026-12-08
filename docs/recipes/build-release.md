# Recipe: build Windows EXE and Android APK

GitHub Actions comes first (owner rule, 2026-12-01). Use the manual workflows on `main`: `windows-build` and `android-app`.
They build the current `main`, run their tests, and upload downloadable artifacts. The repo is public, so runs and artifacts are free: start them without asking. Build locally only when Actions cannot do it (for example a workflow is broken and a fix is being tested); the local Windows commands below are that fallback.

## Before starting

- Read `AGENTS.md` and `CLAUDE.md`. Check the tracker for work already owned.
- The request to build is enough: no extra question. The repo is public, so Actions minutes and artifact storage are free.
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

Replace the run IDs with the newly created runs; do not silently use old artifacts.
If the connector cannot dispatch workflows, use the signed-in GitHub Actions page or authenticated CLI. A rerun may be used only if its workflow definition matches the intended version: reruns reuse the original workflow definition, even though checkout explicitly fetches current `main`. After fixing the YAML, start a fresh run.

Each workflow takes the higher of `VERSION-DESKTOP` and `VERSION-ANDROID`, adds one to the patch number, and commits its own version files only after its tests and build succeed. The Windows workflow also takes an optional `version` input (`gh workflow run windows-build.yml -f version=0.3.9`) to match an Android build instead of bumping again. On failure, inspect the failed job logs; do not report an EXE or APK as built merely because an older artifact exists.

## Android outputs

`android-app` syncs `phone/` into the Capacitor shell and runs `assembleDebug`.
The debug APK can be sideloaded. If the upload-key secrets are present, it also builds a signed Play bundle.

| Workflow | Artifact | File inside | Retention |
|---|---|---|---|
| `windows-build` | `tinkerbell-exe` | `tinkerbell.exe` | 7 days |
| `android-app` | `pocket-spark-debug-apk` | `app-debug.apk` | 7 days |
| `android-app` | `pocket-spark-play-bundle` | `app-release.aab` | 14 days |

## Download and handover

Use the completed run's Artifacts section, or:

```sh
gh run download ANDROID_RUN_ID --repo PeterPayn/TinkerBell --name pocket-spark-debug-apk --dir build-downloads/android
gh run download WINDOWS_RUN_ID --repo PeterPayn/TinkerBell --name tinkerbell-exe --dir build-downloads/windows
```

GitHub artifact links download ZIP files and need a signed-in GitHub account; repo access is not needed because the repo is public. Provide the exact artifact download URL from the upload step, the version and expiry date. Tell the user to extract the ZIP. With reruns, select the artifact created by the latest successful attempt; names can repeat.

Verify the tests, build, version commit and artifact upload all succeeded. Report each platform separately if one fails, with its concrete error.

Each successful build also pushes a tag with its exact source: `desktop-vX.Y.Z` or `android-vX.Y.Z`. To look at what a tester runs: `git fetch origin tag desktop-v0.3.9 --depth=1`, then check it out.
