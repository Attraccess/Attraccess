import CommonCrypto
import Foundation
import Observation

/// A PIN as it is stored: salted and slow to guess.
struct PinHash: Codable, Equatable {
    static let minimumLength = 4
    private static let rounds: UInt32 = 200_000

    private let salt: Data
    private let rounds: UInt32
    private let hash: Data

    init(_ pin: String) {
        var generator = SystemRandomNumberGenerator()
        salt = Data((0 ..< 16).map { _ in UInt8.random(in: .min ... .max, using: &generator) })
        rounds = Self.rounds
        hash = Self.derive(pin, salt: salt, rounds: rounds)
    }

    func matches(_ pin: String) -> Bool {
        let candidate = Self.derive(pin, salt: salt, rounds: rounds)
        guard candidate.count == hash.count else { return false }
        // Looks at every byte, so that the time says nothing about where they differ.
        return zip(candidate, hash).reduce(UInt8(0)) { $0 | ($1.0 ^ $1.1) } == 0
    }

    private static func derive(_ pin: String, salt: Data, rounds: UInt32) -> Data {
        var key = [UInt8](repeating: 0, count: 32)
        let status = CCKeyDerivationPBKDF(
            CCPBKDFAlgorithm(kCCPBKDF2), pin, pin.utf8.count, [UInt8](salt), salt.count,
            CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256), rounds, &key, key.count
        )
        precondition(status == kCCSuccess, "PBKDF2 refused its own parameters")
        return Data(key)
    }
}

struct PinTooShort: Error {}

/// Lets a PIN be tried, with a growing pause after wrong ones: 1, 2, 4 … up to 30 seconds, as on a PC.
@MainActor
@Observable
final class PinGate {
    private(set) var blockedUntil: ContinuousClock.Instant?

    @ObservationIgnored private let preferences: Preferences
    @ObservationIgnored private let now: () -> ContinuousClock.Instant

    init(preferences: Preferences, now: @escaping () -> ContinuousClock.Instant = { .now }) {
        self.preferences = preferences
        self.now = now
        // Starting the app again does not start the pauses again.
        if preferences.wrongPins > 0 { block() }
    }

    /// How long nobody can try; nil when the next try counts.
    var pause: Duration? {
        guard let blockedUntil, blockedUntil > now() else { return nil }
        return blockedUntil - now()
    }

    enum Answer: Equatable {
        case right
        /// So many in a row.
        case wrong(Int)
        /// Nobody looked at it: there is a pause, or no PIN.
        case notChecked
    }

    func check(_ pin: String, for hash: PinHash?) -> Answer {
        guard pause == nil, let hash else { return .notChecked }
        guard hash.matches(pin) else {
            preferences.wrongPins += 1
            block()
            return .wrong(preferences.wrongPins)
        }
        preferences.wrongPins = 0
        blockedUntil = nil
        return .right
    }

    private func block() {
        // 2^5 is more than 30 already; a larger exponent would only overflow some day.
        blockedUntil = now() + .seconds(min(1 << min(preferences.wrongPins - 1, 5), 30))
    }
}
