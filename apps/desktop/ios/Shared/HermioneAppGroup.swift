import Foundation

public struct SharedInboxItem: Codable, Sendable {
    public let id: String
    public let summary: String
    public let notes: String?
    public let url: String?
    public let kind: String
    public let createdAt: String

    public init(
        id: String = UUID().uuidString,
        summary: String,
        notes: String? = nil,
        url: String? = nil,
        kind: String = "task",
        createdAt: String = ISO8601DateFormatter().string(from: Date())
    ) {
        self.id = id
        self.summary = summary
        self.notes = notes
        self.url = url
        self.kind = kind
        self.createdAt = createdAt
    }
}

public struct WidgetDueIssue: Codable, Sendable {
    public let key: String
    public let summary: String
    public let overdue: Bool
}

public struct WidgetSnapshot: Codable, Sendable {
    public let projectName: String
    public let dueTodayCount: Int
    public let overdueCount: Int
    public let dueItems: [WidgetDueIssue]
    public let sprintName: String?
    public let sprintPercent: Int
    public let sprintDonePoints: Int
    public let sprintTotalPoints: Int
    public let sprintDaysLeft: Int?
    public let updatedAt: String
}

public enum HermioneAppGroup {
    public static let identifier = "group.com.ansarbuilds.hermione"

    public static var containerDirectory: URL {
        if let groupURL = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: identifier) {
            return groupURL
        }
        let fallback = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("HermioneAppGroup", isDirectory: true)
        try? FileManager.default.createDirectory(at: fallback, withIntermediateDirectories: true)
        return fallback
    }

    private static var inboxURL: URL {
        containerDirectory.appendingPathComponent("shared-inbox.json")
    }

    private static var widgetSnapshotURL: URL {
        containerDirectory.appendingPathComponent("widget-snapshot.json")
    }

    public static func appendInboxItem(_ item: SharedInboxItem) throws {
        var items = readInboxItems()
        items.append(item)
        let data = try JSONEncoder().encode(items)
        try data.write(to: inboxURL, options: .atomic)
    }

    public static func readInboxItems() -> [SharedInboxItem] {
        guard let data = try? Data(contentsOf: inboxURL),
              let items = try? JSONDecoder().decode([SharedInboxItem].self, from: data) else {
            return []
        }
        return items
    }

    public static func drainInboxItems() -> [SharedInboxItem] {
        let items = readInboxItems()
        if !items.isEmpty {
            try? FileManager.default.removeItem(at: inboxURL)
        }
        return items
    }

    public static func writeWidgetSnapshot(jsonData: Data) throws {
        try jsonData.write(to: widgetSnapshotURL, options: .atomic)
    }

    public static func readWidgetSnapshot() -> WidgetSnapshot? {
        guard let data = try? Data(contentsOf: widgetSnapshotURL) else { return nil }
        return try? JSONDecoder().decode(WidgetSnapshot.self, from: data)
    }
}
