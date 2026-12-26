import SwiftUI

enum Notice {
    case connecting, offline, pageFailed, forgotten
}

/// Covers the page while it cannot be used.
struct NoticeView: View {
    let notice: Notice
    let retry: () -> Void

    var body: some View {
        Group {
            switch notice {
            case .connecting:
                ProgressView("notice.connecting").controlSize(.large)
            case .offline:
                problem("notice.offline.title", "wifi.slash", "notice.offline.text", canRetry: true)
            case .pageFailed:
                problem("notice.page.title", "exclamationmark.triangle", "notice.page.text", canRetry: true)
            case .forgotten:
                problem("notice.forgotten.title", "questionmark.circle", "notice.forgotten.text", canRetry: false)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemBackground))
    }

    private func problem(
        _ title: LocalizedStringKey, _ image: String, _ text: LocalizedStringKey, canRetry: Bool
    ) -> some View {
        ContentUnavailableView {
            Label(title, systemImage: image)
        } description: {
            Text(text)
        } actions: {
            if canRetry { Button("retry", action: retry).buttonStyle(.borderedProminent) }
        }
    }
}
