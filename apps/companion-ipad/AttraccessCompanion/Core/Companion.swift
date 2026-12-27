import Foundation
import Observation

/// The app as a whole: the setup, the connection to the server and the lock.
@MainActor
@Observable
final class Companion {
    enum Setup: Equatable {
        case pin
        case server(ServerProblem?)
        case registering
        case checkingLock
        case lockRefused
    }

    enum Phase: Equatable {
        /// The Keychain could not be read. What it holds is not known, so there is no setup either.
        case unreadable
        case setup(Setup)
        case running
    }

    private(set) var phase: Phase = .running
    private(set) var registration: Registration?
    /// What the server said about this iPad since the app was opened; nil until it answered.
    private(set) var welcome: ServerEvent.Welcome?
    /// The server answered on the connection there is now.
    private(set) var isSignedIn = false
    /// The server does not know this iPad any more, for example because it was deleted there.
    private(set) var isForgotten = false
    /// iPadOS confirmed the lock.
    private(set) var isLocked = false
    private(set) var canLock: Bool?
    /// The iPad is being locked and unlocked once, only to see whether that works.
    private(set) var isCheckingLock = false
    private(set) var isOverridden: Bool

    let page = KioskPage()
    let connection: CompanionConnection
    let pinGate: PinGate

    @ObservationIgnored private let secrets: SecretStore
    @ObservationIgnored private let preferences: Preferences
    @ObservationIgnored private let lock: IpadLock
    @ObservationIgnored private let checkServer: ServerCheck
    @ObservationIgnored private let appVersion: String
    @ObservationIgnored private let registrationTimeout: Duration
    @ObservationIgnored private let pageGrace: Duration
    @ObservationIgnored private let now: () -> ContinuousClock.Instant

    @ObservationIgnored private var pin: PinHash?
    @ObservationIgnored private var candidate: URL?
    @ObservationIgnored private var registrationWatch: Task<Void, Never>?
    /// Counts up with every try to register, and with its end.
    @ObservationIgnored private var registrationAttempt = 0
    @ObservationIgnored private var isOpen = false
    @ObservationIgnored private var closedAt: ContinuousClock.Instant?
    @ObservationIgnored private var turn: Task<Void, Never>?
    /// The last lock command: the server hears under its ID when the lock is lost later on.
    @ObservationIgnored private var lockCommandID: String?
    /// How long the page stays when the iPad gets locked, and the task that then replaces it.
    @ObservationIgnored private var grace: Duration = .zero
    @ObservationIgnored private(set) var newPage: Task<Void, Never>?
    @ObservationIgnored private var isNewPageDue = false

    init(
        secrets: SecretStore,
        preferences: Preferences,
        mode: SingleAppMode,
        connection: CompanionConnection,
        checkServer: ServerCheck = ServerCheck(),
        appVersion: String,
        lockPatience: Duration = IpadLock.patience,
        registrationTimeout: Duration = .seconds(20),
        pageGrace: Duration = .seconds(12),
        now: @escaping () -> ContinuousClock.Instant = { .now }
    ) {
        self.secrets = secrets
        self.preferences = preferences
        self.connection = connection
        self.checkServer = checkServer
        self.appVersion = appVersion
        self.registrationTimeout = registrationTimeout
        self.pageGrace = pageGrace
        self.now = now
        pinGate = PinGate(preferences: preferences)
        lock = IpadLock(mode: mode, preferences: preferences, patience: lockPatience)
        isOverridden = preferences.isOverridden
        canLock = preferences.canLock
        connection.onEvent = { [weak self] in self?.handle($0) }
        connection.onClosed = { [weak self] in self?.isSignedIn = false }
        lock.onLost = { [weak self] in self?.lockWasLost() }
        lock.onLocked = { [weak self] in self?.noteLock() }
        load()
    }

    /// Reads what is stored; also to try again after it could not be read.
    func load() {
        isOverridden = preferences.isOverridden
        canLock = preferences.canLock
        do {
            // Reading comes first: it fails before the first unlock after a restart, when nothing may be removed.
            do {
                pin = try secrets.read(PinHash.self, for: .pin)
                registration = try secrets.read(Registration.self, for: .registration)
            } catch is DecodingError where !preferences.hasBeenOpened {
                // Left over from another version of the app, and removed below.
            }
            if !preferences.hasBeenOpened {
                // Left over from an app that was deleted: whoever installs it again starts anew, also without the old PIN.
                for key in SecretKey.allCases { try secrets.remove(key) }
                pin = nil
                registration = nil
                try preferences.markOpened()
            }
        } catch {
            phase = .unreadable
            return
        }
        phase = pin == nil ? .setup(.pin) : registration == nil ? .setup(.server(nil)) : .running
        guard phase == .running else { return }
        // What the server last said applies before there is a connection.
        if isOpen { applyLastKnownState() }
        if isOpen { connect() }
    }

    // MARK: Opening and closing the app

    func opened() {
        guard !isOpen else { return }
        isOpen = true
        if let closedAt, let welcome, now() - closedAt >= .seconds(autoLogoffSeconds(welcome)) { page.startAnew() }
        closedAt = nil
        // iPadOS may have started the app before the iPad was unlocked for the first time.
        if phase == .unreadable { return load() }
        guard registration != nil else { return }
        applyLastKnownState()
        connect()
    }

    /// iPadOS stops a closed app soon, so it says goodbye itself.
    func closed() {
        guard isOpen else { return }
        isOpen = false
        closedAt = now()
        isSignedIn = false
        connection.stop()
        if case .setup(.registering) = phase { registrationFailed(.noAnswer) }
    }

    func retryConnection() {
        connect()
    }

    private func applyLastKnownState() {
        guard case .running = phase, !isOverridden else { return }
        let locked = preferences.serverLocked
        inTurn { _ = await self.apply(locked: locked) }
    }

    private func connect() {
        guard let registration, let url = ServerAddress.webSocket(of: registration.server) else { return }
        isSignedIn = false
        isForgotten = false
        connection.start(url)
    }

    // MARK: Setup

    /// Only during the setup, or from the settings after the PIN was entered.
    func choosePin(_ text: String) throws {
        guard text.count >= PinHash.minimumLength else { throw PinTooShort() }
        let hash = PinHash(text)
        try secrets.write(hash, for: .pin)
        pin = hash
        if phase == .setup(.pin) { load() }
    }

    func accepts(pin text: String) -> Bool {
        pinGate.accepts(text, for: pin)
    }

    func register(at address: String) async {
        guard let typed = ServerAddress.normalize(address) else { return phase = .setup(.server(.invalidAddress)) }
        endRegistration()
        let attempt = registrationAttempt
        phase = .setup(.registering)
        let server: URL
        do {
            server = try await checkServer(typed)
        } catch {
            // The app was closed meanwhile, and maybe somebody tries again already.
            if attempt == registrationAttempt { phase = .setup(.server(error)) }
            return
        }
        guard attempt == registrationAttempt, let url = ServerAddress.webSocket(of: server) else { return }
        candidate = server
        connection.start(url)
        registrationWatch = Task { [registrationTimeout] in
            try? await Task.sleep(for: registrationTimeout)
            if !Task.isCancelled { self.registrationFailed(.noAnswer) }
        }
    }

    private func registrationFailed(_ problem: ServerProblem) {
        endRegistration()
        connection.stop()
        phase = .setup(.server(problem))
    }

    private func endRegistration() {
        registrationAttempt += 1
        registrationWatch?.cancel()
        registrationWatch = nil
        candidate = nil
    }

    private func registered(id: Int, token: String) {
        guard let candidate else { return }
        let registration = Registration(server: candidate, deviceID: id, token: token)
        do {
            try secrets.write(registration, for: .registration)
        } catch {
            return registrationFailed(.notSaved)
        }
        endRegistration()
        self.registration = registration
        checkLock()
    }

    /// Locks and unlocks the iPad once, to see whether iPadOS allows it, and tells the server.
    func checkLock() {
        let isSetup = phase != .running
        if isSetup { phase = .setup(.checkingLock) }
        isCheckingLock = true
        inTurn {
            let works = await self.tryLock()
            self.isCheckingLock = false
            self.note(canLock: works)
            if isSetup { self.phase = works ? .running : .setup(.lockRefused) }
            // The server asks for the state again with the next sign-in, and hears then what was found out.
            if self.isOpen { self.connect() }
        }
    }

    private func tryLock() async -> Bool {
        if lock.isLocked { return true }
        let works = await lock.set(true)
        guard works else { return false }
        for _ in 0 ..< 3 where await !lock.set(false) { try? await Task.sleep(for: .seconds(1)) }
        return true
    }

    /// The person wants to go on although the iPad cannot be locked; the page then says so.
    func continueWithoutLock() {
        if phase == .setup(.lockRefused) { phase = .running }
    }

    // MARK: PIN exit

    /// Opens the iPad whatever the server says, until `endOverride`. Needs no connection.
    func override() {
        preferences.isOverridden = true
        isOverridden = true
        inTurn {
            let wasLocked = self.lock.isLocked
            _ = await self.lock.set(false)
            // The server believes that the iPad is locked until it hears this.
            guard wasLocked, !self.lock.isLocked, let id = self.lockCommandID else { return }
            self.connection.send(.commandResult(commandID: id, .overridden))
        }
    }

    func endOverride() {
        preferences.isOverridden = false
        isOverridden = false
        let locked = preferences.serverLocked
        inTurn {
            _ = await self.apply(locked: locked)
            // The server was told that the iPad is open.
            if self.isOpen { self.connect() }
        }
    }

    /// Back to the setup. The device stays on the server until somebody deletes it there.
    func forgetRegistration() throws {
        try secrets.remove(.registration)
        connection.stop()
        preferences.forgetRegistration()
        lockCommandID = nil
        registration = nil
        welcome = nil
        isSignedIn = false
        isForgotten = false
        isOverridden = false
        canLock = nil
        page.show(nil)
        phase = .setup(.server(nil))
        inTurn { _ = await self.lock.set(false) }
    }

    // MARK: Server

    private func handle(_ event: ServerEvent) {
        switch event {
        case .requestAuthentication:
            guard let registration else {
                if candidate != nil { connection.send(.register) }
                return
            }
            connection.send(.authenticate(
                id: registration.deviceID, token: registration.token, appVersion: appVersion, canLock: canLock
            ))
        case let .registered(id, token):
            registered(id: id, token: token)
        case let .authenticated(welcome):
            self.welcome = welcome
            isSignedIn = true
            showPage()
            obey(locked: welcome.locked, commandID: welcome.commandId, isSignIn: true)
        case let .lock(commandID):
            obey(locked: true, commandID: commandID, isSignIn: false)
        case let .unlock(commandID):
            obey(locked: false, commandID: commandID, isSignIn: false)
        case let .renamed(name):
            welcome?.name = name
        case let .autoLogoffChanged(seconds):
            // For the next page: nobody who is signed in right now is thrown out.
            welcome?.autoLogoffSeconds = seconds
            showPage()
        case .unauthorized:
            isForgotten = true
            connection.stop()
        }
    }

    private func obey(locked: Bool, commandID: String?, isSignIn: Bool) {
        inTurn {
            let before = self.preferences.serverLocked
            self.preferences.serverLocked = locked
            let result: CommandResult
            if self.isOverridden {
                result = locked ? .overridden : .unlocked
            } else if await self.apply(locked: locked, pageStaysFor: isSignIn ? .zero : self.pageGrace) {
                result = locked ? .locked : .unlocked
            } else {
                result = .notPermitted
            }
            // The server takes back a command that was refused; what it says when the app signs in is what it keeps.
            if !isSignIn, result == .notPermitted || result == .overridden { self.preferences.serverLocked = before }
            guard let commandID else { return }
            if locked { self.lockCommandID = commandID }
            self.connection.send(.commandResult(commandID: commandID, result))
        }
    }

    /// `pageStaysFor`: the page still waits for the answer to the stop that locks the iPad, and then shows it.
    private func apply(locked: Bool, pageStaysFor grace: Duration = .zero) async -> Bool {
        self.grace = grace
        let isDone = await lock.set(locked)
        noteLock()
        if locked { note(canLock: isDone) }
        return isDone
    }

    /// The only place that sets `isLocked`, with all that belongs to it. iPadOS may lock the iPad after it confirmed that.
    private func noteLock() {
        guard !isCheckingLock, isLocked != lock.isLocked else { return }
        isLocked = lock.isLocked
        // Unlocked again before the page was replaced: the stop was taken back, and the page now says why, or somebody
        // else started. Either way whoever stopped is signed out, only later.
        guard isLocked else { return isNewPageDue ? replacePage(after: pageGrace) : () }
        // Set up meanwhile, and locked by the server: the page is what people need now.
        if phase == .setup(.lockRefused) { phase = .running }
        // Whoever used the page before is signed out. Not when the lock failed: the page says why the stop did.
        replacePage(after: grace)
    }

    private func replacePage(after pause: Duration) {
        newPage?.cancel()
        isNewPageDue = pause > .zero
        if !isNewPageDue { return page.startAnew() }
        newPage = Task {
            try? await Task.sleep(for: pause)
            guard !Task.isCancelled else { return }
            isNewPageDue = false
            page.startAnew()
        }
    }

    private func lockWasLost() {
        noteLock()
        inTurn {
            guard !self.isOverridden, self.preferences.serverLocked, !(await self.apply(locked: true)),
                  let id = self.lockCommandID
            else { return }
            self.connection.send(.commandResult(commandID: id, .notPermitted))
        }
    }

    private func note(canLock works: Bool) {
        canLock = works
        preferences.canLock = works
    }

    private func showPage() {
        guard let registration, let welcome else { return }
        page.show(ServerAddress.kiosk(
            of: registration.server, deviceID: welcome.deviceId, resourceIDs: welcome.resources.map(\.id),
            autoLogoffSeconds: autoLogoffSeconds(welcome)
        ))
    }

    /// A server that does not send a usable time gets the one the Companion for PCs uses.
    private func autoLogoffSeconds(_ welcome: ServerEvent.Welcome) -> Int {
        guard let seconds = welcome.autoLogoffSeconds, seconds > 0 else { return 30 }
        return seconds
    }

    /// One thing after the other, so that the last command decides and every answer says what was true.
    private func inTurn(_ work: @escaping @MainActor () async -> Void) {
        turn = Task { [turn] in
            await turn?.value
            await work()
            self.noteLock()
        }
    }

    /// For tests: everything that was asked for so far is done.
    func settled() async {
        while let current = turn {
            await current.value
            if turn == current { return }
        }
    }
}
