"""Exercise release publishing without credentials, network or public mutations."""

import contextlib
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "publisher", Path(__file__).with_name("publish-release.py")
)
publisher = importlib.util.module_from_spec(spec)
spec.loader.exec_module(publisher)


class Publishing(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.files = [self.root / "app-debug.apk", self.root / "app-release.aab"]
        for path in self.files:
            path.write_bytes(b"example build output")
        self.calls = []
        self.uploaded = []
        self.existing = None
        self.fail_upload = False
        self.corrupt_upload = False
        self.extra_upload = False
        self.fail_create = False
        self.checksums = ""
        self.environment = {
            "GITHUB_REPOSITORY": "example/project", "RELEASE_TAG": "android-v1.2.3",
            "RELEASE_TITLE": "Example Android 1.2.3", "RELEASE_TARGET": "android-v1.2.3",
            "RELEASE_NOTES": "Example prerelease", "GITHUB_STEP_SUMMARY": str(self.root / "summary"),
        }

    def gh(self, args, **kwargs):
        self.calls.append(args)
        action = args[2]
        result = ""
        code = 0
        if action == "view":
            field = args[args.index("--json") + 1]
            if field == "isDraft":
                code = 1 if self.existing is None else 0
                result = json.dumps({"isDraft": self.existing})
            else:
                result = json.dumps({"url": "https://example.test/release", "assets": self.uploaded})
        elif action == "create":
            self.existing = True
            code = 1 if self.fail_create else 0
        elif action == "upload":
            code = 1 if self.fail_upload else 0
            files = [Path(p) for p in args[4:args.index("--clobber")]]
            self.checksums = files[-1].read_text()
            self.uploaded = [{
                "name": p.name, "size": p.stat().st_size, "state": "uploaded",
                "url": f"https://example.test/download/{p.name}",
            } for p in files]
            if self.corrupt_upload:
                self.uploaded[0]["size"] = 0
            if self.extra_upload:
                self.uploaded.append({"name": "unrelated.zip"})
        if code and kwargs["check"]:
            raise subprocess.CalledProcessError(code, args, stderr="simulated failure")
        return subprocess.CompletedProcess(args, code, stdout=result, stderr="simulated failure")

    def run_publisher(self, files=None):
        with patch.dict(os.environ, self.environment), patch.object(subprocess, "run", self.gh):
            with contextlib.redirect_stdout(io.StringIO()):
                publisher.publish(files if files is not None else self.files)

    def actions(self):
        return [call[2] for call in self.calls]

    def test_complete_build_publishes_last_with_checksums_and_direct_links(self):
        self.run_publisher()
        self.assertEqual(self.actions(), ["view", "create", "upload", "view", "edit", "view"])
        create = self.calls[1]
        self.assertIn("--draft", create)
        self.assertIn("--prerelease", create)
        self.assertIn("--latest=false", create)
        self.assertEqual(create[create.index("--target") + 1], "android-v1.2.3")
        digest = hashlib.sha256(self.files[0].read_bytes()).hexdigest()
        self.assertEqual(self.checksums, "".join(f"{digest}  {p.name}\n" for p in self.files))
        self.assertIn("https://example.test/download/app-debug.apk", (self.root / "summary").read_text())

    def test_missing_expected_aab_stops_before_creating_release(self):
        self.files[1].unlink()
        with self.assertRaises(ValueError):
            self.run_publisher()
        self.assertEqual(self.calls, [])

    def test_apk_only_build_is_valid(self):
        self.run_publisher(self.files[:1])
        self.assertEqual({a["name"] for a in self.uploaded}, {"app-debug.apk", "SHA256SUMS.txt"})

    def test_upload_failure_does_not_publish(self):
        self.fail_upload = True
        with self.assertRaises(subprocess.CalledProcessError):
            self.run_publisher()
        self.assertNotIn("edit", self.actions())

    def test_incomplete_upload_does_not_publish(self):
        self.corrupt_upload = True
        with self.assertRaises(ValueError):
            self.run_publisher()
        self.assertNotIn("edit", self.actions())

    def test_unexpected_old_asset_does_not_publish(self):
        self.extra_upload = True
        with self.assertRaises(ValueError):
            self.run_publisher()
        self.assertNotIn("edit", self.actions())

    def test_failed_release_creation_stops_before_upload(self):
        self.fail_create = True
        with self.assertRaises(subprocess.CalledProcessError):
            self.run_publisher()
        self.assertNotIn("upload", self.actions())

    def test_retry_resumes_private_draft(self):
        self.existing = True
        self.run_publisher()
        self.assertNotIn("create", self.actions())
        self.assertIn("edit", self.actions())

    def test_published_release_is_never_overwritten(self):
        self.existing = False
        with self.assertRaises(ValueError):
            self.run_publisher()
        self.assertEqual(self.actions(), ["view"])

    def test_duplicate_names_rejected(self):
        with self.assertRaises(ValueError):
            self.run_publisher([self.files[0], self.files[0]])
        self.assertEqual(self.calls, [])

    def test_empty_file_rejected(self):
        self.files[0].write_bytes(b"")
        with self.assertRaises(ValueError):
            self.run_publisher()
        self.assertEqual(self.calls, [])


if __name__ == "__main__":
    unittest.main()
