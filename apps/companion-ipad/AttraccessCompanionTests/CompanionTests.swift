@testable import AttraccessCompanion
import Foundation
import Testing

/// What the iPad does with the commands of the server, with and without a connection.
@MainActor
@Suite struct CompanionTests {
    @Test func signsInWithWhatTheServerNeedsToKnow() async throws {
        let rig = Rig()
        await rig.signIn(locked: false)
        #expect(rig.socket.url.absoluteString == "ws://attraccess.test:3000/api/companion/websocket")
        let sent = try #require(rig.socket.data(of: "COMPANION_AUTHENTICATE").first)
        #expect(sent["id"] as? Int == 7)
        #expect(sent["token"] as? String == "secret")
        #expect(sent["platform"] as? String == "ipados")
        #expect(sent["appVersion"] as? String == "1.2.3")
        // It never tried, so it does not claim anything.
        #expect(sent["canLock"] == nil)
        #expect(rig.companion.welcome?.name == "Laser iPad")
        #expect(rig.socket.results == ["sign-in unlocked"])
    }

    @Test func confirmsALockOnlyOnceTheIpadIsLocked() async {
        let rig = Rig()
        await rig.signIn(locked: false)
        rig.mode.answer = .silent
        rig.socket.serverSends("COMPANION_LOCK_PC", ["commandId": "a"])
        for _ in 0 ..< 20 { await Task.yield() }
        #expect(rig.socket.results == ["sign-in unlocked"])
        #expect(!rig.companion.isLocked)
        rig.mode.answerLate()
        await rig.settle()
        #expect(rig.socket.results.last == "a locked")
        #expect(rig.companion.isLocked)
        rig.mode.answer = .allow
        await rig.command(false, "b")
        #expect(rig.socket.results.last == "b unlocked")
        #expect(!rig.companion.isLocked)
    }

    @Test func saysThatIpadOSRefusedTheLock() async throws {
        let rig = Rig()
        rig.mode.answer = .refuse
        await rig.signIn(locked: false)
        let visit = rig.companion.page.visit
        await rig.command(true, "a")
        #expect(rig.socket.results.last == "a refused not_permitted")
        #expect(!rig.companion.isLocked)
        #expect(rig.companion.canLock == false)
        // The page stays: it tells whoever pressed Stop why the session goes on.
        #expect(rig.companion.page.visit == visit)
        // The server keeps the state from before, so the app must not lock at its next start.
        #expect(!rig.preferences.serverLocked)

        rig.companion.closed()
        await rig.signIn(locked: false)
        let sent = try #require(rig.socket.data(of: "COMPANION_AUTHENTICATE").first)
        #expect(sent["canLock"] as? Bool == false)
    }

    @Test func neverCountsALockThatCameTooLate() async {
        let rig = Rig(lockPatience: .milliseconds(30))
        rig.mode.answer = .silent
        await rig.signIn(locked: false)
        await rig.command(true, "a")
        #expect(rig.socket.results.last == "a refused not_permitted")
        rig.mode.answer = .allow
        rig.mode.answerLate()
        await rig.settle()
        // The session goes on, so the iPad has to be open.
        #expect(rig.mode.requests == [true, false])
        #expect(!rig.mode.isActive)
        #expect(!rig.companion.isLocked)
    }

    @Test func doesNotTakeGuidedAccessOfAPersonForItsLock() async {
        let rig = Rig()
        await rig.signIn(locked: false)
        rig.mode.change(to: true)
        rig.mode.answer = .refuse
        await rig.command(true, "a")
        #expect(rig.socket.results.last == "a refused not_permitted")
        #expect(!rig.companion.isLocked)
    }

    @Test func locksAgainWhenTheLockIsLost() async {
        let rig = Rig()
        await rig.signIn(locked: true)
        #expect(rig.companion.isLocked)
        rig.mode.change(to: false)
        await rig.settle()
        #expect(rig.companion.isLocked)
        #expect(rig.socket.results == ["sign-in locked"])

        rig.mode.answer = .refuse
        rig.mode.change(to: false)
        await rig.settle()
        #expect(!rig.companion.isLocked)
        #expect(rig.socket.results.last == "sign-in refused not_permitted")
    }

    @Test func repeatsACommandWithoutDisturbingAnybody() async {
        let rig = Rig()
        await rig.signIn(locked: true)
        let visit = rig.companion.page.visit
        await rig.command(true, "again")
        #expect(rig.socket.results.last == "again locked")
        #expect(rig.mode.requests == [true])
        #expect(rig.companion.page.visit == visit)
    }

    @Test func saysThatThePageIsStillLoading() {
        let page = KioskPage()
        #expect(!page.isLoading)
        page.show(URL(string: "http://attraccess.test/kiosk/resources/5"))
        #expect(page.isLoading)
        page.loaded()
        #expect(!page.isLoading)
        page.startAnew()
        #expect(page.isLoading)
        page.failed()
        #expect(!page.isLoading && page.hasFailed)
        page.retry()
        #expect(page.isLoading && !page.hasFailed)
    }

    @Test func startsANewBrowserWithEachLock() async {
        let rig = Rig()
        await rig.signIn(locked: false)
        let visit = rig.companion.page.visit
        await rig.command(true, "a")
        #expect(rig.companion.page.visit != visit)
    }

    @Test func keepsThePageForAMomentWhileItWaitsForTheAnswerToTheStop() async {
        let rig = Rig(pageGrace: .seconds(3600))
        await rig.signIn(locked: false)
        let visit = rig.companion.page.visit
        await rig.command(true, "a")
        #expect(rig.companion.isLocked)
        #expect(rig.companion.page.visit == visit)
        #expect(rig.companion.newPage?.isCancelled == false)
    }

    @Test func startsANewBrowserAfterThatMoment() async {
        let rig = Rig(pageGrace: .milliseconds(50))
        await rig.signIn(locked: false)
        let visit = rig.companion.page.visit
        await rig.command(true, "a")
        #expect(await rig.eventually { rig.companion.page.visit != visit })
        #expect(rig.companion.isLocked)
    }

    @Test func keepsThePageAWhileWhenTheStopIsTakenBack() async {
        let rig = Rig(pageGrace: .seconds(3600))
        await rig.signIn(locked: false)
        let visit = rig.companion.page.visit
        await rig.command(true, "a")
        let first = rig.companion.newPage
        await rig.command(false, "b")
        #expect(first?.isCancelled == true)
        #expect(rig.companion.newPage?.isCancelled == false)
        #expect(rig.companion.page.visit == visit)
    }

    /// Somebody else may have started: nobody goes on under the name of whoever stopped.
    @Test func signsOutAlsoWhenTheIpadIsUnlockedInThePause() async {
        let rig = Rig(pageGrace: .milliseconds(50))
        await rig.signIn(locked: false)
        let visit = rig.companion.page.visit
        await rig.command(true, "a")
        await rig.command(false, "b")
        #expect(await rig.eventually { rig.companion.page.visit != visit })
    }

    @Test func opensWhenAConfirmedLockNeverCame() async {
        let rig = Rig()
        await rig.signIn(locked: false)
        rig.preferences.ownsLock = true
        rig.mode.answer = .refuse
        await rig.command(false, "a")
        #expect(rig.socket.results.last == "a unlocked")
        rig.mode.answer = .allow
        rig.mode.change(to: true)
        #expect(!rig.mode.isActive)
        #expect(!rig.companion.isLocked)
    }

    @Test func noticesALockThatFollowsItsConfirmation() async {
        let rig = Rig()
        await rig.signIn(locked: false)
        let visit = rig.companion.page.visit
        rig.mode.answer = .early
        await rig.command(true, "a")
        #expect(rig.socket.results.last == "a locked")
        #expect(rig.companion.isLocked)
        #expect(rig.companion.page.visit != visit)
    }

    @Test func saysThatItCouldNotUnlock() async {
        let rig = Rig()
        await rig.signIn(locked: true)
        rig.mode.answer = .refuse
        await rig.command(false, "a")
        #expect(rig.socket.results.last == "a refused not_permitted")
        #expect(rig.companion.isLocked)
        #expect(rig.preferences.serverLocked)
    }

    @Test func checksTheLockWithoutDisturbingThePage() async {
        let rig = Rig()
        await rig.signIn(locked: false)
        let visit = rig.companion.page.visit
        rig.mode.answer = .early
        rig.companion.checkLock()
        #expect(rig.companion.isCheckingLock)
        await rig.settle()
        #expect(!rig.companion.isCheckingLock)
        #expect(rig.mode.requests == [true, false])
        #expect(rig.companion.canLock == true)
        #expect(!rig.companion.isLocked)
        #expect(rig.companion.page.visit == visit)
    }

    @Test func leavesThePageOfASignInProviderBehind() async {
        let page = KioskPage(foreignPatience: .milliseconds(100))
        page.show(URL(string: "http://attraccess.test:3000/kiosk/resources/5"))
        let visit = page.visit
        page.moved(to: URL(string: "https://login.example/"))
        page.moved(to: URL(string: "http://attraccess.test:3000/kiosk/resources/5"))
        try? await Task.sleep(for: .milliseconds(300))
        #expect(page.visit == visit)
        page.moved(to: URL(string: "https://login.example/"))
        for _ in 0 ..< 3000 where page.visit == visit { try? await Task.sleep(for: .milliseconds(10)) }
        #expect(page.visit != visit)
    }

    /// The browser says "https://attraccess.test/" for this address.
    @Test func knowsItsOwnPageWithoutTheUsualPort() async {
        let page = KioskPage(foreignPatience: .milliseconds(50))
        page.show(URL(string: "https://attraccess.test:443/kiosk/resources/5"))
        let visit = page.visit
        page.moved(to: URL(string: "https://attraccess.test/kiosk/resources/5"))
        try? await Task.sleep(for: .milliseconds(300))
        #expect(page.visit == visit)
    }

    /// `IPAD_ANSWER_MS` in `ipad-locks.service.ts`.
    @Test func answersBeforeTheServerGivesUp() { #expect(IpadLock.patience < .seconds(8)) }

    @Test func appliesTheLastKnownStateWithoutAConnection() async {
        let rig = Rig()
        await rig.signIn(locked: true)
        rig.mode.isActive = false
        rig.restart()
        #expect(!rig.companion.isLocked)
        rig.companion.opened()
        await rig.settle()
        // Nothing came from the server yet.
        #expect(rig.companion.isLocked)
        #expect(!rig.companion.isSignedIn)
    }

    @Test func staysLockedWithoutAConnectionAndConnectsAgain() async {
        let rig = Rig()
        await rig.signIn(locked: true)
        let first = rig.socket
        first.close()
        #expect(await rig.eventually { rig.sockets.count > 1 })
        #expect(rig.companion.isLocked)
        #expect(rig.companion.connection.hasFailed)
        #expect(!rig.companion.isSignedIn)
        await rig.answerSignIn(locked: false, command: "back")
        #expect(!rig.companion.connection.hasFailed)
        #expect(!rig.companion.isLocked)
        #expect(rig.socket.results.contains("back unlocked"))
    }

    @Test func closesTheConnectionInTheBackground() async {
        let rig = Rig()
        await rig.signIn(locked: false)
        rig.companion.closed()
        #expect(rig.socket.isClosed)
        try? await Task.sleep(for: .milliseconds(50))
        #expect(rig.sockets.count == 1)
        #expect(!rig.companion.isSignedIn)
        rig.companion.opened()
        await rig.settle()
        #expect(rig.sockets.count == 2)
    }

    @Test func signsOutWhoeverLeftThePageForLongerThanTheTimeForIt() async {
        let rig = Rig()
        await rig.signIn(locked: false, autoLogoff: 60)
        let visit = rig.companion.page.visit
        rig.companion.closed()
        rig.now += .seconds(59)
        rig.companion.opened()
        #expect(rig.companion.page.visit == visit)
        rig.companion.closed()
        rig.now += .seconds(60)
        rig.companion.opened()
        #expect(rig.companion.page.visit != visit)
    }

    @Test func showsTheResourceOrTheChoice() async {
        let rig = Rig()
        await rig.signIn(locked: false, resources: [5], autoLogoff: 45)
        #expect(rig.companion.page.url?.absoluteString == "http://attraccess.test:3000/kiosk/resources/5?autoLogoff=45")
        let visit = rig.companion.page.visit

        // Nobody is thrown out for a changed time; the next visit has it.
        rig.socket.serverSends("COMPANION_AUTO_LOGOFF_CHANGED", ["autoLogoffSeconds": 90])
        rig.socket.serverSends("COMPANION_DEVICE_RENAMED", ["deviceName": "Saw iPad"])
        await rig.settle()
        #expect(rig.companion.page.visit == visit)
        #expect(rig.companion.welcome?.name == "Saw iPad")
        await rig.command(true, "a")
        #expect(rig.companion.page.url?.absoluteString.hasSuffix("autoLogoff=90") == true)

        rig.companion.closed()
        await rig.signIn(locked: true, resources: [5, 6], autoLogoff: 0)
        #expect(
            rig.companion.page.url?.absoluteString
                == "http://attraccess.test:3000/kiosk/companion?deviceId=7&autoLogoff=30"
        )
    }

    @Test func staysLockedWhenTheServerForgotIt() async {
        let rig = Rig()
        await rig.signIn(locked: true)
        rig.socket.serverSends("COMPANION_UNAUTHORIZED", ["message": "PLEASE_REREGISTER"])
        await rig.settle()
        #expect(rig.companion.isForgotten)
        #expect(rig.companion.isLocked)
        #expect(rig.socket.isClosed)
        await #expect(throws: Never.self) { try await rig.companion.forgetRegistration() }
        await rig.settle()
        #expect(!rig.companion.isLocked)
        #expect(rig.companion.phase == .setup(.server(nil)))
        #expect(rig.secrets.stored[.registration] == nil)
        // The PIN is still the one of this iPad.
        #expect(rig.companion.accepts(pin: "1234"))
    }

    @Test func doesNotStartTheSetupWhenTheKeychainCannotBeRead() async {
        let rig = Rig()
        rig.secrets.isBroken = true
        rig.restart()
        rig.companion.opened()
        #expect(rig.companion.phase == .unreadable)
        rig.secrets.isBroken = false
        rig.companion.load()
        await rig.settle()
        #expect(rig.companion.phase == .running)
        #expect(rig.sockets.count == 1)
    }

    @Test func ignoresWhatItDoesNotKnow() async {
        let rig = Rig()
        await rig.signIn(locked: false)
        rig.socket.serverSends("COMPANION_UPDATE_AVAILABLE", ["version": "9.0.0"])
        rig.socket.serverSends("COMPANION_LOCK_PC", [:])
        await rig.command(true, "a")
        #expect(rig.socket.results == ["sign-in unlocked", "a locked"])
    }
}
