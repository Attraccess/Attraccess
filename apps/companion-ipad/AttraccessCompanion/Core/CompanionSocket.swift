import Foundation

/// One WebSocket. `receive` throws once it is closed, also by `close`.
@MainActor
protocol CompanionSocket: AnyObject {
    func receive() async throws -> Data
    func send(_ text: String)
    /// Returns when the server answered.
    func ping() async throws
    func close()
}

@MainActor
final class URLSessionCompanionSocket: CompanionSocket {
    private let task: URLSessionWebSocketTask

    init(url: URL) {
        var request = URLRequest(url: url)
        // The connection watches itself (CompanionConnection); a quiet one is not a broken one.
        request.timeoutInterval = 24 * 60 * 60
        task = URLSession.shared.webSocketTask(with: request)
        task.resume()
    }

    func receive() async throws -> Data {
        switch try await task.receive() {
        case let .data(data): data
        case let .string(text): Data(text.utf8)
        @unknown default: Data()
        }
    }

    func send(_ text: String) {
        // Whether it arrived shows in what the server does next, and `receive` notices a broken connection.
        task.send(.string(text)) { _ in }
    }

    func ping() async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
            let once = Once()
            task.sendPing { error in
                // URLSession may call this twice when the connection breaks meanwhile.
                guard once.claim() else { return }
                if let error { continuation.resume(throwing: error) } else { continuation.resume() }
            }
        }
    }

    func close() {
        task.cancel(with: .goingAway, reason: nil)
    }
}

private final class Once: @unchecked Sendable {
    private let lock = NSLock()
    private var isClaimed = false

    func claim() -> Bool {
        lock.withLock {
            defer { isClaimed = true }
            return !isClaimed
        }
    }
}
