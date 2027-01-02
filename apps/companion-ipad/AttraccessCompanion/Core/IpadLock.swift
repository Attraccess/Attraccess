import Foundation

/// Locks and unlocks the iPad, and says "locked" only when iPadOS confirmed the lock to this app.
@MainActor
final class IpadLock {
    /// The server waits 8 seconds for the answer of the app.
    static let patience: Duration = .seconds(5)

    private let mode: SingleAppMode
    private let preferences: Preferences
    private let patience: Duration
    /// What the last command asked for, as long as it did not fail.
    private var isWanted: Bool
    private var isAsking = false

    /// The iPad is no longer locked although it should be.
    var onLost: () -> Void = {}
    /// iPadOS locked it. That may come after it confirmed the lock.
    var onLocked: () -> Void = {}

    init(mode: SingleAppMode, preferences: Preferences, patience: Duration = IpadLock.patience) {
        self.mode = mode
        self.preferences = preferences
        self.patience = patience
        // A lock that ended while the app was closed is not its own any more. Somebody may start Guided Access next, and
        // that person can also end it.
        if !mode.isActive { preferences.ownsLock = false }
        isWanted = preferences.ownsLock
        mode.onChange = { [weak self] in self?.modeChanged() }
    }

    /// Locked by this app. Guided Access that a person started does not count: that person can end it.
    var isLocked: Bool { mode.isActive && preferences.ownsLock }

    /// Whether the iPad is now as asked. One call after the other: `Companion` queues them.
    func set(_ locked: Bool) async -> Bool {
        isWanted = locked
        // Confirmed but not locked yet: that lock is still to come, so opening the iPad has to end it.
        let isComing = preferences.ownsLock && !mode.isActive
        if locked ? isLocked : !mode.isActive && !isComing { return true }
        isAsking = true
        let isDone = await request(locked)
        isAsking = false
        // iPadOS had nothing to end. `ownsLock` stays: should that lock still come, `modeChanged` ends it.
        if isComing, !isDone, !mode.isActive { return true }
        if isDone { preferences.ownsLock = locked } else { isWanted = isLocked }
        return isDone
    }

    private func request(_ enabled: Bool) async -> Bool {
        await withCheckedContinuation { continuation in
            var isAnswered = false
            let answer = { (isDone: Bool) -> Bool in
                guard !isAnswered else { return false }
                isAnswered = true
                continuation.resume(returning: isDone)
                return true
            }
            let timeout = Task { [patience] in
                try await Task.sleep(for: patience)
                _ = answer(false)
            }
            mode.request(enabled) { [weak self] isDone in
                timeout.cancel()
                if !answer(isDone), isDone { self?.cameTooLate(enabled) }
            }
        }
    }

    /// The server was already told that this did not happen, so it must not have happened.
    private func cameTooLate(_ enabled: Bool) {
        if enabled {
            preferences.ownsLock = true
            guard !isWanted else { return }
            end()
        } else {
            noteEnd()
        }
    }

    private func modeChanged() {
        if !mode.isActive { return noteEnd() }
        guard isLocked else { return }
        if isWanted { return onLocked() }
        if !isAsking { end() }
    }

    private func end() {
        mode.request(false) { [weak self] isDone in
            if isDone { self?.preferences.ownsLock = false }
        }
    }

    private func noteEnd() {
        let wasOwn = preferences.ownsLock
        preferences.ownsLock = false
        if wasOwn, isWanted { onLost() }
    }
}
