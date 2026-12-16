import Foundation

@main
struct StoreTests {
    static func check(_ value: Bool) { precondition(value) }
    static func main() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: root) }
        let store = PocketWidgetStore(root: root)
        let snapshot = PocketWidgetSnapshot(at: Date().timeIntervalSince1970, todayCount: 2, briefCount: 1,
            today: [PocketWidgetRow(key: "own:a", text: "Private item"), PocketWidgetRow(key: "laptop:2", text: "Water plants")])
        try store.save(snapshot)
        try store.done("own:a")
        try store.done("own:a") // repeated taps never make a second action
        var doc = try store.read()
        assert(doc.queue.count == 1 && doc.snapshot.todayCount == 1)
        assert(doc.snapshot.today.map { $0.key } == ["laptop:2"])
        let first = doc.queue[0].id
        try store.save(snapshot) // stale page save cannot resurrect a pending task
        check(try store.read().snapshot.today.map { $0.key } == ["laptop:2"])
        try store.done("laptop:2")
        try store.acknowledge([first]) // a new action survives acknowledgement of the old one
        doc = try store.read()
        assert(doc.queue.count == 1 && doc.queue[0].key == "laptop:2")
        check(try store.read().queue.count == 1) // reads never consume the queue
        do { try store.done("../../outside"); fatalError("bad key accepted") }
        catch is POSIXError {}
        try store.acknowledge(Set(doc.queue.map { $0.id }))
        check(try store.read().queue.isEmpty)
        try store.save(snapshot)
        DispatchQueue.concurrentPerform(iterations: 24) { _ in try! store.done("own:a") }
        check(try store.read().queue.count == 1) // interprocess lock also serializes racing threads
        let corrupt = root.appendingPathComponent("widgets.json")
        try Data("broken".utf8).write(to: corrupt)
        do { _ = try store.read(); fatalError("corrupt data overwritten") } catch is DecodingError {}
        check(try String(contentsOf: corrupt, encoding: .utf8) == "broken")
        print("iOS widget store: 10 persistence, queue and concurrency checks passed")
    }
}
