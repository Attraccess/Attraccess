import SwiftUI

/// iPadOS does not let the app lock the iPad: what to check, with the ID the profile has to name.
struct LockProblemView: View {
    let retry: () -> Void
    let proceed: () -> Void

    var body: some View {
        Form {
            Section {
                Label("lockProblem.title", systemImage: "lock.trianglebadge.exclamationmark")
                    .font(.headline)
                    .foregroundStyle(.red)
                Text("lockProblem.text")
            }
            Section("lockProblem.causes") {
                Label("lockProblem.supervision", systemImage: "1.circle")
                Label("lockProblem.profile", systemImage: "2.circle")
                LabeledContent("lockProblem.bundleID") {
                    Text(verbatim: Bundle.main.bundleIdentifier ?? "–").monospaced().textSelection(.enabled)
                }
            }
            Section {
                Button("lockProblem.retry", action: retry)
                Button("lockProblem.proceed", action: proceed)
            } footer: {
                Text("lockProblem.proceedText")
            }
        }
    }
}
