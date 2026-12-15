package app.tinkerbell.pocketspark;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

/** WG2: small widget "Brief: 4 today"; a tap opens the deck (tinkerbell-pocket://brief). */
public class BriefWidget extends AppWidgetProvider {
    static void update(Context c, AppWidgetManager mgr, int[] ids) {
        int n = WidgetStore.snapshot(c).optInt("briefCount", 0);
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_brief);
            v.setTextViewText(R.id.brief_text, n == 0 ? c.getString(R.string.widget_brief_none) : c.getString(R.string.widget_brief_count, n));
            v.setOnClickPendingIntent(R.id.brief_root, QuickCaptureWidget.open(c, "tinkerbell-pocket://brief", 2));
            mgr.updateAppWidget(id, v);
        }
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager mgr, int[] ids) {
        update(c, mgr, ids);
    }
}
