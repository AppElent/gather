import Foundation

/// The App Group the watch app and its widget extension share (APP-1102):
/// the watch app writes each Module's last answer there, the widgets read it.
/// One per variant, so a Preview watch app never feeds the production widgets.
public enum AppGroup {
  /// The snapshots' folder in the shared container.
  public static let snapshotsFolder = "snapshots"

  /// `group.<phone app>.watch`, from either bundle ID: the watch app is
  /// `<phone app>.watchkitapp`, its widgets `<phone app>.watchkitapp.widgets`.
  /// `targets/watch*/expo-target.config.js` grant the same name.
  public static func identifier(bundle: String) -> String? {
    guard let suffix = bundle.range(of: ".watchkitapp"), !bundle[..<suffix.lowerBound].isEmpty else { return nil }
    return "group.\(bundle[..<suffix.lowerBound]).watch"
  }

  /// Where the snapshots live, or nil when this process has no such group
  /// (a build without the entitlement).
  public static func snapshotsDirectory(bundle: String?) -> URL? {
    guard let bundle, let id = identifier(bundle: bundle),
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id)
    else { return nil }
    return container.appendingPathComponent(snapshotsFolder, isDirectory: true)
  }
}

/// The snapshot ids the widgets read, shared with the watch app's store.
public enum SharedSnapshot {
  /// `GET /watch/v1/modules`: its presence means the watch is paired and has
  /// heard from the server at least once. A wipe removes it with the rest.
  public static let modules = "_modules"
  public static let modulesVersion = 1
  public static let energy = "energy"
  public static let energyVersions = 1...1
}

/// What a widget reads: the watch app's last answers, from the shared folder.
/// No network, no key (APP-1102).
public struct WidgetSnapshots: Sendable {
  let cache: SnapshotCache

  public init(cache: SnapshotCache) {
    self.cache = cache
  }

  /// The shared folder of this process's App Group, or nil without one.
  public init?(bundle: String?) {
    guard let directory = AppGroup.snapshotsDirectory(bundle: bundle) else { return nil }
    self.init(cache: SnapshotCache(directory: directory))
  }

  public func isPaired() async -> Bool {
    isPairedNow()
  }

  /// `isPaired` and `answer` without awaiting: one file read each.
  public func isPairedNow() -> Bool {
    cache.read(SharedSnapshot.modules, version: SharedSnapshot.modulesVersion) != nil
  }

  /// A Module's last answer, decoded, and when it was fetched. Nil when the
  /// watch has none at a version this build reads.
  public func answer<T: Decodable>(
    _ module: String, versions: ClosedRange<Int>, as type: T.Type
  ) async -> (value: T, fetchedAt: Date)? {
    answerNow(module, versions: versions, as: type)
  }

  public func answerNow<T: Decodable>(
    _ module: String, versions: ClosedRange<Int>, as type: T.Type
  ) -> (value: T, fetchedAt: Date)? {
    for version in versions.reversed() {
      guard let snapshot = cache.read(module, version: version) else { continue }
      guard let value = try? JSONDecoder().decode(type, from: snapshot.data) else { return nil }
      return (value, snapshot.fetchedAt)
    }
    return nil
  }
}
