import Foundation

/// The Companion protocol, as far as an iPad speaks it. The server describes it in `companion.types.ts`.
enum ServerEvent: Equatable {
    case requestAuthentication
    /// `photos` is missing when the server could not say.
    case registered(id: Int, token: String, photos: PinPhotoSettings?)
    case authenticated(Welcome)
    case lock(commandID: String)
    case unlock(commandID: String)
    case renamed(String)
    case autoLogoffChanged(Int)
    case pinEventAnswer(PinEventAnswer)
    case pinPhotoAnswer(PinPhotoAnswer)
    case pinPhotosChanged(PinPhotoSettings)
    case unauthorized

    struct Welcome: Equatable, Decodable {
        struct Resource: Equatable, Decodable {
            let id: Int
        }

        let deviceId: Int
        var name: String
        let resources: [Resource]
        let locked: Bool
        let commandId: String?
        var autoLogoffSeconds: Int?
        /// The server takes events about the PIN.
        var pinEvents: Bool?
        var pinPhotos: PinPhotoSettings?
    }

    /// `recorded` and `ignored`: forget the event. `later`: send it again.
    struct PinEventAnswer: Equatable, Decodable {
        let id: UUID
        let status: String
        /// The server waits for photos of this event.
        let photos: Bool
    }

    /// `upload`: send the photo now, with the token. `done`: forget it. `later`: ask again.
    struct PinPhotoAnswer: Equatable, Decodable {
        let eventId: UUID
        let camera: String
        let status: String
        var token: String?
    }

    /// Nil for what this app does not know: a newer server may send more.
    init?(frame: Data) {
        struct Envelope: Decodable { let event: String }
        struct Content<T: Decodable>: Decodable { let data: T }
        struct Registered: Decodable { let id: Int, token: String, pinPhotos: PinPhotoSettings? }
        struct Command: Decodable { let commandId: String }
        struct Renamed: Decodable { let deviceName: String }
        struct AutoLogoff: Decodable { let autoLogoffSeconds: Int }

        func content<T: Decodable>(_: T.Type) -> T? {
            (try? JSONDecoder().decode(Content<T>.self, from: frame))?.data
        }

        guard let event = try? JSONDecoder().decode(Envelope.self, from: frame).event else { return nil }
        switch event {
        case "COMPANION_REQUEST_AUTHENTICATION":
            self = .requestAuthentication
        case "COMPANION_REGISTER_RESPONSE":
            guard let answer = content(Registered.self) else { return nil }
            self = .registered(id: answer.id, token: answer.token, photos: answer.pinPhotos)
        case "COMPANION_AUTHENTICATED":
            guard let welcome = content(Welcome.self) else { return nil }
            self = .authenticated(welcome)
        case "COMPANION_LOCK_PC":
            guard let command = content(Command.self) else { return nil }
            self = .lock(commandID: command.commandId)
        case "COMPANION_UNLOCK_PC":
            guard let command = content(Command.self) else { return nil }
            self = .unlock(commandID: command.commandId)
        case "COMPANION_DEVICE_RENAMED":
            guard let news = content(Renamed.self) else { return nil }
            self = .renamed(news.deviceName)
        case "COMPANION_AUTO_LOGOFF_CHANGED":
            guard let news = content(AutoLogoff.self) else { return nil }
            self = .autoLogoffChanged(news.autoLogoffSeconds)
        case "COMPANION_PIN_EVENT_ANSWER":
            guard let answer = content(PinEventAnswer.self) else { return nil }
            self = .pinEventAnswer(answer)
        case "COMPANION_PIN_PHOTO_ANSWER":
            guard let answer = content(PinPhotoAnswer.self) else { return nil }
            self = .pinPhotoAnswer(answer)
        case "COMPANION_PIN_PHOTOS_CHANGED":
            guard let settings = content(PinPhotoSettings.self) else { return nil }
            self = .pinPhotosChanged(settings)
        case "COMPANION_UNAUTHORIZED":
            self = .unauthorized
        default:
            return nil
        }
    }
}

enum ClientEvent: Equatable {
    static let platform = "ipados"

    case register
    case authenticate(id: Int, token: String, appVersion: String, canLock: Bool?, camera: CameraAccess)
    case commandResult(commandID: String, CommandResult)
    /// `sentAt` is what the clock of the iPad says now: the server corrects the time of the event with it.
    case pinEvent(PinEvent, sentAt: Int)
    /// Asks whether the photo may be sent, or says why there is none.
    case pinPhoto(event: UUID, camera: CameraPosition, problem: PhotoProblem?)
    case photosChoice(Bool)
    case cameraAccess(CameraAccess)

    var frame: String {
        let (event, data): (String, [String: Any]) = switch self {
        case .register:
            ("COMPANION_REGISTER", ["platform": Self.platform])
        case let .authenticate(id, token, appVersion, canLock, camera):
            (
                "COMPANION_AUTHENTICATE",
                [
                    "id": id, "token": token, "platform": Self.platform, "arch": "arm64", "appVersion": appVersion,
                    "cameraAccess": camera.rawValue,
                ].merging(canLock.map { ["canLock": $0] } ?? [:]) { first, _ in first }
            )
        case let .commandResult(commandID, result):
            ("COMPANION_COMMAND_RESULT", ["commandId": commandID].merging(result.fields) { first, _ in first })
        case let .pinEvent(event, sentAt):
            ("COMPANION_PIN_EVENT", event.fields.merging(["sentAt": sentAt]) { first, _ in first })
        case let .pinPhoto(event, camera, problem):
            (
                "COMPANION_PIN_PHOTO",
                ["eventId": event.uuidString, "camera": camera.rawValue]
                    .merging(problem.map { ["problem": $0.rawValue] } ?? [:]) { first, _ in first }
            )
        case let .photosChoice(photos):
            ("COMPANION_PIN_PHOTOS_CHOICE", ["photos": photos])
        case let .cameraAccess(access):
            ("COMPANION_CAMERA_ACCESS", ["access": access.rawValue])
        }
        // Only texts, numbers and booleans: this cannot fail.
        let json = (try? JSONSerialization.data(withJSONObject: ["event": event, "data": data])) ?? Data()
        return String(decoding: json, as: UTF8.self)
    }
}

/// What became of a lock or unlock command.
enum CommandResult: Equatable {
    case locked, unlocked
    /// iPadOS did not do it.
    case notPermitted
    /// Somebody opened the iPad with the PIN, and that goes before the server.
    case overridden

    var fields: [String: String] {
        switch self {
        case .locked: ["result": "locked"]
        case .unlocked: ["result": "unlocked"]
        case .notPermitted: ["result": "refused", "reason": "not_permitted"]
        case .overridden: ["result": "refused", "reason": "override"]
        }
    }
}

private extension PinEvent {
    var fields: [String: Any] {
        var fields: [String: Any] = [
            "id": id.uuidString, "kind": kind.rawValue, "succeeded": succeeded, "happenedAt": happenedAt,
        ]
        fields["wrongTries"] = wrongTries
        fields["lost"] = lost
        fields["cameras"] = cameras?.map { camera in
            ["camera": camera.camera.rawValue].merging(camera.problem.map { ["problem": $0.rawValue] } ?? [:]) { first, _ in first }
        }
        return fields
    }
}
