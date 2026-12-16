import Capacitor

extension Notification.Name { static let pocketShortcut = Notification.Name("PocketShortcut") }
@objc(PocketShortcutsPlugin)
public class PocketShortcutsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PocketShortcutsPlugin"
    public let jsName = "PocketShortcuts"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "takeLaunch", returnType: CAPPluginReturnPromise)]
    static var pending: String?
    private var observer: NSObjectProtocol?
    public override func load() {
        observer = NotificationCenter.default.addObserver(forName: .pocketShortcut, object: nil, queue: .main) { [weak self] note in
            guard let url = note.object as? String else { return }
            self?.notifyListeners("shortcut", data: ["url": url], retainUntilConsumed: true)
            PocketShortcutsPlugin.pending = nil
        }
    }
    deinit { if let observer = observer { NotificationCenter.default.removeObserver(observer) } }
    @objc func takeLaunch(_ call: CAPPluginCall) {
        let url = Self.pending
        Self.pending = nil
        call.resolve(["url": url ?? ""])
    }
}
