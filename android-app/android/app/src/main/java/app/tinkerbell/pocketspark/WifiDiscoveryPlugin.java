package app.tinkerbell.pocketspark;

import android.content.Context;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Handler;
import android.os.Looper;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.concurrent.atomic.AtomicBoolean;

/** Bonjour discovery only. Secrets and task contents never enter discovery broadcasts. */
@CapacitorPlugin(name = "WifiDiscovery")
public class WifiDiscoveryPlugin extends Plugin {
    private final Handler timer = new Handler(Looper.getMainLooper());
    private boolean busy;
    @PluginMethod
    public void readChunk(PluginCall call) {
        getBridge().execute(() -> {
            String path = call.getString("path", "");
            Long offset = call.getLong("offset", 0L);
            Integer length = call.getInt("length", 196608);
            if (!path.matches("attachments/[a-f0-9]{64}") || offset < 0 || length < 0 || length > 196608) {
                call.reject("Invalid attachment range."); return;
            }
            try (java.io.RandomAccessFile file = new java.io.RandomAccessFile(new java.io.File(getContext().getFilesDir(), path), "r")) {
                file.seek(offset);
                byte[] bytes = new byte[(int) Math.min(length, Math.max(0, file.length() - offset))];
                file.readFully(bytes);
                JSObject result = new JSObject(); result.put("data", android.util.Base64.encodeToString(bytes, android.util.Base64.NO_WRAP)); call.resolve(result);
            } catch (Exception e) { call.reject("Could not read the attachment."); }
        });
    }
    @PluginMethod
    public void discover(PluginCall call) {
        getActivity().runOnUiThread(() -> start(call));
    }
    @SuppressWarnings("deprecation")
    private void start(PluginCall call) {
        if (busy) { call.reject("Wi-Fi discovery is busy."); return; }
        busy = true;
        NsdManager nsd = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        JSArray addresses = new JSArray();
        AtomicBoolean finished = new AtomicBoolean(false);
        ArrayDeque<NsdServiceInfo> pending = new ArrayDeque<>();
        String device = call.getString("device", "");
        NsdManager.DiscoveryListener[] listener = new NsdManager.DiscoveryListener[1];
        Runnable done = () -> {
            if (!finished.compareAndSet(false, true)) return;
            try { nsd.stopServiceDiscovery(listener[0]); } catch (Exception ignored) { }
            busy = false;
            JSObject result = new JSObject(); result.put("addresses", addresses); call.resolve(result);
        };
        boolean[] resolving = {false};
        Runnable[] resolve = new Runnable[1];
        resolve[0] = () -> {
            if (finished.get() || resolving[0] || pending.isEmpty()) return;
            resolving[0] = true;
            NsdServiceInfo service = pending.remove();
            nsd.resolveService(service, new NsdManager.ResolveListener() {
                public void onResolveFailed(NsdServiceInfo s, int error) { timer.post(() -> {resolving[0] = false; resolve[0].run();}); }
                public void onServiceResolved(NsdServiceInfo s) {
                    byte[] id = s.getAttributes().get("device");
                    if (!finished.get() && id != null && device.equals(new String(id, StandardCharsets.UTF_8)) && s.getHost() != null) {
                        String host = s.getHost().getHostAddress();
                        if (host != null && !host.contains(":")) addresses.put("http://" + host + ":" + s.getPort());
                    }
                    timer.post(() -> {resolving[0] = false; resolve[0].run();});
                }
            });
        };
        listener[0] = new NsdManager.DiscoveryListener() {
            public void onDiscoveryStarted(String type) { }
            public void onDiscoveryStopped(String type) { }
            public void onServiceLost(NsdServiceInfo service) { }
            public void onStartDiscoveryFailed(String type, int error) { timer.post(done); }
            public void onStopDiscoveryFailed(String type, int error) { }
            public void onServiceFound(NsdServiceInfo service) {
                // Resolve one at a time: older Android versions reject concurrent resolve calls.
                timer.post(() -> { if (!finished.get() && pending.size() < 16) {pending.add(service); resolve[0].run();} });
            }
        };
        try {
            nsd.discoverServices("_tinkerbell._tcp.", NsdManager.PROTOCOL_DNS_SD, listener[0]);
            timer.postDelayed(resolve[0], 1500);
            timer.postDelayed(done, 3500);
        } catch (Exception e) { done.run(); }
    }
}
