import Foundation

/// What the iPhone hands the watch (APP-654, `docs/contracts/watch-api.md`):
/// the device key, where to call, and the Group it stands for.
public struct Pairing: Codable, Equatable, Sendable {
  /// `gw_` and 64 hex digits. Kept in the Keychain only.
  public let key: String
  /// The Convex deployment's `.convex.site` origin.
  public let siteUrl: URL
  public let groupId: String
  /// The Group's name, for "Linking with …" before the first answer.
  public let groupName: String?
  /// The Member's own Module order from the phone; empty keeps Gather's.
  public let moduleOrder: [String]

  public init(key: String, siteUrl: URL, groupId: String, groupName: String? = nil, moduleOrder: [String] = []) {
    self.key = key
    self.siteUrl = siteUrl
    self.groupId = groupId
    self.groupName = groupName
    self.moduleOrder = moduleOrder
  }
}

/// One application context from the iPhone, read.
public enum PhoneMessage: Equatable, Sendable {
  /// A new or the same pairing.
  case paired(Pairing)
  /// The phone ended the pairing (Ontkoppelen, sign-out): wipe everything.
  case unpaired
  /// A context this build does not understand; changes nothing.
  case ignored
}

public enum PhoneContext {
  /// The keys of the application context, shared with
  /// `modules/watch-connectivity` on the phone.
  public enum Key {
    public static let deviceKey = "deviceKey"
    public static let siteUrl = "siteUrl"
    public static let groupId = "groupId"
    public static let groupName = "groupName"
    public static let moduleOrder = "moduleOrder"
    public static let unpaired = "unpaired"
  }

  /// Reads an application context. A malformed key or a site that is not
  /// https (a debug build also takes this Mac's loopback, for a local
  /// backend) is ignored,
  /// so a bad context can never point the watch's key at another host.
  public static func read(_ context: [String: Any]) -> PhoneMessage {
    if context[Key.unpaired] as? Bool == true { return .unpaired }
    guard let key = context[Key.deviceKey] as? String, isDeviceKey(key),
      let site = context[Key.siteUrl] as? String, let siteUrl = URL(string: site), isAllowedSite(siteUrl),
      let groupId = context[Key.groupId] as? String, !groupId.isEmpty, groupId.count <= 64
    else { return .ignored }
    let order = ((context[Key.moduleOrder] as? [String]) ?? []).prefix(32).map { String($0.prefix(32)) }
    let name = (context[Key.groupName] as? String).map { String($0.prefix(80)) }
    return .paired(Pairing(key: key, siteUrl: siteUrl, groupId: groupId, groupName: name, moduleOrder: order))
  }

  public static func isDeviceKey(_ key: String) -> Bool {
    guard key.hasPrefix("gw_") else { return false }
    let hex = key.dropFirst(3)
    return hex.count == 64 && hex.allSatisfy { $0.isHexDigit && ($0.isNumber || $0.isLowercase) }
  }

  static func isAllowedSite(_ url: URL) -> Bool {
    guard url.path.isEmpty || url.path == "/", url.query == nil, url.user == nil, let host = url.host else {
      return false
    }
    if url.scheme == "https" { return true }
    #if DEBUG
      return url.scheme == "http" && (host == "127.0.0.1" || host == "localhost")
    #else
      return false
    #endif
  }
}

/// The Keychain access group the watch app keeps its key in (APP-1193): its
/// own application identifier, `$(AppIdentifierPrefix)<watch bundle ID>`. The
/// default group is the same today (the watch has no `keychain-access-groups`),
/// so a key saved by an earlier build is found; naming it means a later
/// entitlement cannot move the key into a group the widget extension shares.
public enum KeyAccessGroup {
  /// Nil when the prefix is missing or unexpanded (an unsigned build): the
  /// Keychain then uses its default group, as before.
  public static func identifier(prefix: String?, bundle: String?) -> String? {
    guard let prefix, let bundle, !bundle.isEmpty,
      !prefix.isEmpty, !prefix.contains("$"), !prefix.contains(" ")
    else { return nil }
    return prefix.hasSuffix(".") ? prefix + bundle : "\(prefix).\(bundle)"
  }
}
