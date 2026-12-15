package app.tinkerbell.pocketspark;

import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

/**
 * AT2b: "Share to TinkerBell Pocket". Copies what another app shares into the app cache (folder "share"),
 * off the main thread, and holds the result until the page takes it once (ShareTargetPlugin.takeShared).
 * Only content:// streams are read, never file:// and never this app's own provider.
 */
final class ShareIntake {
    static final class Item {
        String name, type, path;
        long size;
    }

    static final class Shared {
        final List<Item> items = new ArrayList<>();
        String text = "", subject = "";
    }

    private static final long MAX_BYTES = 200L * 1024 * 1024;
    private static final long KEEP_MS = 24L * 3600 * 1000;
    private static final ExecutorService POOL = Executors.newSingleThreadExecutor();
    private static final List<Future<Shared>> WAITING = new ArrayList<>();

    private ShareIntake() {}

    /** Called for every intent the activity gets (also the first one). Anything but a share is ignored. */
    static void accept(final Context ctx, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) return;
        final List<Uri> uris = uriList(intent);
        final String text = clip(intent.getCharSequenceExtra(Intent.EXTRA_TEXT));
        final String subject = clip(intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT));
        intent.setAction(Intent.ACTION_MAIN); // handled once: a recreated activity must not share again
        final Context app = ctx.getApplicationContext();
        Future<Shared> f = POOL.submit(() -> copyAll(app, uris, text, subject));
        synchronized (WAITING) {
            WAITING.add(f);
        }
    }

    /** What has arrived since the last call; waits for copies in progress. Empty when nothing was shared. */
    static Shared take() {
        List<Future<Shared>> batch;
        synchronized (WAITING) {
            batch = new ArrayList<>(WAITING);
            WAITING.clear();
        }
        Shared all = new Shared();
        for (Future<Shared> f : batch) {
            try {
                Shared s = f.get();
                all.items.addAll(s.items);
                if (!s.text.isEmpty()) all.text = s.text;
                if (!s.subject.isEmpty()) all.subject = s.subject;
            } catch (Exception ignored) {
                // a share that could not be read is skipped
            }
        }
        return all;
    }

    private static String clip(CharSequence c) {
        if (c == null) return "";
        String s = c.toString();
        return s.length() > 20000 ? s.substring(0, 20000) : s;
    }

    @SuppressWarnings("deprecation")
    private static List<Uri> uriList(Intent intent) {
        List<Uri> out = new ArrayList<>();
        if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
            ArrayList<Uri> many = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (many != null) for (Uri u : many) if (u != null) out.add(u);
        } else {
            Uri one = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (one != null) out.add(one);
        }
        ClipData clip = intent.getClipData();
        if (out.isEmpty() && clip != null) {
            for (int i = 0; i < clip.getItemCount(); i++) {
                Uri u = clip.getItemAt(i).getUri();
                if (u != null) out.add(u);
            }
        }
        return out;
    }

    private static Shared copyAll(Context ctx, List<Uri> uris, String text, String subject) {
        Shared s = new Shared();
        s.text = text;
        s.subject = subject;
        File dir = new File(ctx.getCacheDir(), "share");
        //noinspection ResultOfMethodCallIgnored
        dir.mkdirs();
        File[] old = dir.listFiles();
        long now = System.currentTimeMillis();
        if (old != null) for (File f : old) if (now - f.lastModified() > KEEP_MS) f.delete();
        ContentResolver cr = ctx.getContentResolver();
        int n = 0;
        for (Uri uri : uris) {
            if (!"content".equals(uri.getScheme())) continue;
            if ((ctx.getPackageName() + ".fileprovider").equals(uri.getAuthority())) continue;
            try {
                String name = displayName(cr, uri);
                File out = new File(dir, now + "-" + (n++) + "-" + safe(name));
                long size = 0;
                try (InputStream in = cr.openInputStream(uri); OutputStream os = new FileOutputStream(out)) {
                    if (in == null) continue;
                    byte[] buf = new byte[65536];
                    int r;
                    while ((r = in.read(buf)) > 0) {
                        size += r;
                        if (size > MAX_BYTES) break;
                        os.write(buf, 0, r);
                    }
                }
                if (size > MAX_BYTES) {
                    //noinspection ResultOfMethodCallIgnored
                    out.delete();
                    continue;
                }
                Item it = new Item();
                it.name = name;
                String type = cr.getType(uri);
                it.type = type == null ? "" : type;
                it.path = "share/" + out.getName();
                it.size = size;
                s.items.add(it);
            } catch (Exception ignored) {
                // this one file could not be read; the others still arrive
            }
        }
        return s;
    }

    private static String displayName(ContentResolver cr, Uri uri) {
        try (Cursor c = cr.query(uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                String n = c.getString(0);
                if (n != null && !n.isEmpty()) return n;
            }
        } catch (Exception ignored) {
            // fall through to the last path part
        }
        String last = uri.getLastPathSegment();
        return last == null || last.isEmpty() ? "file" : last;
    }

    private static String safe(String name) {
        String s = name.replaceAll("[^A-Za-z0-9._-]", "_");
        return s.length() > 80 ? s.substring(s.length() - 80) : s;
    }
}
