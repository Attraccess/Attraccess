@testable import AttraccessCompanion
import Foundation
import Testing

@MainActor
@Suite struct PinJournalTests {
    private let folder = URL.temporaryDirectory.appending(path: "journal-\(UUID())")
    private let registration = Registration(server: Rig.server, deviceID: 7, token: "secret")

    private func journal(now: Int = 0) -> PinJournal {
        let journal = PinJournal(folder: folder)
        journal.open(for: registration, now: now)
        return journal
    }

    private func wrongPin(at time: Int = 0, photos: Bool = false) -> PinEvent {
        PinEvent(
            kind: .entered, succeeded: false, happenedAt: time, wrongTries: 1,
            cameras: photos ? CameraPosition.allCases.map { .init(camera: $0) } : nil
        )
    }

    @Test func keepsWhatItHasWhenTheAppStartsAgain() {
        let first = journal()
        let event = wrongPin(photos: true)
        first.record(event)
        first.finish(event.id, .front, with: .success(Data("front".utf8)))

        let second = journal()
        #expect(second.events == [event])
        #expect(second.photos.map(\.state) == [.taken, .missing(.appClosed)])
        #expect(second.data(of: second.photos[0]) == Data("front".utf8))
    }

    @Test func givesWhatIsLeftToNoOtherServerOrDevice() {
        for other in [
            Registration(server: URL(string: "http://other.test")!, deviceID: 7, token: "secret"),
            Registration(server: Rig.server, deviceID: 8, token: "secret"),
        ] {
            journal().record(wrongPin(photos: true))
            let next = PinJournal(folder: folder)
            next.open(for: other, now: 0)
            #expect(next.events.isEmpty)
            #expect(next.photos.isEmpty)
            #expect(journal().events.isEmpty)
        }
    }

    @Test func givesUpTheOldestWrongPinsFirstAndSaysHowMany() {
        let journal = journal()
        let changed = PinEvent(kind: .changed, happenedAt: 0)
        journal.record(changed)
        for time in 1 ... PinJournal.maxEvents + 1 { journal.record(wrongPin(at: time)) }
        #expect(journal.events.count == PinJournal.maxEvents)
        #expect(journal.events[0] == changed)
        #expect(journal.events[1].happenedAt == 3)
        #expect(journal.events[1].lost == 2)
    }

    @Test func givesUpOtherEventsWhenThereIsNoWrongPinAndNeverTheOneBeingSent() {
        let journal = journal()
        for time in 0 ..< PinJournal.maxEvents { journal.record(PinEvent(kind: .opened, happenedAt: time)) }
        journal.sending = journal.events[0].id
        journal.record(PinEvent(kind: .opened, happenedAt: 1000))
        #expect(journal.events.map(\.happenedAt).prefix(2) == [0, 2])
        #expect(journal.events[1].lost == 1)
    }

    @Test func allowsTwentyTriesWithPhotosPerHour() {
        let journal = journal()
        for time in 0 ..< PinJournal.maxTriesWithPhotos {
            #expect(journal.hasRoomForPhotos(now: time))
            let event = wrongPin(at: time, photos: true)
            journal.record(event)
            // Sent at once: only the hour counts.
            journal.remove(event: event.id, keepsPhotos: false)
        }
        #expect(!journal.hasRoomForPhotos(now: 100))
        #expect(!PinJournalTests.reopened(folder, registration).hasRoomForPhotos(now: 100))
        #expect(journal.hasRoomForPhotos(now: PinJournal.hour + 100))
    }

    private static func reopened(_ folder: URL, _ registration: Registration) -> PinJournal {
        let journal = PinJournal(folder: folder)
        journal.open(for: registration, now: 100)
        return journal
    }

    @Test func letsAtMostTwentyTriesWithPhotosWaitForSevenDays() {
        let journal = journal()
        let step = PinJournal.hour
        for index in 0 ..< PinJournal.maxTriesWithPhotos { journal.record(wrongPin(at: index * step, photos: true)) }
        #expect(!journal.hasRoomForPhotos(now: 100 * step))
        journal.dropOldPhotos(now: PinJournal.maxPhotoAge + step)
        #expect(journal.photos.count == 2 * (PinJournal.maxTriesWithPhotos - 1))
        // Its entry is still sent.
        #expect(journal.events.count == PinJournal.maxTriesWithPhotos)
        #expect(journal.hasRoomForPhotos(now: 100 * step))
    }

    @Test func leavesNoFileBehind() throws {
        let journal = journal()
        let event = wrongPin(photos: true)
        journal.record(event)
        journal.finish(event.id, .front, with: .success(Data("front".utf8)))
        journal.finish(event.id, .back, with: .success(Data("back".utf8)))
        #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path).count == 3)
        #expect(try folder.resourceValues(forKeys: [.isExcludedFromBackupKey]).isExcludedFromBackup == true)
        journal.remove(event: event.id, keepsPhotos: true)
        journal.remove(journal.photos[0])
        #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path).count == 2)
        // The photo comes too late: nobody waits for it any more.
        journal.finish(event.id, .front, with: .success(Data("front".utf8)))
        #expect(try FileManager.default.contentsOfDirectory(atPath: folder.path).count == 2)
        journal.forget()
        #expect(!FileManager.default.fileExists(atPath: folder.path))
    }

    @Test func saysThatSomethingIsMissingWhenTheFileIsBroken() throws {
        journal().record(wrongPin())
        let file = folder.appending(path: "journal.json")
        try Data("{".utf8).write(to: file)
        #expect(journal().events.isEmpty)
        let again = journal()
        again.record(wrongPin())
        #expect(again.events[0].lost == 1)
    }

    @Test func deletesNothingWhileTheFileCannotBeRead() throws {
        journal().record(wrongPin(at: 1))
        let file = folder.appending(path: "journal.json")
        let content = try Data(contentsOf: file)
        // Reading a folder fails like reading a file that is still locked.
        try FileManager.default.removeItem(at: file)
        try FileManager.default.createDirectory(at: file, withIntermediateDirectories: true)
        let journal = journal()
        #expect(FileManager.default.fileExists(atPath: file.path))
        journal.record(wrongPin(at: 2))
        try FileManager.default.removeItem(at: file)
        try content.write(to: file)
        journal.record(wrongPin(at: 3))
        #expect(journal.events.map(\.happenedAt) == [1, 3])
        #expect(journal.events[1].lost == 1)
    }

    @Test func recordsNothingWithoutARegistration() {
        let journal = PinJournal(folder: folder)
        journal.record(wrongPin())
        #expect(journal.events.isEmpty)
        #expect(!FileManager.default.fileExists(atPath: folder.path))
    }
}
