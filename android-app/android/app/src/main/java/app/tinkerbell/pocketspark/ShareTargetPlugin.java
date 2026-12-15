package app.tinkerbell.pocketspark;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** AT2b: hands the page what other apps shared (see ShareIntake). One method: takeShared. */
@CapacitorPlugin(name = "ShareTarget")
public class ShareTargetPlugin extends Plugin {
    @PluginMethod
    public void takeShared(PluginCall call) {
        ShareIntake.Shared s = ShareIntake.take();
        JSArray items = new JSArray();
        for (ShareIntake.Item i : s.items) {
            JSObject o = new JSObject();
            o.put("name", i.name);
            o.put("type", i.type);
            o.put("path", i.path);
            o.put("size", i.size);
            items.put(o);
        }
        JSObject out = new JSObject();
        out.put("items", items);
        out.put("text", s.text);
        out.put("subject", s.subject);
        call.resolve(out);
    }
}
