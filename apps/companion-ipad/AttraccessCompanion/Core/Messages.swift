import Foundation

/// The Companion protocol, as far as an iPad speaks it. The server describes it in `companion.types.ts`.
enum ServerEvent: Equatable {
    case requestAuthentication
    case registered(id: Int, token: String)
    case authenticated(Welcome)
    case lock(commandID: String)
    case unlock(commandID: String)
    case renamed(String)
    case autoLogoffChanged(Int)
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
    }

    /// Nil for what this app does not know: a newer server may send more.
    init?(frame: Data) {
        struct Envelope: Decodable { let event: String }
        struct Content<T: Decodable>: Decodable { let data: T }
        struct Registered: Decodable { let id: Int, token: String }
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
            self = .registered(id: answer.id, token: answer.token)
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
    case authenticate(id: Int, token: String, appVersion: String, canLock: Bool?)
    case commandResult(commandID: String, CommandResult)

    var frame: String {
        let (event, data): (String, [String: Any]) = switch self {
        case .register:
            ("COMPANION_REGISTER", ["platform": Self.platform])
        case let .authenticate(id, token, appVersion, canLock):
            (
                "COMPANION_AUTHENTICATE",
                ["id": id, "token": token, "platform": Self.platform, "arch": "arm64", "appVersion": appVersion]
                    .merging(canLock.map { ["canLock": $0] } ?? [:]) { first, _ in first }
            )
        case let .commandResult(commandID, result):
            ("COMPANION_COMMAND_RESULT", ["commandId": commandID].merging(result.fields) { first, _ in first })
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
