#!/usr/bin/env python3
"""iOS packaging contract. No UI, Xcode or installed phone required."""
import json
from pathlib import Path
import plistlib
import re

ROOT = Path(__file__).resolve().parents[1]
IOS = ROOT / "android-app/ios/App"
def read(path):
    return (IOS / path).read_text()
def plist(path):
    return plistlib.loads((IOS / path).read_bytes())

info = plist("App/Info.plist")
assert info["CFBundleURLTypes"][0]["CFBundleURLSchemes"] == ["tinkerbell-pocket"]
assert [s["UIApplicationShortcutItemType"] for s in info["UIApplicationShortcutItems"]] == ["tinkerbell-pocket://" + k for k in ("new", "brief", "today")]
assert info["NSBonjourServices"] == ["_tinkerbell._tcp"]
assert info["NSAppTransportSecurity"]["NSAllowsLocalNetworking"]
assert info["NSCameraUsageDescription"]
widget = plist("PocketWidgets/Info.plist")
assert widget["NSExtension"]["NSExtensionPointIdentifier"] == "com.apple.widgetkit-extension"
assert info["TinkerBellAppGroup"] == widget["TinkerBellAppGroup"] == "$(POCKET_APP_GROUP)"
assert plist("App/App.entitlements") == plist("PocketWidgets/PocketWidgets.entitlements") == {"com.apple.security.application-groups": ["$(POCKET_APP_GROUP)"]}
manifest = plist("App/PrivacyInfo.xcprivacy")
assert {r["NSPrivacyAccessedAPIType"] for r in manifest["NSPrivacyAccessedAPITypes"]} >= {"NSPrivacyAccessedAPICategoryFileTimestamp", "NSPrivacyAccessedAPICategoryUserDefaults"}
package = read("CapApp-SPM/Package.swift")
deps = json.loads((ROOT / "android-app/package.json").read_text())["dependencies"]
for name in deps:
    if name.startswith("@capacitor/") and name not in ("@capacitor/core", "@capacitor/ios", "@capacitor/android"):
        assert f"node_modules/{name}" in package, f"Missing iOS plugin: {name}; run cap sync ios"
project = read("App.xcodeproj/project.pbxproj")
# Catch dangling PBX references before the native build.
without_comments = re.sub(r"/\*.*?\*/", "", project, flags=re.S)
defined = set(re.findall(r"\b([A-F0-9]{24})\s*=", without_comments))
assert set(re.findall(r"\b[A-F0-9]{24}\b", without_comments)) <= defined
for name in ("WidgetStore.swift", "WidgetDoneIntent.swift", "WidgetBridgePlugin.swift", "PocketShortcutsPlugin.swift", "PocketWidgets.swift"):
    assert name in project
assert 'dstSubfolderSpec = 13' in project and 'com.apple.product-type.app-extension' in project
assert project.count('POCKET_APP_GROUP = group.app.tinkerbell.pocketspark;') == 4
print("iOS contract: plugins, permissions, shortcuts, privacy and embedded widget target passed")
