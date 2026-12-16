import Capacitor
import WidgetKit

@objc(WidgetBridgePlugin)
public class WidgetBridgePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "WidgetBridgePlugin"
    public let jsName = "WidgetBridge"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "save", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeQueue", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ackQueue", returnType: CAPPluginReturnPromise)
    ]
    @objc func save(_ call: CAPPluginCall) {
        do {
            let data = Data((call.getString("json") ?? "").utf8)
            let snapshot = try JSONDecoder().decode(PocketWidgetSnapshot.self, from: data)
            try PocketWidgetStore.shared().save(snapshot)
            WidgetCenter.shared.reloadAllTimelines()
            call.resolve()
        } catch { call.reject(error.localizedDescription) }
    }
    // Non-destructive read. The page acknowledges only after both storage copies saved.
    @objc func takeQueue(_ call: CAPPluginCall) {
        do {
            let queue = try PocketWidgetStore.shared().read().queue
            let json = String(decoding: try JSONEncoder().encode(queue), as: UTF8.self)
            call.resolve(["json": json])
        } catch { call.reject(error.localizedDescription) }
    }
    @objc func ackQueue(_ call: CAPPluginCall) {
        do {
            try PocketWidgetStore.shared().acknowledge(Set(call.getArray("ids", String.self) ?? []))
            call.resolve()
        } catch { call.reject(error.localizedDescription) }
    }
}
