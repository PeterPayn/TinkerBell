package app.tinkerbell.pocketspark;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** WG2: resizable list of tasks due today. Tick = Done (queued for the page), tap the text = open the task. */
public class TodayWidget extends AppWidgetProvider {
    static void update(Context c, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) {
            RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_today);
            Intent svc = new Intent(c, TodayWidgetService.class);
            svc.putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            svc.setData(Uri.parse(svc.toUri(Intent.URI_INTENT_SCHEME)));
            v.setRemoteAdapter(R.id.today_list, svc);
            v.setEmptyView(R.id.today_list, R.id.today_empty);
            v.setOnClickPendingIntent(R.id.today_title, QuickCaptureWidget.open(c, "tinkerbell-pocket://today", 3));
            // Row clicks go to a no-window activity that queues the tick or opens the task.
            Intent tpl = new Intent(c, WidgetActionActivity.class);
            tpl.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            v.setPendingIntentTemplate(R.id.today_list, PendingIntent.getActivity(c, 4, tpl, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_MUTABLE));
            mgr.updateAppWidget(id, v);
        }
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager mgr, int[] ids) {
        update(c, mgr, ids);
    }
}
