import Foundation
import Observation

/// The web page the iPad shows. A new `visit` is a new browser: nobody is signed in there, and nothing is remembered.
@MainActor
@Observable
final class KioskPage {
    private(set) var visit = UUID()
    private(set) var url: URL?
    /// The page could not be loaded although the server may be there.
    private(set) var hasFailed = false
    /// Nothing to see yet: every visit loads everything anew.
    private(set) var isLoading = false
    /// Counts up when the page should be loaded again in the same browser.
    private(set) var attempt = 0

    /// Another page, or the first one. The same page again leaves alone whoever uses it.
    func show(_ url: URL?) {
        let isSamePage = url?.withoutQueryItem("autoLogoff") == self.url?.withoutQueryItem("autoLogoff")
        if isSamePage, self.url != nil {
            nextURL = url
            if hasFailed { retry() }
            return
        }
        self.url = url
        nextURL = url
        startAnew()
    }

    func startAnew() {
        url = nextURL
        hasFailed = false
        isLoading = url != nil
        visit = UUID()
    }

    func retry() {
        hasFailed = false
        isLoading = true
        attempt += 1
    }

    func loaded() {
        isLoading = false
    }

    func failed() {
        hasFailed = true
        isLoading = false
    }

    /// The same page with a changed time for the sign-out: from the next visit on.
    @ObservationIgnored private var nextURL: URL?
}

private extension URL {
    func withoutQueryItem(_ name: String) -> URL {
        guard var parts = URLComponents(url: self, resolvingAgainstBaseURL: false) else { return self }
        parts.queryItems = parts.queryItems?.filter { $0.name != name }
        return parts.url ?? self
    }
}
