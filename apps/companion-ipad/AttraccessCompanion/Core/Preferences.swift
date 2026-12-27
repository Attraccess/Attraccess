import Foundation

/// What the app remembers and what is no secret.
@MainActor
final class Preferences {
    private let defaults: UserDefaults
    private let openedMark: URL

    init(
        _ defaults: UserDefaults = .standard,
        openedMark: URL = .applicationSupportDirectory.appending(path: "opened")
    ) {
        self.defaults = defaults
        self.openedMark = openedMark
    }

    /// What the server last wanted: applies after a start, before there is a connection.
    var serverLocked: Bool {
        get { defaults.bool(forKey: "serverLocked") }
        set { defaults.set(newValue, forKey: "serverLocked") }
    }

    /// Somebody opened the iPad with the PIN and has not given it back.
    var isOverridden: Bool {
        get { defaults.bool(forKey: "isOverridden") }
        set { defaults.set(newValue, forKey: "isOverridden") }
    }

    /// Whether the last try to lock worked; nil before the first one.
    var canLock: Bool? {
        get { defaults.object(forKey: "canLock") as? Bool }
        set { defaults.set(newValue, forKey: "canLock") }
    }

    /// The app asked for the running lock, not a person who started Guided Access.
    var ownsLock: Bool {
        get { defaults.bool(forKey: "ownsLock") }
        set { defaults.set(newValue, forKey: "ownsLock") }
    }

    var wrongPins: Int {
        get { defaults.integer(forKey: "wrongPins") }
        set { defaults.set(newValue, forKey: "wrongPins") }
    }

    /// The Keychain outlives a deleted app, this file does not: without it the app was just installed. No setting, because
    /// settings look empty until somebody unlocks the iPad for the first time after a restart.
    var hasBeenOpened: Bool { FileManager.default.fileExists(atPath: openedMark.path) }

    func markOpened() throws {
        try FileManager.default.createDirectory(
            at: openedMark.deletingLastPathComponent(), withIntermediateDirectories: true
        )
        try Data().write(to: openedMark, options: .noFileProtection)
    }

    func forgetRegistration() {
        for key in ["serverLocked", "isOverridden", "canLock"] { defaults.removeObject(forKey: key) }
    }
}
