@testable import AttraccessCompanion
import Foundation
import Testing

@MainActor
@Suite struct SetupTests {
    /// A new iPad that has its PIN and asks for the server.
    private func withPin(registrationTimeout: Duration = .seconds(3600)) throws -> Rig {
        let rig = Rig(registered: false, registrationTimeout: registrationTimeout)
        #expect(rig.companion.phase == .setup(.pin))
        rig.companion.opened()
        try rig.companion.choosePin("1234")
        #expect(rig.companion.phase == .setup(.server(nil)))
        return rig
    }

    private func register(_ rig: Rig, photos: [String: Any]? = Rig.photos(allowed: false, chosen: nil)) async {
        await rig.companion.register(at: "attraccess.test:3000/")
        await rig.settle()
        rig.socket.serverSends("COMPANION_REQUEST_AUTHENTICATION")
        await rig.settle()
        #expect(rig.socket.data(of: "COMPANION_REGISTER").first?["platform"] as? String == "ipados")
        var answer: [String: Any] = ["id": 7, "token": "secret"]
        answer["pinPhotos"] = photos
        rig.socket.serverSends("COMPANION_REGISTER_RESPONSE", answer)
        await rig.settle()
    }

    @Test func registersChecksTheLockAndSignsIn() async throws {
        let rig = try withPin()
        await register(rig)
        #expect(rig.companion.registration == Registration(server: Rig.server, deviceID: 7, token: "secret"))
        #expect(rig.mode.requests == [true, false])
        #expect(!rig.mode.isActive)
        #expect(rig.companion.phase == .running)
        await rig.answerSignIn(locked: false)
        #expect(rig.socket.data(of: "COMPANION_AUTHENTICATE").last?["canLock"] as? Bool == true)
        // Only the Keychain has it.
        let settings = rig.defaults.dictionaryRepresentation().description
        #expect(!settings.contains("secret"))
    }

    private static let open = Rig.photos(chosen: nil)

    @Test(arguments: [true, false])
    func asksAboutPhotosBeforeItChecksTheLock(answer: Bool) async throws {
        let rig = try withPin()
        rig.camera.access = .undecided
        await register(rig, photos: Self.open)
        #expect(rig.companion.phase == .setup(.photos))
        #expect(rig.mode.requests.isEmpty)
        await rig.answerSignIn(locked: false, photos: Self.open)
        // Nothing is decided and nothing asked before the person answers.
        #expect(rig.camera.questions == 0)
        #expect(rig.socket.data(of: "COMPANION_PIN_PHOTOS_CHOICE").isEmpty)

        await rig.companion.choose(photos: answer)
        await rig.settle()
        #expect(rig.companion.phase == .running)
        #expect(rig.mode.requests == [true, false])
        #expect(rig.camera.questions == (answer ? 1 : 0))
        #expect(rig.sockets.flatMap { $0.data(of: "COMPANION_PIN_PHOTOS_CHOICE") }.map { $0["photos"] as? Bool } == [answer])
    }

    @Test func asksAgainWhenTheAppWasClosedAtTheQuestion() async throws {
        let rig = try withPin()
        await register(rig, photos: Self.open)
        rig.restart()
        #expect(rig.companion.phase == .setup(.photos))
        rig.companion.opened()
        await rig.companion.choose(photos: true)
        await rig.settle()
        #expect(rig.companion.phase == .running)
        // It was offline then, and says it with the next connection.
        await rig.answerSignIn(locked: false, photos: Self.open)
        #expect(rig.socket.data(of: "COMPANION_PIN_PHOTOS_CHOICE").first?["photos"] as? Bool == true)
        rig.restart()
        #expect(rig.companion.phase == .running)
    }

    /// Also when the app ends on the screen that says that there is no camera.
    @Test func checksTheLockAfterTheAppEndedInTheMiddleOfTheSetup() async throws {
        let rig = try withPin()
        rig.camera.access = .none
        await register(rig, photos: Self.open)
        await rig.companion.choose(photos: true)
        #expect(rig.companion.phase == .setup(.noCamera))
        rig.mode.answer = .refuse
        rig.restart()
        #expect(rig.companion.phase == .setup(.checkingLock))
        rig.companion.opened()
        await rig.settle()
        #expect(rig.mode.requests == [true])
        #expect(rig.companion.phase == .setup(.lockRefused))
        // Only until there is a result.
        rig.restart()
        #expect(rig.companion.phase == .running)
    }

    @Test func opensAnIpadThatStayedLockedWhenTheAppEndedDuringTheCheck() async {
        let rig = Rig()
        rig.preferences.isLockCheckDue = true
        rig.preferences.ownsLock = true
        rig.mode.isActive = true
        rig.restart()
        rig.companion.opened()
        await rig.settle()
        // Without any answer of the server.
        #expect(!rig.mode.isActive)
        #expect(rig.companion.phase == .running)
        #expect(!rig.companion.isLocked)
    }

    @Test func asksForTheCameraWhenThePersonGoesOnWithoutTheLock() async throws {
        let rig = try withPin()
        rig.camera.access = .undecided
        rig.mode.answer = .refuse
        await register(rig)
        await rig.answerSignIn(locked: false, photos: Rig.photos())
        #expect(rig.companion.phase == .setup(.lockRefused))
        #expect(rig.camera.questions == 0)
        rig.companion.continueWithoutLock()
        #expect(await rig.eventually { rig.camera.questions == 1 })
    }

    @Test func startsWithoutWhatAnEarlierRegistrationLeft() async throws {
        let rig = try withPin()
        rig.preferences.isOverridden = true
        rig.preferences.serverLocked = true
        rig.preferences.photoChoice = true
        rig.companion.load()
        await register(rig)
        #expect(!rig.companion.isOverridden)
        #expect(!rig.preferences.isOverridden)
        #expect(!rig.preferences.serverLocked)
        #expect(rig.preferences.photoChoice == nil)
    }

    @Test func goesOnWhenTheCameraIsRefused() async throws {
        let rig = try withPin()
        rig.camera.access = .undecided
        rig.camera.answer = .denied
        await register(rig, photos: Self.open)
        await rig.companion.choose(photos: true)
        #expect(rig.companion.phase == .setup(.cameraRefused))
        rig.companion.checkLock()
        await rig.settle()
        #expect(rig.companion.phase == .running)
    }

    @Test func saysThatThereIsNoCamera() async throws {
        let rig = try withPin()
        rig.camera.access = .none
        await register(rig, photos: Self.open)
        await rig.companion.choose(photos: true)
        #expect(rig.companion.phase == .setup(.noCamera))
        #expect(rig.camera.questions == 0)
        rig.companion.checkLock()
        await rig.settle()
        #expect(rig.companion.phase == .running)
    }

    @Test func dropsTheQuestionWhenAttraccessForbidsPhotosMeanwhile() async throws {
        let rig = try withPin()
        await register(rig, photos: Self.open)
        await rig.answerSignIn(locked: false, photos: Self.open)
        rig.socket.serverSends("COMPANION_PIN_PHOTOS_CHANGED", Rig.photos(allowed: false, chosen: nil))
        await rig.settle()
        #expect(rig.companion.phase == .running)
        #expect(rig.socket.data(of: "COMPANION_PIN_PHOTOS_CHOICE").isEmpty)
    }

    @Test func dropsTheQuestionWhenTheServerLocksTheIpad() async throws {
        let rig = try withPin()
        rig.camera.access = .undecided
        await register(rig, photos: Self.open)
        await rig.answerSignIn(locked: true, photos: Self.open)
        #expect(rig.companion.phase == .running)
        #expect(rig.companion.isLocked)
        #expect(rig.camera.questions == 0)
    }

    @Test func saysWhenIpadOSRefusesTheLockAndTriesAgain() async throws {
        let rig = try withPin()
        rig.mode.answer = .refuse
        await register(rig)
        #expect(rig.companion.phase == .setup(.lockRefused))
        await rig.answerSignIn(locked: false)
        #expect(rig.socket.data(of: "COMPANION_AUTHENTICATE").last?["canLock"] as? Bool == false)
        #expect(rig.companion.phase == .setup(.lockRefused))

        // A second look says that nothing changed.
        rig.companion.checkLock()
        await rig.settle()
        #expect(rig.companion.phase == .setup(.lockStillRefused))
        await rig.answerSignIn(locked: false)

        rig.mode.answer = .allow
        rig.companion.checkLock()
        await rig.settle()
        #expect(rig.companion.phase == .running)
        await rig.answerSignIn(locked: false)
        #expect(rig.socket.data(of: "COMPANION_AUTHENTICATE").last?["canLock"] as? Bool == true)
    }

    @Test func doesNotRegisterAtAServerThatDoesNotKnowIpads() async throws {
        let rig = try withPin()
        for platforms in [nil, ["linux", "darwin", "win32"]] {
            rig.info = .success(Rig.info(platforms: platforms))
            await rig.companion.register(at: "attraccess.test")
            #expect(rig.companion.phase == .setup(.server(.tooOld)))
        }
        #expect(rig.sockets.isEmpty)
    }

    @Test func saysWhatIsWrongWithTheServer() async throws {
        let rig = try withPin(registrationTimeout: .milliseconds(200))
        await rig.companion.register(at: "http://")
        #expect(rig.companion.phase == .setup(.server(.invalidAddress)))
        rig.info = .failure(URLError(.cannotConnectToHost))
        await rig.companion.register(at: "attraccess.test")
        #expect(rig.companion.phase == .setup(.server(.unreachable)))
        rig.info = .success(.init(status: 200, body: Data("<html>".utf8), url: Rig.server))
        await rig.companion.register(at: "attraccess.test")
        #expect(rig.companion.phase == .setup(.server(.notAttraccess)))
        #expect(rig.sockets.isEmpty)
        // The server is there but does not register anybody right now: it gives no answer.
        rig.info = .success(Rig.info(platforms: ["ipados"]))
        await rig.companion.register(at: "attraccess.test")
        #expect(await rig.eventually { rig.companion.phase == .setup(.server(.noAnswer)) })
        #expect(rig.socket.isClosed)
        #expect(rig.companion.registration == nil)
    }

    @Test func doesNotKeepARegistrationThatCouldNotBeSaved() async throws {
        let rig = try withPin()
        await rig.companion.register(at: "attraccess.test")
        await rig.settle()
        rig.socket.serverSends("COMPANION_REQUEST_AUTHENTICATION")
        await rig.settle()
        rig.secrets.isBroken = true
        rig.socket.serverSends("COMPANION_REGISTER_RESPONSE", ["id": 7, "token": "secret"])
        await rig.settle()
        #expect(rig.companion.phase == .setup(.server(.notSaved)))
    }

    @Test func goesWhereTheServerRedirectsTo() async throws {
        let rig = try withPin()
        rig.info = .success(Rig.info(platforms: ["ipados"], url: "https://attraccess.test/api/info"))
        await rig.companion.register(at: "attraccess.test")
        await rig.settle()
        #expect(rig.socket.url.absoluteString == "wss://attraccess.test/api/companion/websocket")
    }

    @Test func startsAnewAfterTheAppWasDeleted() {
        let rig = Rig()
        try? FileManager.default.removeItem(at: rig.openedMark)
        rig.restart()
        #expect(rig.companion.phase == .setup(.pin))
        #expect(rig.secrets.stored.isEmpty)
        #expect(rig.preferences.hasBeenOpened)
    }

    @Test func removesWhatAnInstalledAppCannotRead() {
        let rig = Rig()
        rig.secrets.stored[.registration] = Data("old".utf8)
        rig.restart()
        #expect(rig.companion.phase == .unreadable)
        try? FileManager.default.removeItem(at: rig.openedMark)
        rig.restart()
        #expect(rig.companion.phase == .setup(.pin))
        #expect(rig.secrets.stored.isEmpty)
    }

    /// iPadOS may start the app after a restart before anybody entered the code of the iPad.
    @Test(arguments: [true, false])
    func removesNothingBeforeTheIpadWasUnlocked(isMarkThere: Bool) async {
        let rig = Rig()
        rig.preferences.serverLocked = true
        rig.preferences.isOverridden = true
        if !isMarkThere { try? FileManager.default.removeItem(at: rig.openedMark) }
        rig.secrets.isUnreadable = true
        rig.restart()
        #expect(rig.companion.phase == .unreadable)
        #expect(rig.secrets.stored.count == 2)

        // Opening the app is enough, nobody has to press "Try again".
        rig.secrets.isUnreadable = false
        rig.preferences.isOverridden = false
        rig.companion.opened()
        await rig.settle()
        #expect(rig.companion.phase == (isMarkThere ? .running : .setup(.pin)))
        #expect(!rig.companion.isOverridden)
        #expect(rig.companion.isLocked == isMarkThere)
    }

    @Test func forgetsAnAttemptWhoseAppWasClosed() async throws {
        let rig = try withPin()
        var isFirst = true
        rig.beforeInfo = {
            guard isFirst else { return }
            isFirst = false
            // Closed and opened again while the server was asked, and connected once more.
            rig.companion.closed()
            #expect(rig.companion.phase == .setup(.server(.noAnswer)))
            rig.companion.opened()
            await rig.companion.register(at: "attraccess.test")
        }
        await rig.companion.register(at: "attraccess.test")
        await rig.settle()
        // Two connections would register the iPad twice.
        #expect(rig.sockets.count == 1)
        #expect(!rig.socket.isClosed)
        #expect(rig.companion.phase == .setup(.registering))
    }

    @Test func goesOnWithoutTheLockUntilTheServerLocksIt() async throws {
        let rig = try withPin()
        rig.mode.answer = .refuse
        await register(rig)
        await rig.answerSignIn(locked: false)
        rig.mode.answer = .allow
        await rig.command(true, "a")
        // Set up meanwhile: the page is there without anybody pressing anything.
        #expect(rig.companion.phase == .running)
        #expect(rig.companion.isLocked)
    }

    @Test func goesOnWithoutTheLockWhenThePersonWantsTo() async throws {
        let rig = try withPin()
        rig.mode.answer = .refuse
        await register(rig)
        rig.companion.continueWithoutLock()
        #expect(rig.companion.phase == .running)
        #expect(rig.companion.canLock == false)
    }

    @Test func refusesAPinThatIsTooShort() throws {
        let rig = Rig(registered: false)
        #expect(throws: PinTooShort.self) { try rig.companion.choosePin("123") }
        #expect(rig.companion.phase == .setup(.pin))
        #expect(rig.secrets.stored.isEmpty)
    }

    @Test(arguments: [
        ("localhost:3000", "http://localhost:3000"),
        (" 10.0.0.5 ", "http://10.0.0.5"),
        ("https://attraccess.example.com//", "https://attraccess.example.com"),
        ("HTTP://Host/path/", "HTTP://Host/path"),
    ])
    func readsAddressesLikeTheAppForPCs(typed: String, meant: String) {
        #expect(ServerAddress.normalize(typed)?.absoluteString == meant)
    }

    @Test(arguments: ["", "http://", "not an address"])
    func refusesWhatIsNoAddress(typed: String) {
        #expect(ServerAddress.normalize(typed) == nil)
    }
}
