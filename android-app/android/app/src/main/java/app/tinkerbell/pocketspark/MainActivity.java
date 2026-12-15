package app.tinkerbell.pocketspark;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WidgetBridgePlugin.class); // WG2: must come before super.onCreate
        super.onCreate(savedInstanceState);
    }
}
