import SwiftUI

struct RootView: View {
    let companion: Companion

    var body: some View {
        switch companion.phase {
        case .unreadable:
            ContentUnavailableView {
                Label("unreadable.title", systemImage: "key.slash")
            } description: {
                Text("unreadable.text")
            } actions: {
                Button("retry") { companion.load() }.buttonStyle(.borderedProminent)
            }
        case let .setup(step):
            SetupView(companion: companion, step: step)
        case .running:
            KioskView(companion: companion)
        }
    }
}
