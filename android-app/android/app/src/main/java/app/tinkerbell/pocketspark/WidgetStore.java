package app.tinkerbell.pocketspark;

import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** WG2: the snapshot the page writes (today list, brief count) and the queue of ticks made in the widgets. */
final class WidgetStore {
    private static final String PREFS = "tinkerbell_widgets";
    private static final String SNAPSHOT = "snapshot";
    private static final String QUEUE = "queue";

    private WidgetStore() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static JSONObject snapshot(Context c) {
        try {
            return new JSONObject(prefs(c).getString(SNAPSHOT, "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    static void saveSnapshot(Context c, String json) {
        prefs(c).edit().putString(SNAPSHOT, json).apply();
        refresh(c);
    }

    /** Ticking in a widget: remember it for the page and take the row out of the snapshot at once. */
    static synchronized void queueDone(Context c, String key) {
        try {
            JSONArray queue = new JSONArray(prefs(c).getString(QUEUE, "[]"));
            JSONObject entry = new JSONObject();
            entry.put("key", key);
            entry.put("op", "done");
            entry.put("at", System.currentTimeMillis() / 1000);
            queue.put(entry);
            JSONObject snap = snapshot(c);
            JSONArray today = snap.optJSONArray("today");
            if (today != null) {
                JSONArray kept = new JSONArray();
                for (int i = 0; i < today.length(); i++) {
                    JSONObject row = today.getJSONObject(i);
                    if (!key.equals(row.optString("key"))) kept.put(row);
                }
                snap.put("today", kept);
                snap.put("todayCount", Math.max(0, snap.optInt("todayCount", 0) - 1));
            }
            prefs(c).edit().putString(QUEUE, queue.toString()).putString(SNAPSHOT, snap.toString()).apply();
        } catch (JSONException e) {
            return;
        }
        refresh(c);
    }

    /** Returns the queue as JSON text and empties it. */
    static synchronized String takeQueue(Context c) {
        String queue = prefs(c).getString(QUEUE, "[]");
        prefs(c).edit().putString(QUEUE, "[]").apply();
        return queue;
    }

    static void refresh(Context c) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(c);
        BriefWidget.update(c, mgr, mgr.getAppWidgetIds(new ComponentName(c, BriefWidget.class)));
        int[] ids = mgr.getAppWidgetIds(new ComponentName(c, TodayWidget.class));
        mgr.notifyAppWidgetViewDataChanged(ids, R.id.today_list);
        TodayWidget.update(c, mgr, ids);
    }
}
