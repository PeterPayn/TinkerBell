#!/usr/bin/env python3
"""Verify native packages without opening the app; preserve bundle modes in a ZIP."""
import hashlib
from pathlib import Path
import plistlib
import shutil
import subprocess
import sys
import tomllib


def package(root, target, arch):
    if (target, arch) not in {
        ("aarch64-apple-darwin", "arm64"),
        ("x86_64-apple-darwin", "x86_64"),
    }:
        raise ValueError("Unsupported macOS target/architecture")
    bundle = root / "target" / target / "release/bundle"
    apps = list((bundle / "macos").glob("*.app"))
    dmgs = list((bundle / "dmg").glob("*.dmg"))
    if len(apps) != 1 or len(dmgs) != 1:
        raise ValueError("Expected exactly one app and one disk image")
    app = apps[0]
    info = plistlib.loads((app / "Contents/Info.plist").read_bytes())
    if info.get("CFBundleIdentifier") != "app.tinkerbell" or not info.get("NSCameraUsageDescription"):
        raise ValueError("Bundle identity or camera permission text missing")
    binary = app / "Contents/MacOS" / info["CFBundleExecutable"]
    subprocess.run(["lipo", "-verify_arch", arch, str(binary)], check=True)
    subprocess.run(["codesign", "--verify", "--deep", "--strict", str(app)], check=True)
    subprocess.run(["hdiutil", "verify", str(dmgs[0])], check=True)
    version = tomllib.loads((root / "Cargo.toml").read_text())["workspace"]["package"]["version"]
    commit = subprocess.check_output(["git", "rev-parse", "--short=12", "HEAD"], cwd=root, text=True).strip()
    name = f"tinkerbell-{version}-macos-{arch}-release-{commit}"
    out = root / "dist-macos"
    out.mkdir(exist_ok=True)
    image = out / f"{name}.dmg"
    archive = out / f"{name}.zip"
    shutil.copy2(dmgs[0], image)
    subprocess.run(["ditto", "-c", "-k", "--sequesterRsrc", "--keepParent", str(app), str(archive)], check=True)
    sums = []
    for artifact in (image, archive):
        with artifact.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        sums.append(f"{digest}  {artifact.name}\n")
    (out / "SHA256SUMS").write_text("".join(sums))
    (out / "artifact-name.txt").write_text(name + "\n")
    print(name)


if __name__ == "__main__":
    package(Path(__file__).resolve().parents[1], *sys.argv[1:])
