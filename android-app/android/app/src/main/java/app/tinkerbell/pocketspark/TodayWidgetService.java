package app.tinkerbell.pocketspark;

import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;
import android.widget.RemoteViewsService;
import org.json.JSONArray;
import org.json.JSONObject;

/** WG2: feeds the Today widget list from the saved snapshot. */
public class TodayWidgetService extends RemoteViewsService {
    @Override
    public RemoteViewsFactory onGetViewFactory(Intent intent) {
        return new Factory(getApplicationContext());
    }

    static class Factory implements RemoteViewsFactory {
        private final Context context;
        private JSONArray rows = new JSONArray();

        Factory(Context context) {
            this.context = context;
        }

        @Override public void onCreate() { load(); }
        @Override public void onDataSetChanged() { load(); }
        @Override public void onDestroy() {}
        @Override public int getCount() { return rows.length(); }
        @Override public RemoteViews getLoadingView() { return null; }
        @Override public int getViewTypeCount() { return 1; }
        @Override public boolean hasStableIds() { return false; }
        @Override public long getItemId(int position) { return position; }

        private void load() {
            JSONArray today = WidgetStore.snapshot(context).optJSONArray("today");
            rows = today == null ? new JSONArray() : today;
        }

        @Override
        public RemoteViews getViewAt(int position) {
            RemoteViews v = new RemoteViews(context.getPackageName(), R.layout.widget_today_row);
            JSONObject row = rows.optJSONObject(position);
            if (row == null) return v;
            String key = row.optString("key");
            v.setTextViewText(R.id.row_text, row.optString("text"));
            Intent tick = new Intent();
            tick.putExtra(WidgetActionActivity.EXTRA_KEY, key);
            tick.putExtra(WidgetActionActivity.EXTRA_OP, "done");
            v.setOnClickFillInIntent(R.id.row_tick, tick);
            Intent open = new Intent();
            open.putExtra(WidgetActionActivity.EXTRA_KEY, key);
            open.putExtra(WidgetActionActivity.EXTRA_OP, "open");
            v.setOnClickFillInIntent(R.id.row_text, open);
            return v;
        }
    }
}
