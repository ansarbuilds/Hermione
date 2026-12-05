import SwiftUI
import UIKit
import UniformTypeIdentifiers
import WidgetKit

@objc(ShareViewController)
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        Task { @MainActor [weak self] in
            guard let self else { return }
            let extracted = await self.extractSharedContent()
            let sheet = ShareCaptureSheet(
                initialSummary: extracted.title,
                initialNotes: extracted.notes,
                sharedURL: extracted.url,
                onSave: { [weak self = self] summary, notes, url, kind in
                    let item = SharedInboxItem(summary: summary, notes: notes, url: url, kind: kind)
                    try? HermioneAppGroup.appendInboxItem(item)
                    WidgetCenter.shared.reloadAllTimelines()
                    self?.extensionContext?.completeRequest(returningItems: [], completionHandler: nil)
                },
                onCancel: { [weak self = self] in
                    let err = NSError(domain: "com.ansarbuilds.hermione.share", code: 0, userInfo: nil)
                    self?.extensionContext?.cancelRequest(withError: err)
                }
            )
            let host = UIHostingController(rootView: sheet)
            addChild(host)
            host.view.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(host.view)
            NSLayoutConstraint.activate([
                host.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
                host.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
                host.view.topAnchor.constraint(equalTo: view.topAnchor),
                host.view.bottomAnchor.constraint(equalTo: view.bottomAnchor)
            ])
            host.didMove(toParent: self)
        }
    }

    private func extractSharedContent() async -> (title: String, notes: String?, url: String?) {
        guard let items = extensionContext?.inputItems as? [NSExtensionItem] else {
            return ("", nil, nil)
        }
        var foundTitle = ""
        var foundText = ""
        var foundURL: String? = nil

        for item in items {
            if foundTitle.isEmpty, let attributed = item.attributedContentText?.string.trimmingCharacters(in: .whitespacesAndNewlines), !attributed.isEmpty {
                foundTitle = String(attributed.prefix(200))
            }
            guard let providers = item.attachments else { continue }
            for provider in providers {
                if foundURL == nil, provider.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                    if let url = try? await provider.loadItem(forTypeIdentifier: UTType.url.identifier) as? URL {
                        foundURL = url.absoluteString
                        if foundTitle.isEmpty {
                            foundTitle = url.host ?? url.absoluteString
                        }
                    }
                } else if foundText.isEmpty, provider.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                    if let text = try? await provider.loadItem(forTypeIdentifier: UTType.plainText.identifier) as? String {
                        let clean = text.trimmingCharacters(in: .whitespacesAndNewlines)
                        if foundTitle.isEmpty {
                            foundTitle = String(clean.components(separatedBy: .newlines).first?.prefix(200) ?? "")
                        }
                        foundText = clean
                    }
                }
            }
        }
        return (foundTitle, foundText.isEmpty ? nil : foundText, foundURL)
    }
}

private struct ShareCaptureSheet: View {
    @State var summary: String
    @State var notes: String
    @State var kind: String = "task"
    let sharedURL: String?
    let onSave: (String, String?, String?, String) -> Void
    let onCancel: () -> Void

    init(
        initialSummary: String,
        initialNotes: String?,
        sharedURL: String?,
        onSave: @escaping (String, String?, String?, String) -> Void,
        onCancel: @escaping () -> Void
    ) {
        _summary = State(initialValue: initialSummary)
        _notes = State(initialValue: initialNotes ?? "")
        self.sharedURL = sharedURL
        self.onSave = onSave
        self.onCancel = onCancel
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Summary") {
                    TextField("What needs doing?", text: $summary)
                }
                Section("Type") {
                    Picker("Issue type", selection: $kind) {
                        Text("Task").tag("task")
                        Text("Bug").tag("bug")
                        Text("Story").tag("story")
                    }
                    .pickerStyle(.segmented)
                }
                if let sharedURL {
                    Section("Shared Link") {
                        Text(sharedURL)
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                    }
                }
                Section("Notes") {
                    TextEditor(text: $notes)
                        .frame(minHeight: 84)
                }
            }
            .navigationTitle("Save to Hermione")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel", action: onCancel)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        let cleanSummary = summary.trimmingCharacters(in: .whitespacesAndNewlines)
                        let cleanNotes = notes.trimmingCharacters(in: .whitespacesAndNewlines)
                        onSave(
                            cleanSummary.isEmpty ? (sharedURL ?? "Shared item") : String(cleanSummary.prefix(255)),
                            cleanNotes.isEmpty ? nil : cleanNotes,
                            sharedURL,
                            kind
                        )
                    }
                    .fontWeight(.semibold)
                }
            }
        }
    }
}
