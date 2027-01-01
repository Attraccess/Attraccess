import Foundation
import Observation

/// Keeps a connection to the server while the app is open: connects again when it breaks, and notices when it is dead.
@MainActor
@Observable
final class CompanionConnection {
    struct Timing {
        var firstRetry: Duration = .seconds(2)
        var longestRetry: Duration = .seconds(30)
        /// The server speaks first, as soon as the connection stands.
        var greeting: Duration = .seconds(10)
        var pingEvery: Duration = .seconds(15)
        var pong: Duration = .seconds(10)
    }

    /// The last try to connect failed, or the connection broke. False while the first try still runs.
    private(set) var hasFailed = false

    @ObservationIgnored var onEvent: (ServerEvent) -> Void = { _ in }
    @ObservationIgnored var onClosed: () -> Void = {}

    @ObservationIgnored private let makeSocket: @MainActor (URL) -> CompanionSocket
    @ObservationIgnored private let timing: Timing
    @ObservationIgnored private var socket: CompanionSocket?
    @ObservationIgnored private var loop: Task<Void, Never>?
    @ObservationIgnored private var retryDelay: Duration

    init(timing: Timing = Timing(), makeSocket: @escaping @MainActor (URL) -> CompanionSocket) {
        self.timing = timing
        self.makeSocket = makeSocket
        retryDelay = timing.firstRetry
    }

    /// Replaces a connection there may be.
    func start(_ url: URL) {
        stop()
        retryDelay = timing.firstRetry
        loop = Task { [weak self] in
            while !Task.isCancelled {
                guard let self else { return }
                await self.live(at: url)
                guard !Task.isCancelled else { return }
                self.hasFailed = true
                self.onClosed()
                let delay = self.retryDelay
                self.retryDelay = min(delay * 2, self.timing.longestRetry)
                try? await Task.sleep(for: delay)
            }
        }
    }

    func stop() {
        loop?.cancel()
        loop = nil
        socket?.close()
        socket = nil
        hasFailed = false
    }

    func send(_ event: ClientEvent) {
        socket?.send(event.frame)
    }

    private func live(at url: URL) async {
        let socket = makeSocket(url)
        self.socket = socket
        let watch = Task { [timing] in
            // Waits for the greeting, then asks again and again whether the server is still there.
            try await Task.sleep(for: timing.greeting)
            socket.close()
        }
        var pinging: Task<Void, any Error>?
        defer {
            watch.cancel()
            pinging?.cancel()
            socket.close()
        }
        while !Task.isCancelled, let data = try? await socket.receive(), !Task.isCancelled {
            watch.cancel()
            if pinging == nil { pinging = Task { try await self.keepAsking(socket) } }
            guard let event = ServerEvent(frame: data) else { continue }
            if case .authenticated = event {
                hasFailed = false
                retryDelay = timing.firstRetry
            }
            onEvent(event)
        }
    }

    private func keepAsking(_ socket: CompanionSocket) async throws {
        while true {
            try await Task.sleep(for: timing.pingEvery)
            let patience = Task { [timing] in
                try await Task.sleep(for: timing.pong)
                socket.close()
            }
            defer { patience.cancel() }
            do { try await socket.ping() } catch { return socket.close() }
        }
    }
}
