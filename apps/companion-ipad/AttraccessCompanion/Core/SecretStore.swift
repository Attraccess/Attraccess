import Foundation
import Security

/// Who this iPad is for the server.
struct Registration: Codable, Equatable {
    let server: URL
    let deviceID: Int
    let token: String
}

/// Keeps the registration and the PIN hash. Reading throws when the store cannot be read: that is not "nothing stored",
/// and must not lead back to the setup.
@MainActor
protocol SecretStore: AnyObject {
    func read<T: Decodable>(_ type: T.Type, for key: SecretKey) throws -> T?
    func write(_ value: some Encodable, for key: SecretKey) throws
    func remove(_ key: SecretKey) throws
}

enum SecretKey: String, CaseIterable {
    case registration, pin
}

struct KeychainError: Error {
    let status: OSStatus
}

/// The Keychain of this iPad: not synced, not part of a backup that is restored on another device.
@MainActor
final class Keychain: SecretStore {
    private let service: String

    init(service: String = "com.attraccess.companion.ipad") {
        self.service = service
    }

    func read<T: Decodable>(_ type: T.Type, for key: SecretKey) throws -> T? {
        var query = item(key)
        query[kSecReturnData] = true
        query[kSecMatchLimit] = kSecMatchLimitOne
        var found: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &found)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = found as? Data else { throw KeychainError(status: status) }
        return try JSONDecoder().decode(type, from: data)
    }

    func write(_ value: some Encodable, for key: SecretKey) throws {
        let content: [CFString: Any] = [
            kSecValueData: try JSONEncoder().encode(value),
            // The app may start before somebody unlocks the iPad with its code.
            kSecAttrAccessible: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
        ]
        var status = SecItemUpdate(item(key) as CFDictionary, content as CFDictionary)
        if status == errSecItemNotFound {
            status = SecItemAdd(item(key).merging(content) { first, _ in first } as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw KeychainError(status: status) }
    }

    func remove(_ key: SecretKey) throws {
        let status = SecItemDelete(item(key) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw KeychainError(status: status) }
    }

    private func item(_ key: SecretKey) -> [CFString: Any] {
        [
            kSecClass: kSecClassGenericPassword,
            kSecAttrService: service,
            kSecAttrAccount: key.rawValue,
            kSecAttrSynchronizable: false,
        ]
    }
}
