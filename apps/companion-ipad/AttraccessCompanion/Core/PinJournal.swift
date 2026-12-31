import Foundation

/// What somebody did with the PIN, for the audit log of the server. Nothing about the PIN itself belongs in here.
struct PinEvent: Codable, Equatable {
    enum Kind: String, Codable {
        case entered = "pin_entered"
        case opened = "pin_opened"
        case handedBack = "pin_handed_back"
        case changed = "pin_changed"
        case setUpAgain = "set_up_again"
    }

    /// A camera that takes a photo of this wrong PIN, or why it does not.
    struct Camera: Codable, Equatable {
        let camera: CameraPosition
        var problem: PhotoProblem?
    }

    var id = UUID()
    let kind: Kind
    var succeeded = true
    /// In milliseconds since 1970, by the clock of this iPad. The server corrects it.
    let happenedAt: Int
    var wrongTries: Int?
    var cameras: [Camera]?
    /// So many events before this one were given up.
    var lost: Int?

    fileprivate var isWrongPin: Bool { kind == .entered && !succeeded }
}

/// A photo that is still to be taken or sent.
struct PinPhoto: Codable, Equatable {
    enum State: Codable, Equatable {
        case expected, taken
        case missing(PhotoProblem)
    }

    let event: UUID
    let camera: CameraPosition
    let takenAt: Int
    var state: State = .expected

    fileprivate var filename: String { "\(event.uuidString)-\(camera.rawValue).jpg" }
}

/// Keeps events and photos on this iPad until the server has them. Everything is in a file before anything else happens
/// with it. The files can be read once somebody unlocked the iPad after a restart, and are in no backup.
@MainActor
final class PinJournal {
    static let maxEvents = 500
    static let maxTriesWithPhotos = 20
    static let maxPhotoAge = 7 * 24 * 3_600_000
    static let hour = 3_600_000

    private struct Content: Codable {
        /// The registration this belongs to. Nothing of it ever goes to another server or device.
        let owner: String
        var events: [PinEvent] = []
        var photos: [PinPhoto] = []
        /// When photos were taken within the last hour.
        var captures: [Int] = []
        /// Given up after the last event that is still there.
        var lost = 0
    }

    private let folder: URL
    private var content: Content?
    /// Whose file could not be read; tried again later.
    private var unread: Registration?
    /// Happened while it could not be read.
    private var missed = 0
    /// The event that is just being sent is not given up.
    var sending: UUID?

    init(folder: URL = .applicationSupportDirectory.appending(path: "PinJournal")) {
        self.folder = folder
    }

    private var file: URL { folder.appending(path: "journal.json") }

    /// Before anything is recorded. What another registration left is deleted.
    func open(for registration: Registration, now: Int) {
        let owner = "\(registration.server.absoluteString)|\(registration.deviceID)"
        if content?.owner == owner { return }
        content = nil
        unread = nil
        do {
            content = try JSONDecoder().decode(Content.self, from: Data(contentsOf: file))
        } catch CocoaError.fileReadNoSuchFile {
        } catch is DecodingError {
            // Nobody can tell how many there were; the next entry says at least that something is missing.
            deleteFiles()
            content = Content(owner: owner, lost: 1)
            return save()
        } catch {
            unread = registration
            return
        }
        guard content?.owner == owner else {
            deleteFiles()
            content = Content(owner: owner)
            return
        }
        // The app ended before these photos were taken.
        for index in content!.photos.indices where content!.photos[index].state == .expected {
            content!.photos[index].state = .missing(.appClosed)
        }
        content!.lost += missed
        missed = 0
        dropOldPhotos(now: now)
        save()
    }

    /// Tries again to read what could not be read.
    func reopen(now: Int) {
        if let unread { open(for: unread, now: now) }
    }

    /// The registration is gone, and with it what was not sent.
    func forget() {
        content = nil
        unread = nil
        deleteFiles()
    }

    var events: [PinEvent] { content?.events ?? [] }
    var photos: [PinPhoto] { content?.photos ?? [] }

    /// The next photo the server may hear about: its event has arrived there, and it is not being taken any more.
    var nextPhoto: PinPhoto? {
        photos.first { photo in photo.state != .expected && !events.contains { $0.id == photo.event } }
    }

    /// Whether another wrong PIN may get photos.
    func hasRoomForPhotos(now: Int) -> Bool {
        guard let content else { return false }
        let waiting = Set(content.photos.map(\.event)).count
        let recent = content.captures.count { abs(now - $0) < Self.hour }
        return waiting < Self.maxTriesWithPhotos && recent < Self.maxTriesWithPhotos
    }

    /// Does nothing on an iPad that is not registered.
    func record(_ event: PinEvent) {
        reopen(now: event.happenedAt)
        guard var content else { return missed += unread == nil ? 0 : 1 }
        var event = event
        if content.lost > 0 { event.lost = content.lost }
        content.lost = 0
        content.events.append(event)
        let expected = (event.cameras ?? []).filter { $0.problem == nil }
        if !expected.isEmpty {
            content.photos += expected.map { PinPhoto(event: event.id, camera: $0.camera, takenAt: event.happenedAt) }
            content.captures = content.captures.filter { abs(event.happenedAt - $0) < Self.hour } + [event.happenedAt]
        }
        self.content = content
        while events.count > Self.maxEvents { giveOneUp() }
        save()
    }

    /// The oldest wrong PIN goes first; the event after it says that it is missing.
    private func giveOneUp() {
        guard var content else { return }
        let isFree = { (event: PinEvent) in event.id != self.sending }
        guard let index = content.events.firstIndex(where: { isFree($0) && $0.isWrongPin })
            ?? content.events.firstIndex(where: isFree)
        else { return }
        let gone = content.events.remove(at: index)
        let missing = 1 + (gone.lost ?? 0)
        if index < content.events.count {
            content.events[index].lost = (content.events[index].lost ?? 0) + missing
        } else {
            content.lost += missing
        }
        self.content = content
        removePhotos(of: gone.id)
    }

    /// The server has the event, or does not want it.
    func remove(event: UUID, keepsPhotos: Bool) {
        content?.events.removeAll { $0.id == event }
        if !keepsPhotos { removePhotos(of: event) }
        save()
    }

    /// The photo was taken, or there will be none. Too late when nobody waits for it any more.
    func finish(_ event: UUID, _ camera: CameraPosition, with result: Result<Data, PhotoProblem>) {
        guard let index = photos.firstIndex(where: { $0.event == event && $0.camera == camera }) else { return }
        switch result {
        case let .success(data):
            do {
                try write(data, to: folder.appending(path: photos[index].filename))
                content?.photos[index].state = .taken
            } catch {
                content?.photos[index].state = .missing(.failed)
            }
        case let .failure(problem):
            try? FileManager.default.removeItem(at: folder.appending(path: photos[index].filename))
            content?.photos[index].state = .missing(problem)
        }
        save()
    }

    func data(of photo: PinPhoto) -> Data? {
        try? Data(contentsOf: folder.appending(path: photo.filename))
    }

    func remove(_ photo: PinPhoto) {
        removePhotos { $0.event == photo.event && $0.camera == photo.camera }
        save()
    }

    /// The server did not take it now: the others go first, so that one it never takes does not hold them up.
    func postpone(_ photo: PinPhoto) {
        guard let index = photos.firstIndex(where: { $0.event == photo.event && $0.camera == photo.camera }),
              let photo = content?.photos.remove(at: index)
        else { return }
        content?.photos.append(photo)
        save()
    }

    func removeAllPhotos() {
        removePhotos { _ in true }
        save()
    }

    /// The server shows by then that they never arrived.
    func dropOldPhotos(now: Int) {
        guard photos.contains(where: { now - $0.takenAt > Self.maxPhotoAge }) else { return }
        removePhotos { now - $0.takenAt > Self.maxPhotoAge }
        save()
    }

    private func removePhotos(of event: UUID) {
        removePhotos { $0.event == event }
    }

    private func removePhotos(where isGone: (PinPhoto) -> Bool) {
        for photo in photos where isGone(photo) {
            try? FileManager.default.removeItem(at: folder.appending(path: photo.filename))
        }
        content?.photos.removeAll(where: isGone)
    }

    private func save() {
        // Without room on the iPad they are still sent as long as the app runs.
        guard let content, let data = try? JSONEncoder().encode(content) else { return }
        try? write(data, to: file)
    }

    private func write(_ data: Data, to file: URL) throws {
        if !FileManager.default.fileExists(atPath: folder.path) {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            var folder = folder
            try folder.setResourceValues(values)
        }
        try data.write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }

    private func deleteFiles() {
        try? FileManager.default.removeItem(at: folder)
    }
}
