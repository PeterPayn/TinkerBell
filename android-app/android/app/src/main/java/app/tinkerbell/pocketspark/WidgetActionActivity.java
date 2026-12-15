package app.tinkerbell.pocketspark;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

/** WG2: no window. A tick in the Today widget lands in the queue; a tap on a row opens that task in the app. */
public class WidgetActionActivity extends Activity {
    static final String EXTRA_KEY = "tb_key";
    static final String EXTRA_OP = "tb_op";

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String key = getIntent().getStringExtra(EXTRA_KEY);
        String op = getIntent().getStringExtra(EXTRA_OP);
        if (key != null && "done".equals(op)) {
            WidgetStore.queueDone(this, key);
        } else if (key != null && "open".equals(op)) {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse("tinkerbell-pocket://task/" + key), this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(i);
        }
        finish();
    }
}
