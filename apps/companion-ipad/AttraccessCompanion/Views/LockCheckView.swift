import SwiftUI

/// From the settings: checks again whether the app can lock the iPad, and says what came out.
struct LockCheckView: View {
    let companion: Companion
    @State private var hasChecked = false

    var body: some View {
        Group {
            if companion.isCheckingLock {
                ProgressView("setup.checkingLock").controlSize(.large)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if companion.canLock == false {
                LockProblemView(problem: hasChecked ? "lockProblem.still" : "lockProblem.text", retry: check)
            } else {
                Form {
                    if companion.canLock == true {
                        Label("lockProblem.works", systemImage: "checkmark.circle").foregroundStyle(.green)
                    }
                    Button("lockProblem.retry", action: check)
                }
            }
        }
        .navigationTitle("admin.checkLock")
    }

    private func check() {
        hasChecked = true
        companion.checkLock()
    }
}
