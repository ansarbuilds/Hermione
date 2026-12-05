import SwiftUI
import WidgetKit

struct HermioneWidgetEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
}

struct HermioneTimelineProvider: TimelineProvider {
    private static let placeholderSnapshot = WidgetSnapshot(
        projectName: "Hermione",
        dueTodayCount: 2,
        overdueCount: 1,
        dueItems: [
            WidgetDueIssue(key: "AB-14", summary: "Verify Mac ↔ iPad E2EE sync", overdue: false),
            WidgetDueIssue(key: "AB-29", summary: "Projects overview cards", overdue: true)
        ],
        sprintName: "Sprint 1",
        sprintPercent: 68,
        sprintDonePoints: 17,
        sprintTotalPoints: 25,
        sprintDaysLeft: 4,
        updatedAt: ""
    )

    func placeholder(in context: Context) -> HermioneWidgetEntry {
        HermioneWidgetEntry(date: Date(), snapshot: Self.placeholderSnapshot)
    }

    func getSnapshot(in context: Context, completion: @escaping (HermioneWidgetEntry) -> Void) {
        let snap = HermioneAppGroup.readWidgetSnapshot() ?? Self.placeholderSnapshot
        completion(HermioneWidgetEntry(date: Date(), snapshot: snap))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<HermioneWidgetEntry>) -> Void) {
        let snap = HermioneAppGroup.readWidgetSnapshot() ?? WidgetSnapshot(
            projectName: "Hermione",
            dueTodayCount: 0,
            overdueCount: 0,
            dueItems: [],
            sprintName: nil,
            sprintPercent: 0,
            sprintDonePoints: 0,
            sprintTotalPoints: 0,
            sprintDaysLeft: nil,
            updatedAt: ""
        )
        let entry = HermioneWidgetEntry(date: Date(), snapshot: snap)
        let next = Calendar.current.date(byAdding: .minute, value: 30, to: Date()) ?? Date()
        completion(Timeline(entries: [entry], policy: .after(next)))
    }
}

struct DueTodayWidgetView: View {
    let entry: HermioneWidgetEntry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        let total = entry.snapshot.dueTodayCount + entry.snapshot.overdueCount
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Image(systemName: "sun.max.fill")
                    .foregroundStyle(.blue)
                Text("Due Today")
                    .font(.caption.weight(.semibold))
                    .foregroundStyle(.secondary)
                Spacer()
                if entry.snapshot.overdueCount > 0 {
                    Text("\(entry.snapshot.overdueCount) late")
                        .font(.caption2.weight(.bold))
                        .padding(.horizontal, 6)
                        .padding(.vertical, 2)
                        .background(Color.red.opacity(0.14))
                        .foregroundStyle(.red)
                        .clipShape(Capsule())
                }
            }

            if family == .systemSmall {
                Spacer()
                Text("\(total)")
                    .font(.system(size: 34, weight: .bold, design: .rounded))
                Text(total == 1 ? "issue needs focus" : "issues due")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            } else {
                if entry.snapshot.dueItems.isEmpty {
                    Spacer()
                    Text("Nothing due today.")
                        .font(.subheadline.weight(.medium))
                    Text("Enjoy a clear runway.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                    Spacer()
                } else {
                    ForEach(entry.snapshot.dueItems.prefix(3), id: \.key) { item in
                        HStack(spacing: 6) {
                            Text(item.key)
                                .font(.caption2.monospaced().weight(.semibold))
                                .foregroundStyle(item.overdue ? .red : .secondary)
                            Text(item.summary)
                                .font(.caption)
                                .lineLimit(1)
                        }
                    }
                    Spacer(minLength: 0)
                }
            }
        }
        .widgetURL(URL(string: "hermione://my-day"))
        .containerBackground(.fill.tertiary, for: .widget)
    }
}

struct SprintProgressWidgetView: View {
    let entry: HermioneWidgetEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: "target")
                    .foregroundStyle(.blue)
                Text(entry.snapshot.sprintName ?? entry.snapshot.projectName)
                    .font(.caption.weight(.semibold))
                    .lineLimit(1)
                Spacer()
            }
            Spacer(minLength: 0)
            Text("\(entry.snapshot.sprintPercent)%")
                .font(.system(size: 30, weight: .bold, design: .rounded))
            ProgressView(value: Double(max(0, min(100, entry.snapshot.sprintPercent))), total: 100.0)
                .tint(.blue)
            HStack {
                Text("\(entry.snapshot.sprintDonePoints)/\(entry.snapshot.sprintTotalPoints) pts")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                Spacer()
                if let days = entry.snapshot.sprintDaysLeft {
                    Text(days == 0 ? "Ends today" : "\(days)d left")
                        .font(.caption2)
                        .foregroundStyle(.secondary)
                }
            }
        }
        .widgetURL(URL(string: "hermione://board"))
        .containerBackground(.fill.tertiary, for: .widget)
    }
}

struct DueTodayWidget: Widget {
    let kind = "HermioneDueTodayWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: HermioneTimelineProvider()) { entry in
            DueTodayWidgetView(entry: entry)
        }
        .configurationDisplayName("Due Today")
        .description("See issues due today and overdue in Hermione.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

struct SprintProgressWidget: Widget {
    let kind = "HermioneSprintWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: HermioneTimelineProvider()) { entry in
            SprintProgressWidgetView(entry: entry)
        }
        .configurationDisplayName("Sprint Progress")
        .description("Track your active sprint progress and remaining days.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}

@main
struct HermioneWidgetBundle: WidgetBundle {
    var body: some Widget {
        DueTodayWidget()
        SprintProgressWidget()
    }
}
