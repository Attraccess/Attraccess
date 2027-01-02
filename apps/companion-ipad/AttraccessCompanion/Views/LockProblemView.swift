import SwiftUI

/// iPadOS does not let the app lock the iPad: what to check, with the ID the profile has to name.
struct LockProblemView: View {
    var problem = "lockProblem.text"
    let retry: () -> Void
    /// Only in the setup: going on without the lock.
    var proceed: (() -> Void)?

    var body: some View {
        Form {
            Section {
                Label("lockProblem.title", systemImage: "lock.trianglebadge.exclamationmark")
                    .font(.headline)
                    .foregroundStyle(.red)
                ProblemText(key: problem)
            }
            Section("lockProblem.causes") {
                Label("lockProblem.supervision", systemImage: "1.circle")
                Label("lockProblem.profile", systemImage: "2.circle")
                LabeledContent("lockProblem.bundleID") {
                    // On one line: a hyphen from a line break would look like a part of the ID.
                    Text(verbatim: Bundle.main.bundleIdentifier ?? "–").monospaced().textSelection(.enabled)
                        .lineLimit(1).minimumScaleFactor(0.4)
                }
            }
            Section {
                Button("lockProblem.retry", action: retry)
                if let proceed { Button("lockProblem.proceed", action: proceed) }
            } footer: {
                if proceed != nil { Text("lockProblem.proceedText") }
            }
        }
    }
}
