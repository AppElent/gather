import Foundation

/// Reads and writes the watch's own files: whole, atomically, and readable
/// only once the watch has been unlocked after a restart.
enum LocalFile {
  static func write(_ data: Data, to url: URL) throws {
    try FileManager.default.createDirectory(
      at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
    #if os(watchOS) || os(iOS)
      try data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    #else
      try data.write(to: url, options: .atomic)
    #endif
  }

  static func read(_ url: URL) -> Data? {
    try? Data(contentsOf: url)
  }

  static func remove(_ url: URL) {
    try? FileManager.default.removeItem(at: url)
  }
}
