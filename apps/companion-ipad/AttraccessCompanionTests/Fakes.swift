@testable import AttraccessCompanion
import Foundation

/// A server connection that the test plays.
@MainActor
final class FakeSocket: CompanionSocket {
    let url: URL
    private(set) var sent: [[String: Any]] = []
    private(set) var isClosed = false
    var answersPings = true
    private var incoming: [Data] = []
    private var waiting: CheckedContinuation<Data, any Error>?

    init(url: URL) { self.url = url }

    func receive() async throws -> Data {
        if isClosed { throw URLError(.networkConnectionLost) }
        if !incoming.isEmpty { return incoming.removeFirst() }
        return try await withCheckedThrowingContinuation { waiting = $0 }
    }

    func send(_ text: String) {
        guard !isClosed, let frame = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any] else { return }
        sent.append(frame)
    }

    func ping() async throws {
        if !answersPings { try await Task.sleep(for: .seconds(60)) }
    }

    func close() {
        isClosed = true
        waiting?.resume(throwing: URLError(.networkConnectionLost))
        waiting = nil
    }

    func serverSends(_ event: String, _ data: [String: Any] = [:]) {
        let frame = try! JSONSerialization.data(withJSONObject: ["event": event, "data": data])
        if let waiting {
            self.waiting = nil
            waiting.resume(returning: frame)
        } else {
            incoming.append(frame)
        }
    }

    func data(of event: String) -> [[String: Any]] {
        sent.filter { $0["event"] as? String == event }.compactMap { $0["data"] as? [String: Any] }
    }

    /// The answers to commands, as "ID result reason".
    var results: [String] {
        data(of: "COMPANION_COMMAND_RESULT").map { data in
            ["commandId", "result", "reason"].compactMap { data[$0] as? String }.joined(separator: " ")
        }
    }
}

@MainActor
final class FakeSingleAppMode: SingleAppMode {
    /// `early`: iPadOS confirms before the lock itself changes.
    enum Answer { case allow, refuse, silent, early }

    var onChange: () -> Void = {}
    var isActive = false
    var answer = Answer.allow
    private(set) var requests: [Bool] = []
    /// What a silent iPad has not answered yet.
    private var open: [(Bool, @MainActor (Bool) -> Void)] = []

    func request(_ enabled: Bool, done: @escaping @MainActor (Bool) -> Void) {
        requests.append(enabled)
        switch answer {
        case .allow: finish(enabled, done)
        case .refuse: done(false)
        case .silent: open.append((enabled, done))
        case .early:
            done(true)
            Task { change(to: enabled) }
        }
    }

    func answerLate() {
        let late = open
        open = []
        for (enabled, done) in late { finish(enabled, done) }
    }

    /// The lock ends, or somebody starts Guided Access.
    func change(to active: Bool) {
        isActive = active
        onChange()
    }

    private func finish(_ enabled: Bool, _ done: @MainActor (Bool) -> Void) {
        change(to: enabled)
        done(true)
    }
}

@MainActor
final class MemorySecrets: SecretStore {
    var stored: [SecretKey: Data] = [:]
    var isBroken = false
    /// Before the first unlock, what is stored can be removed but not read.
    var isUnreadable = false

    func read<T: Decodable>(_ type: T.Type, for key: SecretKey) throws -> T? {
        if isBroken || isUnreadable { throw KeychainError(status: errSecInteractionNotAllowed) }
        return try stored[key].map { try JSONDecoder().decode(type, from: $0) }
    }

    func write(_ value: some Encodable, for key: SecretKey) throws {
        if isBroken { throw KeychainError(status: errSecInteractionNotAllowed) }
        stored[key] = try JSONEncoder().encode(value)
    }

    func remove(_ key: SecretKey) throws {
        if isBroken { throw KeychainError(status: errSecInteractionNotAllowed) }
        stored[key] = nil
    }
}

/// An iPad with this app, whose server, iPadOS and Keychain the test plays.
@MainActor
final class Rig {
    let secrets = MemorySecrets()
    let defaults: UserDefaults
    let openedMark = URL.temporaryDirectory.appending(path: "opened-\(UUID())/mark")
    let preferences: Preferences
    let mode = FakeSingleAppMode()
    private let lockPatience: Duration
    private let registrationTimeout: Duration
    private let pageGrace: Duration
    private(set) var sockets: [FakeSocket] = []
    private(set) var companion: Companion!
    var now = ContinuousClock.now
    var beforeInfo: @MainActor () async -> Void = {}
    var info: Result<ServerCheck.Answer, any Error> = .success(Rig.info(platforms: ["linux", "ipados"]))

    var socket: FakeSocket { sockets.last! }

    static let server = URL(string: "http://attraccess.test:3000")!

    static func info(platforms: [String]?, status: Int = 200, url: String = "http://attraccess.test:3000/api/info")
        -> ServerCheck.Answer
    {
        var body: [String: Any] = ["name": "Attraccess API"]
        body["companionPlatforms"] = platforms
        return .init(status: status, body: try! JSONSerialization.data(withJSONObject: body), url: URL(string: url)!)
    }

    /// `registered` is an iPad after its setup, with the PIN 1234. A busy computer can stop a test for many seconds, so
    /// time runs out only in the tests that ask for it.
    init(
        registered: Bool = true, lockPatience: Duration = .seconds(3600), registrationTimeout: Duration = .seconds(3600),
        pageGrace: Duration = .zero
    ) {
        self.lockPatience = lockPatience
        self.registrationTimeout = registrationTimeout
        self.pageGrace = pageGrace
        defaults = UserDefaults(suiteName: "test-\(UUID())")!
        preferences = Preferences(defaults, openedMark: openedMark)
        if registered {
            try! preferences.markOpened()
            try! secrets.write(PinHash("1234"), for: .pin)
            try! secrets.write(Registration(server: Rig.server, deviceID: 7, token: "secret"), for: .registration)
        }
        restart()
    }

    /// The app is started again: everything that was only in memory is gone.
    func restart() {
        let info = { @MainActor in try self.info.get() }
        companion = Companion(
            secrets: secrets, preferences: preferences, mode: mode,
            connection: CompanionConnection(timing: .init(
                firstRetry: .milliseconds(10), longestRetry: .milliseconds(20),
                greeting: .seconds(3600), pingEvery: .seconds(3600)
            )) {
                let socket = FakeSocket(url: $0)
                self.sockets.append(socket)
                return socket
            },
            checkServer: ServerCheck { _ in
                await self.beforeInfo()
                return try await info()
            },
            appVersion: "1.2.3", lockPatience: lockPatience, registrationTimeout: registrationTimeout,
            pageGrace: pageGrace, now: { self.now }
        )
    }

    /// Lets everything run that does not wait for the test.
    func settle() async {
        for _ in 0 ..< 20 { await Task.yield() }
        await companion.settled()
        for _ in 0 ..< 20 { await Task.yield() }
    }

    func eventually(_ condition: () -> Bool) async -> Bool {
        for _ in 0 ..< 3000 {
            if condition() { return true }
            try? await Task.sleep(for: .milliseconds(10))
        }
        return false
    }

    /// Opens the app; the server answers the sign-in with this state.
    func signIn(locked: Bool, resources: [Int] = [5], autoLogoff: Int = 60, command: String = "sign-in") async {
        companion.opened()
        await answerSignIn(locked: locked, resources: resources, autoLogoff: autoLogoff, command: command)
    }

    func answerSignIn(locked: Bool, resources: [Int] = [5], autoLogoff: Int = 60, command: String = "sign-in") async {
        await settle()
        socket.serverSends("COMPANION_REQUEST_AUTHENTICATION")
        await settle()
        socket.serverSends("COMPANION_AUTHENTICATED", [
            "deviceId": 7, "name": "Laser iPad", "resources": resources.map { ["id": $0, "name": "Laser"] },
            "locked": locked, "commandId": command, "autoLogoffSeconds": autoLogoff,
        ])
        await settle()
    }

    func command(_ locked: Bool, _ id: String) async {
        socket.serverSends(locked ? "COMPANION_LOCK_PC" : "COMPANION_UNLOCK_PC", ["commandId": id])
        await settle()
    }
}
