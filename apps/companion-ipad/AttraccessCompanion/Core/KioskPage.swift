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

    @ObservationIgnored private let foreignPatience: Duration
    @ObservationIgnored private var foreignWatch: Task<Void, Never>?

    /// `foreignPatience`: how long the page of a sign-in provider may stay.
    init(foreignPatience: Duration = .seconds(300)) {
        self.foreignPatience = foreignPatience
    }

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

    /// The browser on the screen: turns the camera of the page off, or on again if it was on.
    @ObservationIgnored var switchCamera: (@MainActor (_ on: Bool) async -> Bool)?
    @ObservationIgnored private var lentIn: UUID?

    /// Only one can use the cameras. A page that uses one, for example to scan a code, waits meanwhile.
    func lendCamera() async {
        if await switchCamera?(false) == true { lentIn = visit }
    }

    func returnCamera() {
        guard lentIn == visit, let switchCamera else { return lentIn = nil }
        lentIn = nil
        Task { _ = await switchCamera(true) }
    }

    func startAnew() {
        foreignWatch?.cancel()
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

    /// The browser shows `shown`. The kiosk signs out by itself whoever leaves, a page of somebody else does not: without
    /// this, a locked iPad would stay there.
    func moved(to shown: URL?) {
        foreignWatch?.cancel()
        guard let shown, shown.host() != nil, shown.host() != url?.host() || shown.effectivePort != url?.effectivePort else { return }
        foreignWatch = Task { [foreignPatience] in
            try? await Task.sleep(for: foreignPatience)
            if !Task.isCancelled { startAnew() }
        }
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
    /// The browser leaves out a port that belongs to the scheme.
    var effectivePort: Int { port ?? (scheme?.lowercased() == "https" ? 443 : 80) }

    func withoutQueryItem(_ name: String) -> URL {
        guard var parts = URLComponents(url: self, resolvingAgainstBaseURL: false) else { return self }
        parts.queryItems = parts.queryItems?.filter { $0.name != name }
        return parts.url ?? self
    }
}
