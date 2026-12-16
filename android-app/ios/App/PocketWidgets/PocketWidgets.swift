import SwiftUI
import WidgetKit

struct PocketEntry: TimelineEntry {
    var date: Date
    var snapshot: PocketWidgetSnapshot
    var available: Bool = true
}
struct PocketProvider: TimelineProvider {
    func placeholder(in context: Context) -> PocketEntry { PocketEntry(date: Date(), snapshot: PocketWidgetSnapshot()) }
    func getSnapshot(in context: Context, completion: @escaping (PocketEntry) -> Void) { completion(entry()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<PocketEntry>) -> Void) {
        // Daily selection belongs to Pocket. Never present yesterday's snapshot as today's tasks.
        let tomorrow = Calendar.current.date(byAdding: .day, value: 1, to: Calendar.current.startOfDay(for: Date()))!
        completion(Timeline(entries: [entry()], policy: .after(tomorrow)))
    }
    private func entry() -> PocketEntry {
        do { return PocketEntry(date: Date(), snapshot: try PocketWidgetStore.shared().read().snapshot) }
        catch { return PocketEntry(date: Date(), snapshot: PocketWidgetSnapshot(), available: false) }
    }
}
struct PocketSurface<Content: View>: View {
    let content: Content
    init(@ViewBuilder content: () -> Content) { self.content = content() }
    var body: some View {
        if #available(iOS 17.0, *) { content.containerBackground(.background, for: .widget) }
        else { content.padding().background(Color(.systemBackground)) }
    }
}
struct PocketCountView: View {
    var entry: PocketEntry
    var capture: Bool
    var body: some View {
        PocketSurface {
            VStack(alignment: .leading, spacing: 8) {
                Label(capture ? "New task" : "Brief", systemImage: capture ? "plus" : "rectangle.stack")
                    .font(.headline)
                if capture { Text("Catch a thought").font(.caption) }
                else if !entry.available { Text("Open Pocket to connect widgets").font(.caption) }
                else if Calendar.current.isDateInToday(Date(timeIntervalSince1970: entry.snapshot.at)) {
                    Text("\(entry.snapshot.briefCount) today").font(.title2)
                } else { Text("Open Pocket to refresh").font(.caption) }
                Spacer(minLength: 0)
                Text("TinkerBell Pocket").font(.caption2).foregroundStyle(.secondary)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }.widgetURL(URL(string: capture ? "tinkerbell-pocket://new" : "tinkerbell-pocket://brief"))
    }
}
struct PocketTodayView: View {
    var entry: PocketEntry
    @Environment(\.widgetFamily) var family
    var body: some View {
        PocketSurface {
            VStack(alignment: .leading, spacing: 6) {
                Link(destination: URL(string: "tinkerbell-pocket://today")!) {
                    Text(Calendar.current.isDateInToday(Date(timeIntervalSince1970: entry.snapshot.at)) ? "Today · \(entry.snapshot.todayCount)" : "Today").font(.headline)
                }
                if !entry.available { Text("Open Pocket to connect widgets").font(.caption) }
                else if !Calendar.current.isDateInToday(Date(timeIntervalSince1970: entry.snapshot.at)) {
                    Text("Open Pocket to refresh").font(.caption)
                } else if entry.snapshot.today.isEmpty { Text("All clear").font(.caption) }
                else {
                    ForEach(Array(entry.snapshot.today.prefix(family == .systemLarge ? 6 : 3)), id: \.key) { row in
                        HStack(spacing: 8) {
                            if #available(iOS 17.0, *) {
                                Button(intent: PocketDoneIntent(key: row.key)) {
                                    Image(systemName: "circle").font(.title3)
                                }.buttonStyle(.plain).accessibilityLabel("Mark done: " + row.text)
                            }
                            Link(destination: URL(string: "tinkerbell-pocket://task/" + row.key)!) {
                                Text(row.text).font(.subheadline).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
                            }
                        }
                    }
                }
                Spacer(minLength: 0)
                Text("Ticks save when Pocket opens").font(.caption2).foregroundStyle(.secondary)
            }.frame(maxWidth: .infinity, alignment: .leading)
        }.widgetURL(URL(string: "tinkerbell-pocket://today"))
    }
}
struct PocketCaptureWidget: Widget {
    let kind = "PocketCapture"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: PocketProvider()) { PocketCountView(entry: $0, capture: true) }
            .configurationDisplayName("Quick capture").description("Open a new task with the keyboard ready.")
            .supportedFamilies([.systemSmall])
    }
}
struct PocketBriefWidget: Widget {
    let kind = "PocketBrief"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: PocketProvider()) { PocketCountView(entry: $0, capture: false) }
            .configurationDisplayName("Brief").description("Tasks that need you today. Tap to open the deck.")
            .supportedFamilies([.systemSmall])
    }
}
struct PocketTodayWidget: Widget {
    let kind = "PocketToday"
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: PocketProvider()) { PocketTodayView(entry: $0) }
            .configurationDisplayName("Today").description("Open today's tasks. On iOS 17 or later, tick Done here.")
            .supportedFamilies([.systemMedium, .systemLarge])
    }
}
@main
struct PocketWidgets: WidgetBundle {
    var body: some Widget {
        PocketCaptureWidget()
        PocketTodayWidget()
        PocketBriefWidget()
    }
}
