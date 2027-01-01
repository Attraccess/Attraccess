import SwiftUI

/// Asks during the setup whether this iPad takes photos after a wrong PIN. Neither answer is suggested.
struct PhotoQuestionView: View {
    let answer: (Bool) async -> Void
    @State private var isAnswered = false

    var body: some View {
        Form {
            Section {
                Text("setup.photos.title").font(.headline)
                Text("setup.photos.text")
            }
            Section {
                Button("setup.photos.yes") { give(true) }.accessibilityIdentifier("photos-yes")
                Button("setup.photos.no") { give(false) }.accessibilityIdentifier("photos-no")
            } footer: {
                Text("setup.photos.later")
            }
            .disabled(isAnswered)
        }
    }

    private func give(_ photos: Bool) {
        isAnswered = true
        Task { await answer(photos) }
    }
}

/// The person said yes, but the app cannot use a camera.
struct NoPhotosView: View {
    let problem: String
    var advice: LocalizedStringKey?
    let proceed: () -> Void

    var body: some View {
        Form {
            Section { ProblemLabel(key: problem) }
            if let advice { Section { Text(advice) } }
            Button("setup.continue", action: proceed).accessibilityIdentifier("camera-continue")
        }
    }
}
