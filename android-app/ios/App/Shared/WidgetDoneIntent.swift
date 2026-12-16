import AppIntents
import WidgetKit

@available(iOS 17.0, *)
struct PocketDoneIntent: AppIntent {
    static var title: LocalizedStringResource = "Mark task done"
    static var openAppWhenRun = false
    @Parameter(title: "Task") var key: String
    init() {}
    init(key: String) { self.key = key }
    func perform() async throws -> some IntentResult {
        try PocketWidgetStore.shared().done(key)
        WidgetCenter.shared.reloadAllTimelines()
        return .result()
    }
}
