package app.tinkerbell.pocketspark;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** WG2: one row; a tap opens Pocket with the keyboard up (tinkerbell-pocket://new). */
public class QuickCaptureWidget extends AppWidgetProvider {
    static PendingIntent open(Context c, String link, int code) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(link), c, MainActivity.class);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_quick);
            v.setOnClickPendingIntent(R.id.quick_root, open(c, "tinkerbell-pocket://new", 1));
            mgr.updateAppWidget(id, v);
        }
    }
}
