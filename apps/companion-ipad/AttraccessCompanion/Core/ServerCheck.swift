import Foundation

enum ServerProblem: Error, Equatable {
    case invalidAddress
    case unreachable
    /// Something answered, but not an Attraccess server.
    case notAttraccess
    /// The server would register the iPad as a PC that it can never lock.
    case tooOld
    case noAnswer
    case notSaved
}

/// Asks a server whether it knows iPads, before the app registers there.
struct ServerCheck: Sendable {
    struct Answer: Sendable {
        let status: Int
        let body: Data
        /// Where the answer came from, after redirects.
        let url: URL
    }

    var load: @Sendable (URL) async throws -> Answer = { url in
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 10
        let session = URLSession(configuration: configuration)
        defer { session.finishTasksAndInvalidate() }
        // The first request makes iPadOS ask whether the app may use the local network. Until somebody answers, requests
        // fail as if there were no network at all.
        let deadline = ContinuousClock.now + .seconds(30)
        while true {
            do {
                return try await answer(of: session.data(from: url), at: url)
            } catch let error as URLError where error.code == .notConnectedToInternet && ContinuousClock.now < deadline {
                try await Task.sleep(for: .seconds(1))
            }
        }
    }

    private static func answer(of result: (Data, URLResponse), at url: URL) -> Answer {
        let (data, response) = result
        return Answer(status: (response as? HTTPURLResponse)?.statusCode ?? 0, body: data, url: response.url ?? url)
    }

    /// Returns the address to use. A server that redirects to HTTPS does so for pages only, not for the connection that
    /// carries the token, so the app has to go there itself.
    func callAsFunction(_ server: URL) async throws(ServerProblem) -> URL {
        struct Info: Decodable {
            let name: String
            let companionPlatforms: [String]?
        }
        guard let answer = try? await load(server.appending(path: "api/info")) else { throw .unreachable }
        guard answer.status == 200, let info = try? JSONDecoder().decode(Info.self, from: answer.body),
              info.name.hasPrefix("Attraccess")
        else { throw .notAttraccess }
        guard info.companionPlatforms?.contains(ClientEvent.platform) == true else { throw .tooOld }
        guard answer.url.path().hasSuffix("/api/info"),
              let final = ServerAddress.normalize(String(answer.url.absoluteString.dropLast("/api/info".count)))
        else { return server }
        return final
    }
}
