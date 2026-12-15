#!/usr/bin/env python3
"""WG1 contract checks without starting Android or the UI.

Uses small Android API doubles, not an SDK build or an emulator. Requires a JDK.
Run: python3 tools/test-new-task-tile.py
"""
from pathlib import Path
import shutil
import subprocess
import tempfile
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
MAIN = ROOT / 'android-app/android/app/src/main'
A = '{http://schemas.android.com/apk/res/android}'
manifest = ET.parse(MAIN / 'AndroidManifest.xml').getroot()
service = next(s for s in manifest.findall('application/service')
               if s.get(A + 'name') == '.NewTaskTileService')
assert service.get(A + 'permission') == 'android.permission.BIND_QUICK_SETTINGS_TILE'
assert service.get(A + 'exported') == 'true'
assert service.find('intent-filter/action').get(A + 'name') == 'android.service.quicksettings.action.QS_TILE'
strings = {s.get('name'): s.text for s in ET.parse(MAIN / 'res/values/strings.xml').getroot()}
assert strings[service.get(A + 'label').removeprefix('@string/')] == 'New task'
ET.parse(MAIN / ('res/' + service.get(A + 'icon').removeprefix('@') + '.xml'))
activity = next(s for s in manifest.findall('application/activity') if s.get(A + 'name') == '.MainActivity')
assert activity.get(A + 'launchMode') == 'singleTask'
assert any(d.get(A + 'scheme') == 'tinkerbell-pocket' for d in activity.findall('intent-filter/data'))
print('PASS: service permission, exported binding, action, label, icon, singleTask and link filter')

STUBS = {
    'android/content/Context.java': 'package android.content; public class Context {}',
    'android/net/Uri.java': '''package android.net;
public record Uri(String value) { public static Uri parse(String s) { return new Uri(s); } }''',
    'android/content/Intent.java': '''package android.content;
import android.net.Uri;
public class Intent {
    public static final String ACTION_VIEW = "android.intent.action.VIEW";
    public static final int FLAG_ACTIVITY_NEW_TASK = 0x10000000, FLAG_ACTIVITY_CLEAR_TOP = 0x04000000;
    public String action; public Uri data; public Class<?> target; public int flags;
    public Intent(String a, Uri d, Context c, Class<?> t) { action=a; data=d; target=t; }
    public Intent addFlags(int f) { flags |= f; return this; }
}''',
    'android/app/PendingIntent.java': '''package android.app;
import android.content.*;
public record PendingIntent(Intent intent, int flags) {
    public static final int FLAG_UPDATE_CURRENT = 0x08000000, FLAG_IMMUTABLE = 0x04000000;
    public static PendingIntent getActivity(Context c, int code, Intent i, int flags) {
        return new PendingIntent(i, flags);
    }
}''',
    'android/os/Build.java': '''package android.os;
public class Build {
    public static class VERSION { public static int SDK_INT; }
    public static class VERSION_CODES { public static final int UPSIDE_DOWN_CAKE = 34; }
}''',
    'android/service/quicksettings/Tile.java': '''package android.service.quicksettings;
public class Tile {
    public static final int STATE_INACTIVE = 1;
    public int state = -1, updates;
    public void setState(int s) { state=s; }
    public void updateTile() { updates++; }
}''',
    'android/service/quicksettings/TileService.java': '''package android.service.quicksettings;
import android.content.*; import android.app.PendingIntent;
public class TileService extends Context {
    public Tile tile = new Tile(); public boolean locked; public Runnable afterUnlock;
    public Intent launched; public PendingIntent pending; public int launches;
    public void onStartListening() {} public void onClick() {}
    public Tile getQsTile() { return tile; }
    public boolean isLocked() { return locked; }
    public void unlockAndRun(Runnable r) { afterUnlock = r; }
    @Deprecated public final void startActivityAndCollapse(Intent i) { launched=i; launches++; }
    public final void startActivityAndCollapse(PendingIntent p) { pending=p; launched=p.intent(); launches++; }
}''',
    'app/tinkerbell/pocketspark/MainActivity.java': 'package app.tinkerbell.pocketspark; public class MainActivity {}',
    'TileHarness.java': '''import app.tinkerbell.pocketspark.*;
import android.app.PendingIntent; import android.content.Intent;
import android.os.Build; import android.service.quicksettings.Tile;
public class TileHarness {
    static void check(boolean b) { if (!b) throw new AssertionError(); }
    public static void main(String[] args) {
        for (int api : new int[]{24, 33, 34, 36}) {
            for (boolean locked : new boolean[]{false, true}) {
                Build.VERSION.SDK_INT = api;
                NewTaskTileService s = new NewTaskTileService();
                s.onStartListening(); check(s.tile.state == Tile.STATE_INACTIVE && s.tile.updates == 1);
                s.locked = locked; s.onClick();
                if (locked) {
                    check(s.launches == 0 && s.afterUnlock != null);
                    // A cancelled unlock leaves the launch count at zero.
                    s.locked = false; s.afterUnlock.run();
                }
                check(s.launches == 1);
                check(s.launched.target == MainActivity.class);
                check(s.launched.action.equals(Intent.ACTION_VIEW));
                check(s.launched.data.value().equals("tinkerbell-pocket://new"));
                check(s.launched.flags == (Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP));
                check((s.pending != null) == (api >= 34));
                if (s.pending != null) check(s.pending.flags() ==
                    (PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
                s.tile = null; s.onStartListening(); // service unbound: no crash
                System.out.println("PASS: Android " + api + ", locked=" + locked);
            }
        }
    }
}''',
}
with tempfile.TemporaryDirectory(prefix='tb-tile-test-') as tmp:
    work = Path(tmp)
    files = []
    for name, content in STUBS.items():
        path = work / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content)
        files.append(str(path))
    source = MAIN / 'java/app/tinkerbell/pocketspark/NewTaskTileService.java'
    files.append(str(source))
    java = shutil.which('java')
    if not java:
        raise SystemExit('A JDK with the jdk.compiler module is required')
    subprocess.run([java, '-m', 'jdk.compiler/com.sun.tools.javac.Main', '-Xlint:all',
                    '-d', str(work / 'classes'), *files], check=True)
    subprocess.run([java, '-cp', str(work / 'classes'), 'TileHarness'], check=True)
