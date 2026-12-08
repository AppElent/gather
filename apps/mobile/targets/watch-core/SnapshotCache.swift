import Foundation

/// The last answer each Module had, so the watch draws it offline.
public struct Snapshot: Codable, Equatable, Sendable {
  /// The answer as the server sent it.
  public let data: Data
  /// The Module's answer version when it was saved.
  public let version: Int
  public let fetchedAt: Date
  /// The answer's row in `modules` when it was fetched (APP-1193), so a later
  /// refresh fetches it again once that row changed. Nil for a copy from an
  /// earlier build, or one fetched before `modules` was read.
  public var listedAs: ModuleEntry? = nil
}

/// One file per Module under the watch's own directory. A copy saved at
/// another answer version is not handed out: its shape may have changed.
public actor SnapshotCache {
  private let directory: URL
  private let now: @Sendable () -> Date

  public init(directory: URL, now: @escaping @Sendable () -> Date = { Date() }) {
    self.directory = directory
    self.now = now
  }

  public func save(_ module: String, version: Int, data: Data, listedAs: ModuleEntry? = nil) throws {
    let snapshot = Snapshot(data: data, version: version, fetchedAt: now(), listedAs: listedAs)
    try LocalFile.write(JSONEncoder().encode(snapshot), to: url(module))
  }

  public func load(_ module: String, version: Int) -> Snapshot? {
    read(module, version: version)
  }

  /// `load` without the actor hop, for a caller that must answer at once (a
  /// widget's synchronous `recommendations()`). It only reads one file.
  public nonisolated func read(_ module: String, version: Int) -> Snapshot? {
    guard let data = LocalFile.read(url(module)),
      let snapshot = try? JSONDecoder().decode(Snapshot.self, from: data),
      snapshot.version == version
    else { return nil }
    return snapshot
  }

  /// Deletes every copy: the key was revoked or the watch unpaired.
  public func wipe() {
    LocalFile.remove(directory)
  }

  private nonisolated func url(_ module: String) -> URL {
    let safe = String(module.lowercased().filter { $0.isLetter || $0.isNumber || $0 == "-" }.prefix(32))
    return directory.appendingPathComponent("\(safe.isEmpty ? "_" : safe).json")
  }
}
