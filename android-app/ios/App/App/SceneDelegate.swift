import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = PocketBridgeViewController()
        window?.makeKeyAndVisible()

        if let shortcut = connectionOptions.shortcutItem { PocketShortcutsPlugin.pending = shortcut.type }
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func windowScene(_ windowScene: UIWindowScene, performActionFor shortcutItem: UIApplicationShortcutItem,
                     completionHandler: @escaping (Bool) -> Void) {
        PocketShortcutsPlugin.pending = shortcutItem.type
        NotificationCenter.default.post(name: .pocketShortcut, object: shortcutItem.type)
        completionHandler(true)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

// SY1 local Bonjour discovery. It carries device IDs and addresses only, never pairing keys.
class PocketBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(WifiDiscoveryPlugin())
        bridge?.registerPluginInstance(WidgetBridgePlugin())
        bridge?.registerPluginInstance(PocketShortcutsPlugin())
    }
}

@objc(WifiDiscoveryPlugin)
public class WifiDiscoveryPlugin: CAPPlugin, CAPBridgedPlugin, NetServiceBrowserDelegate, NetServiceDelegate {
    public let identifier = "WifiDiscoveryPlugin"
    public let jsName = "WifiDiscovery"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "discover", returnType: CAPPluginReturnPromise), CAPPluginMethod(name: "readChunk", returnType: CAPPluginReturnPromise)]
    private var browser: NetServiceBrowser?
    private var services: [NetService] = []
    private var call: CAPPluginCall?
    private var device = ""
    private var addresses: [String] = []
    private var finishWork: DispatchWorkItem?

    @objc func readChunk(_ call: CAPPluginCall) {
        DispatchQueue.global(qos: .utility).async {
            let path = call.getString("path") ?? ""
            let offset = call.getDouble("offset") ?? 0
            let length = call.getInt("length") ?? 196608
            guard path.range(of: "^attachments/[a-f0-9]{64}$", options: .regularExpression) != nil,
                  offset >= 0, offset <= 9007199254740991, offset.rounded() == offset,
                  length >= 0, length <= 196608 else { call.reject("Invalid attachment range."); return }
            do {
                let root = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
                let file = try FileHandle(forReadingFrom: root.appendingPathComponent(path))
                defer { try? file.close() }
                try file.seek(toOffset: UInt64(offset))
                let bytes = try file.read(upToCount: length) ?? Data()
                call.resolve(["data": bytes.base64EncodedString()])
            } catch { call.reject("Could not read the attachment.") }
        }
    }
    @objc func discover(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.call == nil else { call.reject("Wi-Fi discovery is busy."); return }
            self.call = call
            self.device = call.getString("device") ?? ""
            self.addresses = []
            self.services = []
            let browser = NetServiceBrowser()
            self.browser = browser
            browser.delegate = self
            browser.searchForServices(ofType: "_tinkerbell._tcp.", inDomain: "local.")
            let work = DispatchWorkItem { [weak self] in self?.finishDiscovery() }
            self.finishWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 3.5, execute: work)
        }
    }
    public func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
        guard services.count < 32 else { return }
        services.append(service)
        service.delegate = self
        service.resolve(withTimeout: 2)
    }
    public func netServiceDidResolveAddress(_ sender: NetService) {
        guard let data = sender.txtRecordData(),
              let id = NetService.dictionary(fromTXTRecord: data)["device"],
              String(data: id, encoding: .utf8) == device,
              let host = sender.hostName, sender.port > 0 else { return }
        addresses.append("http://\(host.trimmingCharacters(in: CharacterSet(charactersIn: "."))):\(sender.port)")
    }
    public func netServiceBrowser(_ browser: NetServiceBrowser, didNotSearch errorDict: [String: NSNumber]) {
        finishDiscovery()
    }
    private func finishDiscovery() {
        finishWork?.cancel(); finishWork = nil
        browser?.stop(); browser = nil
        services.forEach { $0.stop() }; services = []
        call?.resolve(["addresses": Array(Set(addresses))]); call = nil
    }
}
