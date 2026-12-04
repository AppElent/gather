import Foundation
import Security

/// The pairing in the watch's own Keychain: the device key never sits in a
/// file or in user defaults. Readable after the first unlock, so a refresh
/// works with the screen off, and never copied to another device. Every
/// call names the watch app's own access group (APP-1193), never one the
/// widget extension could share.
enum KeyStore {
  private static let service = (Bundle.main.bundleIdentifier ?? "com.appelent.gather.watchkitapp") + ".pairing"
  private static let account = "pairing"
  static let accessGroup = KeyAccessGroup.identifier(
    prefix: Bundle.main.object(forInfoDictionaryKey: "AppIdentifierPrefix") as? String,
    bundle: Bundle.main.bundleIdentifier)

  private static var query: [String: Any] {
    var query: [String: Any] = [
      kSecClass as String: kSecClassGenericPassword,
      kSecAttrService as String: service,
      kSecAttrAccount as String: account,
    ]
    if let accessGroup { query[kSecAttrAccessGroup as String] = accessGroup }
    return query
  }

  static func save(_ pairing: Pairing) throws {
    let data = try JSONEncoder().encode(pairing)
    SecItemDelete(query as CFDictionary)
    var add = query
    add[kSecValueData as String] = data
    add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
    let status = SecItemAdd(add as CFDictionary, nil)
    guard status == errSecSuccess else { throw KeyStoreError(status: status) }
  }

  static func load() -> Pairing? {
    var read = query
    read[kSecReturnData as String] = true
    read[kSecMatchLimit as String] = kSecMatchLimitOne
    var item: CFTypeRef?
    guard SecItemCopyMatching(read as CFDictionary, &item) == errSecSuccess, let data = item as? Data else {
      return nil
    }
    return try? JSONDecoder().decode(Pairing.self, from: data)
  }

  /// True only when the Keychain says there is no key; a locked Keychain
  /// (a background wake before the first unlock) is not "unpaired".
  static func isAbsent() -> Bool {
    var read = query
    read[kSecMatchLimit as String] = kSecMatchLimitOne
    return SecItemCopyMatching(read as CFDictionary, nil) == errSecItemNotFound
  }

  /// True while the Keychain cannot be read (before the first unlock), so
  /// nothing can say whether the stored key matches one the phone sent.
  static func isLocked() -> Bool {
    var read = query
    read[kSecReturnData as String] = true
    read[kSecMatchLimit as String] = kSecMatchLimitOne
    return SecItemCopyMatching(read as CFDictionary, nil) == errSecInteractionNotAllowed
  }

  static func delete() {
    SecItemDelete(query as CFDictionary)
  }
}

struct KeyStoreError: Error {
  let status: OSStatus
}
