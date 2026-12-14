#!/usr/bin/env python3
"""Check AppImage output without launching the UI, then make a traceable artifact."""
import hashlib
from pathlib import Path
import shutil
import subprocess
import tomllib

root = Path(__file__).resolve().parents[1]
images = list((root / "target/release/bundle/appimage").glob("*.AppImage"))
if len(images) != 1:
    raise SystemExit(f"Expected one AppImage, found {len(images)}")
source = images[0]
with source.open("rb") as stream:
    header = stream.read(11)
if header[:4] != b"\x7fELF" or header[8:11] != b"AI\x02":
    raise SystemExit("Output is not a type-2 AppImage")
version = tomllib.loads((root / "Cargo.toml").read_text())["workspace"]["package"]["version"]
commit = subprocess.check_output(["git", "rev-parse", "--short=12", "HEAD"], cwd=root, text=True).strip()
name = f"tinkerbell-{version}-linux-x86_64-release-{commit}"
out = root / "dist-linux"
out.mkdir(exist_ok=True)
target = out / f"{name}.AppImage"
shutil.copy2(source, target)
target.chmod(0o755)
with target.open("rb") as stream:
    digest = hashlib.file_digest(stream, "sha256").hexdigest()
(out / "SHA256SUMS").write_text(f"{digest}  {target.name}\n")
(out / "artifact-name.txt").write_text(name + "\n")
print(target.name)
