import SwiftUI

/// What went wrong. VoiceOver reads it at once: the focus stays where the person was.
struct ProblemText: View {
    /// A key of `Localizable.strings`.
    let key: String

    var body: some View {
        Text(LocalizedStringKey(key))
            .onChange(of: key, initial: true) {
                AccessibilityNotification.Announcement(String(localized: String.LocalizationValue(key))).post()
            }
    }
}

struct ProblemLabel: View {
    let key: String

    var body: some View {
        Label { ProblemText(key: key) } icon: { Image(systemName: "exclamationmark.triangle") }.foregroundStyle(.red)
    }
}
