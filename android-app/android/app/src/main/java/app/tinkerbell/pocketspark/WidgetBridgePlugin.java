package app.tinkerbell.pocketspark;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** WG2: the page saves the widget snapshot here and picks up ticks made in the Today widget. */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {
    @PluginMethod
    public void save(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("json missing");
            return;
        }
        WidgetStore.saveSnapshot(getContext(), json);
        call.resolve();
    }

    @PluginMethod
    public void takeQueue(PluginCall call) {
        JSObject out = new JSObject();
        out.put("json", WidgetStore.takeQueue(getContext()));
        call.resolve(out);
    }
}
