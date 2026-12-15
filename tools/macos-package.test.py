"""Package validation tests: fake native commands, never launch the application."""
import importlib.util
import hashlib
from pathlib import Path
import plistlib
import tempfile
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("package", Path(__file__).with_name("macos-package.py"))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class Packages(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.target = "aarch64-apple-darwin"
        self.bundle = self.root / "target" / self.target / "release/bundle"
        self.app = self.bundle / "macos/TinkerBell.app"
        (self.app / "Contents/MacOS").mkdir(parents=True)
        (self.app / "Contents/MacOS/tinkerbell").write_bytes(b"mock executable")
        self.info = {"CFBundleIdentifier": "app.tinkerbell", "CFBundleExecutable": "tinkerbell", "NSCameraUsageDescription": "Scan transfers"}
        self.write_info()
        (self.bundle / "dmg").mkdir()
        (self.bundle / "dmg/TinkerBell.dmg").write_bytes(b"mock disk image")
        (self.root / "Cargo.toml").write_text('[workspace.package]\nversion="1.2.3"\n')

    def write_info(self):
        (self.app / "Contents/Info.plist").write_bytes(plistlib.dumps(self.info))

    def run_package(self, native=None):
        def command(args, **kwargs):
            if native:
                native(args)
            if args[0] == "ditto":
                Path(args[-1]).write_bytes(b"mock preserved app archive")
        with patch.object(module.subprocess, "run", side_effect=command) as calls, patch.object(module.subprocess, "check_output", return_value="abcdef123456\n"):
            module.package(self.root, self.target, "arm64")
            return calls.call_args_list

    def test_artifacts_have_traceable_names_hashes_and_native_checks(self):
        calls = self.run_package()
        self.assertEqual([c.args[0][0] for c in calls], ["lipo", "codesign", "hdiutil", "ditto"])
        out = self.root / "dist-macos"
        name = (out / "artifact-name.txt").read_text().strip()
        self.assertEqual(name, "tinkerbell-1.2.3-macos-arm64-release-abcdef123456")
        for line in (out / "SHA256SUMS").read_text().splitlines():
            digest, filename = line.split("  ")
            self.assertEqual(digest, hashlib.sha256((out / filename).read_bytes()).hexdigest())

    def test_missing_camera_rejected(self):
        del self.info["NSCameraUsageDescription"]
        self.write_info()
        with self.assertRaises(ValueError):
            self.run_package()

    def test_wrong_bundle_identity_rejected(self):
        self.info["CFBundleIdentifier"] = "wrong"
        self.write_info()
        with self.assertRaises(ValueError):
            self.run_package()

    def test_missing_image_rejected(self):
        (self.bundle / "dmg/TinkerBell.dmg").unlink()
        with self.assertRaises(ValueError):
            self.run_package()

    def test_ambiguous_image_rejected(self):
        (self.bundle / "dmg/Other.dmg").write_bytes(b"other")
        with self.assertRaises(ValueError):
            self.run_package()

    def test_native_verification_failure_stops_delivery(self):
        def fail(args):
            raise module.subprocess.CalledProcessError(1, args)
        with self.assertRaises(module.subprocess.CalledProcessError):
            self.run_package(fail)
        self.assertFalse((self.root / "dist-macos").exists())

    def test_invalid_architecture_rejected(self):
        with self.assertRaises(ValueError):
            module.package(self.root, self.target, "x86_64")


if __name__ == "__main__":
    unittest.main()
