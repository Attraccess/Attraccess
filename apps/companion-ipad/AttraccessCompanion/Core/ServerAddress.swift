import Foundation

/// The address of an Attraccess server as people type it.
enum ServerAddress {
    /// Like the Companion for PCs: an address without a scheme gets `http://`, which a server in a local network speaks.
    static func normalize(_ input: String) -> URL? {
        var text = input.trimmingCharacters(in: .whitespacesAndNewlines)
        if text.range(of: "^https?://", options: [.regularExpression, .caseInsensitive]) == nil { text = "http://" + text }
        while text.hasSuffix("/") { text.removeLast() }
        guard let url = URL(string: text), let host = url.host(), !host.isEmpty else { return nil }
        return url
    }

    static func webSocket(of server: URL) -> URL? {
        var parts = URLComponents(url: server, resolvingAgainstBaseURL: false)
        parts?.scheme = server.scheme?.lowercased() == "https" ? "wss" : "ws"
        return parts?.url?.appending(path: "api/companion/websocket")
    }

    /// The page the iPad shows: the resource, or the choice when it stands for several or none.
    static func kiosk(of server: URL, deviceID: Int, resourceIDs: [Int], autoLogoffSeconds: Int) -> URL {
        let timeout = URLQueryItem(name: "autoLogoff", value: String(autoLogoffSeconds))
        if resourceIDs.count == 1 {
            return server.appending(path: "kiosk/resources/\(resourceIDs[0])").appending(queryItems: [timeout])
        }
        return server.appending(path: "kiosk/companion")
            .appending(queryItems: [URLQueryItem(name: "deviceId", value: String(deviceID)), timeout])
    }
}
