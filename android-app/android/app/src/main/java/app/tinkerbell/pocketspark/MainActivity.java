package app.tinkerbell.pocketspark;

import android.content.Intent;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private boolean restored;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        restored = savedInstanceState != null; // a restored activity gets its old intent again: not a new share
        registerPlugin(WifiDiscoveryPlugin.class);
        registerPlugin(WidgetBridgePlugin.class); // WG2: must come before super.onCreate
        registerPlugin(ShareTargetPlugin.class); // AT2b: same
        super.onCreate(savedInstanceState);
    }

    // BridgeActivity also calls this once with the launch intent, so a cold start from a share is covered.
    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (!restored) ShareIntake.accept(this, intent);
        restored = false;
    }
}
