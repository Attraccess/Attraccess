@testable import AttraccessCompanion
import Foundation
import Testing

@MainActor
@Suite struct PinAuditTests {
    /// Signed in, with photos switched on.
    private func ready(locked: Bool = false, photos: [String: Any] = Rig.photos()) async -> Rig {
        let rig = Rig()
        await rig.signIn(locked: locked, photos: photos)
        return rig
    }

    /// Sends everything there is.
    private func deliverAll(_ rig: Rig, photos: Bool = false) async {
        for _ in 0 ..< 20 where rig.companion.audit.unsentEvents > 0 { await rig.answerEvent(photos: photos) }
    }

    @Test func tellsTheServerOneEventPerAction() async throws {
        let rig = await ready(locked: true, photos: Rig.photos(chosen: false))
        #expect(!rig.companion.accepts(pin: "0000"))
        // Nobody looks at what is typed during the pause.
        #expect(!rig.companion.accepts(pin: "1111"))
        rig.now += .seconds(1)
        #expect(rig.companion.accepts(pin: "1234"))
        rig.companion.override()
        await rig.settle()
        rig.companion.endOverride()
        try rig.companion.choosePin("5678")
        await rig.settle()
        await rig.answerSignIn(locked: true, photos: Rig.photos(chosen: false))
        await deliverAll(rig)

        // The connection was replaced in between, and the event that was on its way is sent again with the same ID.
        var seen = Set<String>()
        let events = rig.events.filter { seen.insert($0["id"] as! String).inserted }
        #expect(events.map { $0["kind"] as? String } == [
            "pin_entered", "pin_entered", "pin_opened", "pin_handed_back", "pin_changed",
        ])
        #expect(events.map { $0["succeeded"] as? Bool } == [false, true, true, true, true])
        #expect(events[0]["wrongTries"] as? Int == 1)
        #expect(events[0]["cameras"] == nil)
        #expect(events[0]["happenedAt"] as? Int == 1_800_000_000_000)
        #expect(rig.camera.starts == 0)
    }

    @Test func neverSaysAnythingAboutThePin() async throws {
        let rig = await ready()
        try rig.companion.choosePin("73519")
        #expect(!rig.companion.accepts(pin: "86420"))
        rig.now += .seconds(1)
        #expect(rig.companion.accepts(pin: "73519"))
        await rig.settle()
        let hash = String(decoding: rig.secrets.stored[.pin]!, as: UTF8.self)
        let stored = rig.stored
        await deliverAll(rig)
        let sent = rig.sockets.flatMap(\.sent).description
        for text in [stored, sent] {
            #expect(!text.contains("73519"))
            #expect(!text.contains("86420"))
            #expect(!text.contains(hash))
            #expect(!text.contains("secret") || text == sent)
        }
        #expect(rig.events.allSatisfy { Set($0.keys).isSubset(of: [
            "id", "kind", "succeeded", "happenedAt", "sentAt", "wrongTries", "cameras", "lost",
        ]) })
    }

    @Test func saysWhenTheIpadStayedLocked() async {
        let rig = await ready(locked: true)
        rig.mode.answer = .refuse
        rig.companion.override()
        await rig.settle()
        #expect(rig.events.last?["kind"] as? String == "pin_opened")
        #expect(rig.events.last?["succeeded"] as? Bool == false)
    }

    @Test func keepsEventsUntilTheServerHasThem() async {
        let rig = Rig()
        rig.companion.opened()
        #expect(rig.companion.accepts(pin: "1234"))
        rig.date += 3600
        rig.companion.override()
        await rig.settle()
        rig.companion.closed()
        rig.restart()
        #expect(rig.companion.audit.unsentEvents == 2)

        await rig.signIn(locked: false)
        let first = rig.events[0]
        #expect(first["happenedAt"] as? Int == 1_800_000_000_000)
        #expect(first["sentAt"] as? Int == 1_800_003_600_000)
        // The connection breaks before the answer: sent again, and still the same event.
        rig.companion.closed()
        await rig.signIn(locked: false)
        #expect(rig.events.last?["id"] as? String == first["id"] as? String)
        await rig.answerEvent("ignored")
        #expect(rig.events.last?["kind"] as? String == "pin_opened")
        await rig.answerEvent()
        #expect(rig.companion.audit.unsentEvents == 0)
    }

    @Test func waitsWhenTheServerHasNoTimeUntilSomethingHappens() async {
        let rig = await ready()
        #expect(rig.companion.accepts(pin: "1234"))
        await rig.settle()
        await rig.answerEvent("later")
        #expect(rig.events.count == 1)
        #expect(rig.companion.audit.unsentEvents == 1)
        rig.companion.override()
        await rig.settle()
        #expect(rig.kinds == ["pin_entered", "pin_entered"])
    }

    @Test func sendsNothingToAServerThatDoesNotKnowTheEvents() async {
        let rig = Rig()
        rig.companion.opened()
        await rig.settle()
        rig.socket.serverSends("COMPANION_REQUEST_AUTHENTICATION")
        await rig.answerSignIn(locked: false, understands: false)
        #expect(rig.companion.accepts(pin: "1234"))
        await rig.settle()
        #expect(rig.events.isEmpty)
        #expect(rig.companion.audit.unsentEvents == 1)
    }

    @Test func answersALockCommandWhileManyEventsWait() async {
        let rig = Rig()
        rig.auditTiming.pause = .seconds(3600)
        rig.restart()
        for _ in 0 ..< PinJournal.maxEvents { rig.companion.audit.record(.entered) }
        await rig.signIn(locked: false)
        await rig.answerEvent()
        await rig.command(true, "a")
        #expect(rig.socket.results.last == "a locked")
        // One after the other, with a pause.
        #expect(rig.events.count == 1)
    }

    @Test func takesBothPhotosAndBringsThem() async {
        let rig = await ready()
        #expect(rig.companion.audit.showsNotice)
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.camera.starts == 1)
        #expect(!rig.camera.isOn)
        let event = rig.events[0]
        #expect((event["cameras"] as? [[String: String]]) == [["camera": "front"], ["camera": "back"]])
        // The photo waits for its entry.
        #expect(rig.socket.data(of: "COMPANION_PIN_PHOTO").isEmpty)
        await rig.answerEvent(photos: true)
        await rig.answerPhoto()
        await rig.answerPhoto("done")
        #expect(rig.socket.data(of: "COMPANION_PIN_PHOTO").map { $0["camera"] as? String } == ["front", "back"])
        #expect(rig.uploads.map(\.data) == [Data("front".utf8)])
        let request = rig.uploads[0].request
        #expect(request.url?.absoluteString == "http://attraccess.test:3000/api/companion/pin-photos")
        #expect(request.value(forHTTPHeaderField: "X-Upload-Token") == "one-photo")
        #expect(rig.companion.audit.unsentPhotos == 0)
    }

    @Test(arguments: 0 ..< 4)
    func neverStartsTheCameraWhenPhotosAreOff(reason: Int) async {
        let rig = await ready(photos: [
            Rig.photos(allowed: false), Rig.photos(recorded: false), Rig.photos(chosen: false), Rig.photos(chosen: nil),
        ][reason])
        #expect(!rig.companion.audit.showsNotice)
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.camera.starts == 0)
        #expect(rig.events.count == 1)
    }

    @Test func followsTheServerAtOnceAndRemembersItOffline() async {
        let rig = await ready(photos: Rig.photos(chosen: false))
        rig.socket.serverSends("COMPANION_PIN_PHOTOS_CHANGED", Rig.photos(notice: false))
        await rig.settle()
        #expect(rig.companion.audit.takesPhotos)
        #expect(!rig.companion.audit.showsNotice)
        rig.restart()
        #expect(rig.companion.audit.takesPhotos)
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.camera.starts == 1)
        #expect(rig.companion.audit.unsentPhotos == 2)
    }

    @Test(arguments: [
        (CameraAccess.none, "no_camera"), (.denied, "no_permission"), (.undecided, "no_permission"),
    ])
    func saysWhyThereIsNoPhotoWithoutStartingTheCamera(access: CameraAccess, reason: String) async {
        let rig = await ready(locked: true)
        rig.camera.access = access
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.camera.starts == 0)
        #expect(rig.camera.questions == 0)
        #expect((rig.events[0]["cameras"] as? [[String: String]])?.map { $0["problem"] } == [reason, reason])
    }

    @Test func keepsTheOnePhotoOfACameraThatWorks() async {
        let rig = await ready()
        rig.camera.results[.front] = .failure(.inUse)
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        await rig.answerEvent(photos: true)
        #expect(rig.socket.data(of: "COMPANION_PIN_PHOTO").last?["problem"] as? String == "in_use")
        await rig.answerPhoto("done")
        await rig.answerPhoto()
        #expect(rig.uploads.map(\.data) == [Data("back".utf8)])
    }

    @Test func givesUpACameraThatIsTooSlow() async {
        let rig = Rig()
        rig.auditTiming.capture = .seconds(1)
        rig.restart()
        await rig.signIn(locked: false, photos: Rig.photos())
        rig.camera.results = [:]
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.camera.starts == 1)
        // The entry does not wait for the photos.
        #expect(rig.events.count == 1)
        #expect(await rig.eventually { !rig.camera.isOn })
        rig.camera.done?(.front, .success(Data("late".utf8)))
        await rig.answerEvent(photos: true)
        #expect(rig.socket.data(of: "COMPANION_PIN_PHOTO").last?["problem"] as? String == "too_slow")
        #expect(rig.uploads.isEmpty)
    }

    @Test func givesEveryTryItsOwnPhotos() async {
        let rig = await ready()
        rig.camera.results = [:]
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        rig.now += .seconds(1)
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.camera.starts == 1)
        await rig.answerEvent(photos: true)
        #expect((rig.events[1]["cameras"] as? [[String: String]])?.first?["problem"] == "still_capturing")
        #expect(rig.events[1]["wrongTries"] as? Int == 2)
    }

    @Test func turnsTheCameraOffWithTheApp() async {
        let rig = await ready()
        rig.camera.results = [:]
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        rig.companion.closed()
        #expect(!rig.camera.isOn)
        await rig.signIn(locked: false, photos: Rig.photos())
        await rig.answerEvent(photos: true)
        #expect(rig.socket.data(of: "COMPANION_PIN_PHOTO").last?["problem"] as? String == "app_closed")
    }

    @Test(arguments: [(410, 0, 1), (500, 1, 1), (400, 0, 1)])
    func handlesAnUploadTheServerDoesNotTake(status: Int, left: Int, uploads: Int) async {
        let rig = await ready()
        rig.uploadStatus = status
        rig.camera.results[.back] = .failure(.failed)
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        await rig.answerEvent(photos: true)
        await rig.answerPhoto()
        #expect(rig.uploads.count == uploads)
        #expect(rig.companion.audit.unsentPhotos == left)
    }

    /// iPadOS could not show the question on a locked iPad, or somebody who must not answer it would.
    @Test func asksForTheCameraOnlyWhileTheIpadIsOpen() async {
        let rig = Rig()
        rig.camera.access = .undecided
        rig.restart()
        await rig.signIn(locked: true, photos: Rig.photos(chosen: false))
        rig.socket.serverSends("COMPANION_PIN_PHOTOS_CHANGED", Rig.photos())
        await rig.settle()
        #expect(rig.camera.questions == 0)
        await rig.command(false, "b")
        #expect(await rig.eventually { rig.camera.questions == 1 })
        await rig.settle()
        #expect(rig.socket.data(of: "COMPANION_CAMERA_ACCESS").last?["access"] as? String == "allowed")
    }

    @Test func doesNotAskForTheCameraWhileTheServerLocksTheIpad() async {
        let rig = Rig()
        rig.camera.access = .undecided
        rig.mode.answer = .silent
        rig.preferences.photoSettings = PinPhotoSettings(allowed: true, recorded: true, chosen: true, notice: true)
        rig.restart()
        rig.companion.opened()
        // It was open before; the server says next that it is locked now.
        for _ in 0 ..< 50 { await Task.yield() }
        #expect(rig.camera.questions == 0)
        rig.socket.serverSends("COMPANION_REQUEST_AUTHENTICATION")
        rig.socket.serverSends("COMPANION_AUTHENTICATED", [
            "deviceId": 7, "name": "Laser iPad", "resources": [], "locked": true, "commandId": "a",
            "pinEvents": true, "pinPhotos": Rig.photos(),
        ])
        #expect(await rig.eventually { rig.mode.requests.last == true })
        for _ in 0 ..< 50 { await Task.yield() }
        #expect(rig.camera.questions == 0)
        rig.mode.answerLate()
        await rig.settle()
        #expect(rig.companion.isLocked)
        #expect(rig.camera.questions == 0)
    }

    @Test func tellsTheServerWhenTheCameraWasForbiddenMeanwhile() async {
        let rig = await ready()
        rig.camera.access = .denied
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.socket.data(of: "COMPANION_CAMERA_ACCESS").last?["access"] as? String == "denied")
        rig.companion.closed()
        rig.camera.access = .allowed
        rig.companion.opened()
        #expect(rig.companion.audit.access == .allowed)
    }

    @Test func knowsAfterTheFirstUnlockThatItTakesPhotos() async {
        let rig = Rig()
        rig.secrets.isUnreadable = true
        rig.restart()
        #expect(!rig.companion.audit.takesPhotos)
        rig.preferences.photoSettings = PinPhotoSettings(allowed: true, recorded: true, chosen: true, notice: true)
        rig.secrets.isUnreadable = false
        rig.companion.opened()
        #expect(rig.companion.audit.takesPhotos)
    }

    @Test func givesTheCameraBackToThePageOnlyOnceItIsFree() async {
        let rig = await ready()
        var switched: [Bool] = []
        rig.companion.page.switchCamera = {
            switched.append($0)
            return true
        }
        rig.camera.stopsLate = true
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(switched == [false])
        rig.camera.stopped?()
        await rig.settle()
        #expect(switched == [false, true])
    }

    @Test func givesTheCameraBackWhenThePageLetGoOfItTooLate() async {
        let rig = await ready()
        var switched: [Bool] = []
        var letGo: CheckedContinuation<Void, Never>?
        rig.companion.page.switchCamera = { isOn in
            switched.append(isOn)
            if !isOn { await withCheckedContinuation { letGo = $0 } }
            return true
        }
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        rig.companion.closed()
        #expect(switched == [false])
        letGo?.resume()
        await rig.settle()
        #expect(switched == [false, true])
        #expect(rig.camera.starts == 0)
    }

    @Test func deletesPhotosThatAreTooOldAlsoWithoutAConnection() async {
        let rig = Rig()
        rig.auditTiming.tidyEvery = .milliseconds(20)
        rig.preferences.photoSettings = PinPhotoSettings(allowed: true, recorded: true, chosen: true, notice: true)
        rig.restart()
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.companion.audit.unsentPhotos == 2)
        rig.date += 8 * 24 * 3600
        #expect(await rig.eventually { rig.companion.audit.unsentPhotos == 0 })
        #expect(rig.companion.audit.unsentEvents == 1)
    }

    @Test func deletesPhotosWhenTheServerDoesNotKnowTheIpadAnyMore() async {
        let rig = await ready()
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        #expect(rig.companion.audit.unsentPhotos == 2)
        rig.socket.serverSends("COMPANION_UNAUTHORIZED")
        await rig.settle()
        #expect(rig.companion.audit.unsentPhotos == 0)
        #expect((try? FileManager.default.contentsOfDirectory(atPath: rig.journalFolder.path)) == ["journal.json"])
    }

    @Test func doesNotLetOnePhotoHoldUpTheOthers() async {
        let rig = Rig()
        rig.auditTiming.later = .milliseconds(10)
        rig.restart()
        await rig.signIn(locked: false, photos: Rig.photos())
        rig.uploadStatus = 500
        #expect(!rig.companion.accepts(pin: "0000"))
        await rig.settle()
        await rig.answerEvent(photos: true)
        await rig.answerPhoto()
        let offers = { rig.socket.data(of: "COMPANION_PIN_PHOTO").map { $0["camera"] as? String } }
        #expect(await rig.eventually { offers() == ["front", "back"] })
        rig.uploadStatus = 204
        await rig.answerPhoto()
        #expect(await rig.eventually { offers() == ["front", "back", "front"] })
        await rig.answerPhoto()
        #expect(rig.companion.audit.unsentPhotos == 0)
    }

    @Test func sendsWhatIsLeftBeforeItIsSetUpAgain() async throws {
        let rig = await ready()
        #expect(rig.companion.accepts(pin: "1234"))
        async let forgotten: Void = rig.companion.forgetRegistration()
        #expect(await rig.eventually { rig.companion.audit.unsentEvents == 2 })
        await rig.answerEvent()
        #expect(rig.kinds == ["pin_entered", "set_up_again"])
        await rig.answerEvent()
        try await forgotten
        #expect(rig.companion.phase == .setup(.server(nil)))
        #expect(!FileManager.default.fileExists(atPath: rig.journalFolder.path))
    }

    @Test func doesNotWaitWithoutAConnectionWhenItIsSetUpAgain() async throws {
        let rig = Rig()
        #expect(rig.companion.accepts(pin: "1234"))
        #expect(rig.companion.audit.unsentEvents == 1)
        let start = ContinuousClock.now
        try await rig.companion.forgetRegistration()
        #expect(.now - start < .seconds(2))
        #expect(rig.companion.audit.unsentEvents == 0)
        #expect(!FileManager.default.fileExists(atPath: rig.journalFolder.path))
    }
}
