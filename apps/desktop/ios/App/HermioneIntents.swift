import AppIntents
import Foundation
import WidgetKit

@available(iOS 16.0, *)
enum HermioneIssueKindEnum: String, AppEnum {
    case task
    case bug
    case story

    static var typeDisplayRepresentation: TypeDisplayRepresentation {
        "Issue Type"
    }

    static var caseDisplayRepresentations: [HermioneIssueKindEnum: DisplayRepresentation] {
        [
            .task: "Task",
            .bug: "Bug",
            .story: "Story"
        ]
    }
}

@available(iOS 16.0, *)
struct AddHermioneIssueIntent: AppIntent {
    static var title: LocalizedStringResource = "Add Issue to Hermione"
    static var description = IntentDescription("Capture a task, bug, or note straight into your Hermione Triage inbox.")
    static var openAppWhenRun: Bool = false

    @Parameter(title: "Summary", requestValueDialog: "What needs doing?")
    var summary: String

    @Parameter(title: "Type", default: .task)
    var kind: HermioneIssueKindEnum

    @Parameter(title: "Notes")
    var notes: String?

    func perform() async throws -> some IntentResult & ProvidesDialog {
        let trimmed = summary.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return .result(dialog: "Please provide a summary for the issue.")
        }
        let item = SharedInboxItem(
            summary: String(trimmed.prefix(255)),
            notes: notes?.trimmingCharacters(in: .whitespacesAndNewlines),
            url: nil,
            kind: kind.rawValue
        )
        try HermioneAppGroup.appendInboxItem(item)
        WidgetCenter.shared.reloadAllTimelines()
        return .result(dialog: "Added “\(trimmed)” to Hermione Triage.")
    }
}

@available(iOS 16.0, *)
struct OpenHermioneTodayIntent: AppIntent {
    static var title: LocalizedStringResource = "Show Today in Hermione"
    static var description = IntentDescription("Open Hermione to your focused list for today.")
    static var openAppWhenRun: Bool = true

    func perform() async throws -> some IntentResult {
        .result()
    }
}

@available(iOS 16.0, *)
struct HermioneShortcutsProvider: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: AddHermioneIssueIntent(),
            phrases: [
                "Add a task in \(.applicationName)",
                "Add a bug to \(.applicationName)",
                "Capture an issue in \(.applicationName)"
            ],
            shortTitle: "Add Issue",
            systemImageName: "plus.circle.fill"
        )
        AppShortcut(
            intent: OpenHermioneTodayIntent(),
            phrases: [
                "Show my day in \(.applicationName)",
                "What's due today in \(.applicationName)"
            ],
            shortTitle: "My Day",
            systemImageName: "sun.max.fill"
        )
    }
}
