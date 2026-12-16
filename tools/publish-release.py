#!/usr/bin/env python3
"""Publish build outputs directly to a GitHub prerelease, without Actions artifacts."""

import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile


def publish(paths):
    repo = os.environ["GITHUB_REPOSITORY"]
    tag = os.environ["RELEASE_TAG"]
    title = os.environ["RELEASE_TITLE"]
    target = os.environ["RELEASE_TARGET"]
    files = [Path(path) for path in paths]
    if not files or len({p.name for p in files}) != len(files):
        raise ValueError("Pass at least one asset, with unique filenames")
    for path in files:
        if not path.is_file() or not 0 < path.stat().st_size < 2 * 1024**3:
            raise ValueError(f"Missing, empty or oversized release asset: {path}")
        if path.name == "SHA256SUMS.txt":
            raise ValueError("SHA256SUMS.txt is reserved for the generated checksums")

    def gh(*args, check=True):
        return subprocess.run(
            ["gh", "release", *args, "--repo", repo],
            check=check, capture_output=True, text=True,
        )

    current = gh("view", tag, "--json", "isDraft", check=False)
    if current.returncode == 0:
        if not json.loads(current.stdout)["isDraft"]:
            raise ValueError(f"Refusing to overwrite published release {tag}")
    else:
        # A failed create (including auth/network errors) stops before any upload.
        gh("create", tag, "--target", target, "--draft", "--prerelease",
           "--latest=false", "--title", title,
           "--notes", os.environ["RELEASE_NOTES"])

    with tempfile.TemporaryDirectory(prefix="tinkerbell-release-") as temp:
        checksums = Path(temp) / "SHA256SUMS.txt"
        lines = []
        for path in files:
            digest = hashlib.sha256()
            with path.open("rb") as source:
                for block in iter(lambda: source.read(1024 * 1024), b""):
                    digest.update(block)
            lines.append(f"{digest.hexdigest()}  {path.name}\n")
        checksums.write_text("".join(lines), encoding="utf-8")
        assets = [*files, checksums]
        gh("upload", tag, *map(str, assets), "--clobber")
        uploaded = json.loads(gh("view", tag, "--json", "assets").stdout)["assets"]
        actual = {asset["name"]: asset for asset in uploaded}
        if set(actual) != {path.name for path in assets}:
            raise ValueError("Release asset list differs from this build; draft kept private")
        for path in assets:
            asset = actual[path.name]
            if asset["size"] != path.stat().st_size or asset["state"] != "uploaded":
                raise ValueError(f"Incomplete release asset: {path.name}; draft kept private")

        gh("edit", tag, "--draft=false", "--prerelease", "--latest=false")
        released = json.loads(gh("view", tag, "--json", "url,assets").stdout)
        summary = [f"## {title}\n", f"[Public downloads]({released['url']})\n"]
        summary.extend(f"- [{a['name']}]({a['url']})\n" for a in released["assets"])
        output = "\n".join(summary)
        print(output)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8") as dest:
                dest.write(output + "\n")


if __name__ == "__main__":
    try:
        publish(sys.argv[1:])
    except subprocess.CalledProcessError as error:
        sys.exit(error.stderr or str(error))
