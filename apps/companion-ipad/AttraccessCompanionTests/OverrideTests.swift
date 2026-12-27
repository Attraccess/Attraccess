@testable import AttraccessCompanion
import Foundation
import Testing

/// The way out with the PIN.
@MainActor
@Suite struct OverrideTests {
    @Test func opensTheIpadWithoutAConnection() async {
        let rig = Rig()
        rig.preferences.serverLocked = true
        rig.companion.opened()
        await rig.settle()
        #expect(rig.companion.isLocked)
        #expect(!rig.companion.isSignedIn)
        #expect(rig.companion.accepts(pin: "1234"))
        rig.companion.override()
        await rig.settle()
        #expect(!rig.companion.isLocked)
        // Also after a restart: somebody has to give it back.
        rig.restart()
        rig.companion.opened()
        await rig.settle()
        #expect(rig.companion.isOverridden)
        #expect(!rig.companion.isLocked)
    }

    @Test func doesNotSayThatItIsOpenWhenIpadOSRefuses() async {
        let rig = Rig()
        await rig.signIn(locked: true)
        rig.mode.answer = .refuse
        rig.companion.override()
        await rig.settle()
        #expect(rig.companion.isLocked)
        #expect(rig.socket.results == ["sign-in locked"])
    }

    @Test func doesNotReportALockWhileItIsOpen() async {
        let rig = Rig()
        await rig.signIn(locked: true)
        rig.companion.override()
        await rig.settle()
        // The server believed until now that it is locked.
        #expect(rig.socket.results == ["sign-in locked", "sign-in refused override"])
        await rig.command(true, "a")
        #expect(rig.socket.results.last == "a refused override")
        await rig.command(false, "b")
        #expect(rig.socket.results.last == "b unlocked")
        rig.companion.closed()
        await rig.signIn(locked: true, command: "c")
        #expect(rig.socket.results == ["c refused override"])
        #expect(!rig.companion.isLocked)

        // Given back: what the server wants counts, and the server hears it.
        rig.companion.endOverride()
        await rig.settle()
        #expect(rig.companion.isLocked)
        await rig.answerSignIn(locked: true, command: "d")
        #expect(rig.socket.results == ["d locked"])
    }

    @Test func slowsDownWhoeverGuesses() {
        let preferences = Preferences(UserDefaults(suiteName: "test-\(UUID())")!)
        let hash = PinHash("1234")
        var now = ContinuousClock.now
        let gate = PinGate(preferences: preferences, now: { now })
        for (index, pause) in [1, 2, 4, 8, 16, 30, 30].enumerated() {
            #expect(gate.check("0000", for: hash) == .wrong(index + 1))
            #expect(gate.pause == .seconds(pause))
            // Even the right one does not count during the pause.
            #expect(gate.check("1234", for: hash) == .notChecked)
            now += .seconds(pause)
            #expect(gate.pause == nil)
        }
        #expect(PinGate(preferences: preferences, now: { now }).pause == .seconds(30))
        #expect(gate.check("1234", for: hash) == .right)
        #expect(gate.check("0000", for: hash) == .wrong(1))
        #expect(gate.pause == .seconds(1))
        now += .seconds(1)
        #expect(gate.check("1234", for: nil) == .notChecked)
    }

    @Test func storesThePinOnlyAsASaltedHash() throws {
        let hash = PinHash("1234")
        #expect(hash.matches("1234"))
        #expect(!hash.matches("12345"))
        #expect(hash != PinHash("1234"))
        #expect(!String(decoding: try JSONEncoder().encode(hash), as: UTF8.self).contains("1234\""))
    }
}
