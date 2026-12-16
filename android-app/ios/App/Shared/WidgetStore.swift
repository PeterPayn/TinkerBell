import Foundation
import Darwin

// One atomic document, shared only by this app and its widgets. The flock covers both processes.
struct PocketWidgetRow: Codable, Equatable {
    var key: String
    var text: String
}
struct PocketWidgetSnapshot: Codable {
    var v = 1
    var at: Double = 0
    var todayCount = 0
    var briefCount = 0
    var today: [PocketWidgetRow] = []
}
struct PocketWidgetAction: Codable {
    var id = UUID().uuidString
    var key: String
    var op = "done"
    var at = Date().timeIntervalSince1970
}
struct PocketWidgetDocument: Codable {
    var snapshot = PocketWidgetSnapshot()
    var queue: [PocketWidgetAction] = []
}
struct PocketWidgetStore {
    let root: URL
    static func shared() throws -> PocketWidgetStore {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "TinkerBellAppGroup") as? String,
              let root = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
            throw NSError(domain: "PocketWidgets", code: 1, userInfo: [NSLocalizedDescriptionKey:
                "Widgets need the same App Group in the app and widget signing profiles."])
        }
        return PocketWidgetStore(root: root)
    }
    private func locked<T>(_ body: (inout PocketWidgetDocument) throws -> T) throws -> T {
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let fd = open(root.appendingPathComponent("widgets.lock").path, O_CREAT | O_RDWR, S_IRUSR | S_IWUSR)
        guard fd >= 0 else { throw POSIXError(.EIO) }
        defer { close(fd) }
        guard flock(fd, LOCK_EX) == 0 else { throw POSIXError(.EIO) }
        defer { flock(fd, LOCK_UN) }
        let url = root.appendingPathComponent("widgets.json")
        var doc = PocketWidgetDocument()
        if FileManager.default.fileExists(atPath: url.path) {
            doc = try JSONDecoder().decode(PocketWidgetDocument.self, from: Data(contentsOf: url))
        }
        let result = try body(&doc)
        try JSONEncoder().encode(doc).write(to: url, options: [.atomic])
        return result
    }
    func read() throws -> PocketWidgetDocument { try locked { $0 } }
    func save(_ snapshot: PocketWidgetSnapshot) throws {
        try locked { doc in
            doc.snapshot = snapshot
            // A page save racing a widget tick must not put that task back on the widget.
            let pending = Set(doc.queue.map { $0.key })
            doc.snapshot.today.removeAll { pending.contains($0.key) }
        }
    }
    func done(_ key: String) throws {
        guard key.range(of: "^(own|laptop):[A-Za-z0-9_-]+$", options: .regularExpression) != nil else {
            throw POSIXError(.EINVAL)
        }
        try locked { doc in
            guard !doc.queue.contains(where: { $0.key == key }),
                  doc.snapshot.today.contains(where: { $0.key == key }) else { return }
            doc.queue.append(PocketWidgetAction(key: key))
            doc.snapshot.today.removeAll { $0.key == key }
            doc.snapshot.todayCount = max(0, doc.snapshot.todayCount - 1)
            // Brief count is recomputed by Pocket: a Today task need not belong to the brief.
        }
    }
    func acknowledge(_ ids: Set<String>) throws {
        try locked { doc in doc.queue.removeAll { ids.contains($0.id) } }
    }
}
