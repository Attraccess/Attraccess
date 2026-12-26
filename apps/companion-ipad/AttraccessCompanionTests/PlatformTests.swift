@testable import AttraccessCompanion
import Foundation
import Security
import Testing

/// What only a real Keychain, a slow connection or the finished app can show.
@MainActor
@Suite struct PlatformTests {
    @Test func keepsSecretsInTheKeychainOfThisDeviceOnly() throws {
        let service = "test-\(UUID())"
        let keychain = Keychain(service: service)
        defer { try? keychain.remove(.registration) }
        #expect(try keychain.read(Registration.self, for: .registration) == nil)
        for token in ["first", "second"] {
            let registration = Registration(server: Rig.server, deviceID: 7, token: token)
            try keychain.write(registration, for: .registration)
            #expect(try keychain.read(Registration.self, for: .registration) == registration)
        }
        var found: CFTypeRef?
        let query: [CFString: Any] = [
            kSecClass: kSecClassGenericPassword, kSecAttrService: service,
            kSecAttrSynchronizable: kSecAttrSynchronizableAny, kSecReturnAttributes: true,
        ]
        #expect(SecItemCopyMatching(query as CFDictionary, &found) == errSecSuccess)
        let item = try #require(found as? [CFString: Any])
        #expect(item[kSecAttrAccessible] as? String == kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly as String)
        #expect(item[kSecAttrSynchronizable] as? Bool != true)
        try keychain.remove(.registration)
        #expect(try keychain.read(Registration.self, for: .registration) == nil)
    }

    @Test func givesUpAConnectionThatSaysNothing() async {
        var sockets: [FakeSocket] = []
        let connection = CompanionConnection(timing: .init(
            firstRetry: .milliseconds(10), greeting: .milliseconds(20), pingEvery: .milliseconds(20), pong: .milliseconds(20)
        )) {
            let socket = FakeSocket(url: $0)
            // Later ones greet, but are dead afterwards.
            if !sockets.isEmpty {
                socket.serverSends("COMPANION_REQUEST_AUTHENTICATION")
                socket.answersPings = false
            }
            sockets.append(socket)
            return socket
        }
        connection.start(Rig.server)
        defer { connection.stop() }
        for _ in 0 ..< 3000 where sockets.count < 3 { try? await Task.sleep(for: .milliseconds(10)) }
        #expect(sockets.count >= 3)
        #expect(sockets[0].isClosed && sockets[1].isClosed)
        #expect(connection.hasFailed)
    }

    @Test func hasEveryTextInBothLanguages() throws {
        for table in ["Localizable", "InfoPlist"] {
            let texts = try ["en", "de"].map { language in
                let path = try #require(Bundle.main.path(forResource: table, ofType: "strings", inDirectory: nil, forLocalization: language))
                return try #require(NSDictionary(contentsOfFile: path) as? [String: String])
            }
            #expect(Set(texts[0].keys) == Set(texts[1].keys))
            #expect(texts.allSatisfy { $0.values.allSatisfy { !$0.isEmpty } })
        }
    }
}
