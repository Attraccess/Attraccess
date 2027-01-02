import Foundation
import Observation

/// What decides about photos after a wrong PIN, as the server said it.
struct PinPhotoSettings: Codable, Equatable {
    /// The server allows them on any iPad.
    var allowed: Bool
    /// The server records the wrong PIN they would belong to.
    var recorded: Bool
    /// The choice for this iPad; nil until somebody chose.
    var chosen: Bool?
    /// The PIN screen says that photos are taken.
    var notice: Bool

    var takesPhotos: Bool { allowed && recorded && chosen == true }
}

/// Records what people do with the PIN, takes photos after a wrong one, and brings both to the server. Nobody at the
/// iPad ever waits for any of it.
@MainActor
@Observable
final class PinAudit {
    struct Timing {
        /// The server closes a connection that sends too much; this leaves room for everything else.
        var pause: Duration = .milliseconds(250)
        var answer: Duration = .seconds(10)
        var later: Duration = .seconds(60)
        /// The two photos together.
        var capture: Duration = .seconds(5)
        var tidyEvery: Duration = .seconds(3600)
    }

    typealias Upload = @MainActor (URLRequest, Data) async throws -> Int

    /// What the server said last; also applies without a connection.
    private(set) var settings: PinPhotoSettings?
    private(set) var access: CameraAccess

    @ObservationIgnored private let journal: PinJournal
    @ObservationIgnored private let camera: PinCamera
    @ObservationIgnored private let preferences: Preferences
    @ObservationIgnored private let connection: CompanionConnection
    @ObservationIgnored private let upload: Upload
    @ObservationIgnored private let timing: Timing
    @ObservationIgnored private let wallClock: () -> Date
    /// The page may be using a camera: it lets go of it and gets it back.
    @ObservationIgnored private let page: KioskPage

    @ObservationIgnored private var server: URL?
    @ObservationIgnored private var isOnline = false
    @ObservationIgnored private var delivery: Task<Void, Never>?
    /// The delivery waits because the server had no time.
    @ObservationIgnored private var isPutOff = false
    @ObservationIgnored private var question: (matches: (ServerEvent) -> Bool, answer: CheckedContinuation<ServerEvent?, Never>)?
    @ObservationIgnored private var patience: Task<Void, Never>?
    /// The question of iPadOS is on the screen.
    @ObservationIgnored private var isAsking = false
    /// The wrong PIN whose photos are being taken, and the cameras that are still to answer.
    @ObservationIgnored private var capture: (event: UUID, missing: Set<CameraPosition>)?
    @ObservationIgnored private var captureEnd: Task<Void, Never>?
    /// Also without a connection, photos do not stay longer than they may.
    @ObservationIgnored private var tidying: Task<Void, Never>?

    init(
        journal: PinJournal, camera: PinCamera, preferences: Preferences, connection: CompanionConnection,
        page: KioskPage, timing: Timing = Timing(), wallClock: @escaping () -> Date = { .now },
        upload: @escaping Upload = PinAudit.post
    ) {
        self.journal = journal
        self.camera = camera
        self.preferences = preferences
        self.connection = connection
        self.page = page
        self.timing = timing
        self.wallClock = wallClock
        self.upload = upload
        settings = preferences.photoSettings
        access = camera.access
    }

    private var now: Int { Int(wallClock().timeIntervalSince1970 * 1000) }

    // MARK: Settings

    var takesPhotos: Bool { settings?.takesPhotos == true }
    var showsNotice: Bool { takesPhotos && settings?.notice == true }

    func learn(_ news: PinPhotoSettings?) {
        guard let news else { return }
        settings = news
        preferences.photoSettings = news
        // Whichever choice counts, the server has one now.
        if news.chosen != nil { preferences.photoChoice = nil }
    }

    /// The answer given in the setup. It is sent until the server has one.
    func choose(photos: Bool) {
        preferences.photoChoice = photos
        sendChoice()
    }

    private func sendChoice() {
        guard isOnline, let photos = preferences.photoChoice else { return }
        connection.send(.photosChoice(photos))
    }

    /// Only while the iPad is not locked.
    func askForCamera() async {
        guard camera.access == .undecided, !isAsking else { return }
        isAsking = true
        await camera.requestAccess()
        isAsking = false
        noteAccess()
    }

    func noteAccess() {
        let before = access
        access = camera.access
        if access != before, isOnline { connection.send(.cameraAccess(access)) }
    }

    // MARK: Recording

    func open(for registration: Registration) {
        server = registration.server
        access = camera.access
        // The app may have been started before anybody could read them.
        settings = preferences.photoSettings
        journal.open(for: registration, now: now)
        tidying?.cancel()
        tidying = Task { [weak self, timing] in
            while !Task.isCancelled {
                try? await Task.sleep(for: timing.tidyEvery)
                guard let self else { return }
                journal.dropOldPhotos(now: now)
            }
        }
    }

    func forget() {
        disconnected()
        endCapture(.appClosed)
        tidying?.cancel()
        journal.forget()
        server = nil
        settings = nil
    }

    /// The server does not know this iPad: no photo could ever be sent.
    func unknownToServer() {
        settings = nil
        preferences.photoSettings = nil
        endCapture(.failed)
        journal.removeAllPhotos()
    }

    func record(_ kind: PinEvent.Kind, succeeded: Bool = true) {
        store(PinEvent(kind: kind, succeeded: succeeded, happenedAt: now))
    }

    func recordWrongPin(tries: Int) {
        guard server != nil else { return }
        journal.dropOldPhotos(now: now)
        var event = PinEvent(kind: .entered, succeeded: false, happenedAt: now, wrongTries: tries)
        let problem = takesPhotos ? photoProblem : nil
        if takesPhotos { event.cameras = CameraPosition.allCases.map { .init(camera: $0, problem: problem) } }
        store(event)
        if takesPhotos, problem == nil { takePhotos(of: event.id) }
    }

    private func store(_ event: PinEvent) {
        journal.record(event)
        if isPutOff { endDelivery() }
        deliver()
    }

    // MARK: Photos

    /// What is known before the cameras are even started.
    private var photoProblem: PhotoProblem? {
        noteAccess()
        return switch access {
        case .none: .noCamera
        case .denied, .undecided: .noPermission
        case .allowed: capture != nil ? .stillCapturing : journal.hasRoomForPhotos(now: now) ? nil : .limitReached
        }
    }

    private func takePhotos(of event: UUID) {
        capture = (event, Set(CameraPosition.allCases))
        captureEnd = Task {
            try? await Task.sleep(for: timing.capture)
            if !Task.isCancelled { endCapture(.tooSlow) }
        }
        Task {
            await page.lendCamera()
            guard capture?.event == event else {
                // Given up before the page let go of the camera. The next one, if there is one, gives it back.
                return capture == nil ? page.returnCamera() : ()
            }
            camera.start { self.photoArrived(of: event, $0, $1) }
        }
    }

    private func photoArrived(of event: UUID, _ position: CameraPosition, _ result: Result<Data, PhotoProblem>) {
        guard capture?.event == event, capture?.missing.remove(position) != nil else { return }
        journal.finish(event, position, with: result)
        if capture?.missing.isEmpty == true { endCapture(.failed) }
    }

    /// Turns the cameras off; `problem` is what the ones say that did not answer.
    private func endCapture(_ problem: PhotoProblem) {
        guard let capture else { return }
        self.capture = nil
        captureEnd?.cancel()
        camera.stop { [self] in
            // Otherwise the next photos are being taken, and the page gets it back after those.
            if self.capture == nil { page.returnCamera() }
        }
        for position in capture.missing { journal.finish(capture.event, position, with: .failure(problem)) }
        deliver()
    }

    // MARK: Sending

    /// `understands`: an older server would not know what to do with the events.
    func signedIn(understands: Bool) {
        guard understands else { return }
        isOnline = true
        journal.reopen(now: now)
        journal.dropOldPhotos(now: now)
        sendChoice()
        deliver()
    }

    func disconnected() {
        isOnline = false
        endDelivery()
    }

    /// iPadOS turns the cameras off when the app is closed.
    func closed() {
        disconnected()
        endCapture(.appClosed)
    }

    var unsentEvents: Int { journal.events.count }
    /// What setting this iPad up again would lose: without a connection also the entry about that.
    var eventsToLose: Int { unsentEvents + (isOnline ? 0 : 1) }
    var unsentPhotos: Int { journal.photos.count { $0.state == .taken } }

    /// Waits until everything is sent, at most this long, and not at all without a connection.
    func flush(for time: Duration) async {
        let deadline = ContinuousClock.now + time
        while isOnline, unsentEvents + unsentPhotos > 0, .now < deadline { try? await Task.sleep(for: .milliseconds(20)) }
    }

    func handle(_ event: ServerEvent) {
        guard let question, question.matches(event) else { return }
        resolve(event)
    }

    private func deliver() {
        guard isOnline, delivery == nil else { return }
        delivery = Task {
            while !Task.isCancelled, let isDone = await sendNext() {
                guard !Task.isCancelled else { return }
                isPutOff = !isDone
                try? await Task.sleep(for: isDone ? timing.pause : timing.later)
                if !Task.isCancelled { isPutOff = false }
            }
            if !Task.isCancelled { delivery = nil }
        }
    }

    private func endDelivery() {
        delivery?.cancel()
        delivery = nil
        isPutOff = false
        journal.sending = nil
        resolve(nil)
    }

    /// One event, or one photo when all events have arrived. False when it has to wait; nil when nothing is left.
    private func sendNext() async -> Bool? {
        if let event = journal.events.first { return await send(event) }
        if let photo = journal.nextPhoto { return await send(photo) }
        return nil
    }

    private func send(_ event: PinEvent) async -> Bool {
        journal.sending = event.id
        let answer = await ask(.pinEvent(event, sentAt: now)) {
            if case let .pinEventAnswer(answer) = $0 { answer.id == event.id } else { false }
        }
        guard !Task.isCancelled else { return false }
        journal.sending = nil
        // Without an answer it is sent again at once: that took long enough.
        guard case let .pinEventAnswer(answer) = answer else { return true }
        guard answer.status == "recorded" || answer.status == "ignored" else { return false }
        journal.remove(event: event.id, keepsPhotos: answer.status == "recorded" && answer.photos)
        return true
    }

    private func send(_ photo: PinPhoto) async -> Bool {
        let problem: PhotoProblem? = if case let .missing(problem) = photo.state { problem } else { nil }
        let answer = await ask(.pinPhoto(event: photo.event, camera: photo.camera, problem: problem)) {
            if case let .pinPhotoAnswer(answer) = $0 {
                answer.eventId == photo.event && answer.camera == photo.camera.rawValue
            } else { false }
        }
        guard !Task.isCancelled else { return false }
        guard case let .pinPhotoAnswer(answer) = answer else { return true }
        switch answer.status {
        case "done":
            journal.remove(photo)
            return true
        case "upload":
            return await bring(photo, token: answer.token ?? "")
        default:
            journal.postpone(photo)
            return false
        }
    }

    private func bring(_ photo: PinPhoto, token: String) async -> Bool {
        guard let server, let data = journal.data(of: photo) else {
            journal.finish(photo.event, photo.camera, with: .failure(.failed))
            return true
        }
        var request = URLRequest(url: server.appending(path: "api/companion/pin-photos"))
        request.httpMethod = "POST"
        request.timeoutInterval = 60
        request.setValue(token, forHTTPHeaderField: "X-Upload-Token")
        request.setValue("image/jpeg", forHTTPHeaderField: "Content-Type")
        let status = try? await upload(request, data)
        guard !Task.isCancelled else { return false }
        switch status {
        case 204, 410:
            // Stored, or photos were switched off meanwhile.
            journal.remove(photo)
        case 400, 413, 415:
            // The server will never take this one; it hears next that there is none.
            journal.finish(photo.event, photo.camera, with: .failure(.failed))
        default:
            journal.postpone(photo)
            return false
        }
        return true
    }

    static func post(_ request: URLRequest, _ data: Data) async throws -> Int {
        let (_, response) = try await URLSession.shared.upload(for: request, from: data)
        return (response as? HTTPURLResponse)?.statusCode ?? 0
    }

    /// Nil when the server does not answer.
    private func ask(_ message: ClientEvent, matches: @escaping (ServerEvent) -> Bool) async -> ServerEvent? {
        guard !Task.isCancelled else { return nil }
        return await withCheckedContinuation { continuation in
            question = (matches, continuation)
            patience = Task {
                try? await Task.sleep(for: timing.answer)
                if !Task.isCancelled { resolve(nil) }
            }
            connection.send(message)
        }
    }

    private func resolve(_ event: ServerEvent?) {
        patience?.cancel()
        let answer = question?.answer
        question = nil
        answer?.resume(returning: event)
    }
}
