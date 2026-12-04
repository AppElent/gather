import Foundation

/// The changes made on the watch that the server has not taken yet, in the
/// order they were made. Kept on disk, so a change made offline survives the
/// app being closed, and sent in batches when the watch is back online.
public actor Outbox {
  /// The most changes `POST /watch/v1/changes` takes at once.
  public static let batchSize = 50
  /// After this many `watch:failed` answers a change is given up on, so one
  /// change the server keeps failing cannot hold up the outbox for ever.
  public static let maxAttempts = 5

  struct Entry: Codable, Equatable {
    let change: Change
    let queuedAt: Date
    var attempts: Int
  }

  /// What one flush did.
  public struct Outcome: Equatable, Sendable {
    /// Taken by the server.
    public var applied: [ChangeResult] = []
    /// Refused for good, or given up on: the Module undoes what it showed.
    public var rejected: [ChangeResult] = []
    /// Why the call failed, if it did. Nil with `remaining > 0` means the
    /// server answered but asked for some changes again.
    public var stoppedBy: WatchAPIError?
    /// Still waiting.
    public var remaining = 0
  }

  private let file: URL
  private let now: @Sendable () -> Date
  private var entries: [Entry]
  /// One flush at a time: a second would send the same batch again.
  private var flushing = false
  /// Moves on every wipe, so a flush that was waiting on the network does
  /// not put back what the wipe removed.
  private var generation = 0

  public init(file: URL, now: @escaping @Sendable () -> Date = { Date() }) {
    self.file = file
    self.now = now
    // An unreadable file is a lost outbox, not a broken app.
    entries = LocalFile.read(file).flatMap { try? JSONDecoder().decode([Entry].self, from: $0) } ?? []
  }

  /// Queues one change and returns it; the caller shows it at once.
  @discardableResult
  public func enqueue(kind: String, fields: [String: JSONValue]) throws -> Change {
    let change = Change(kind: kind, fields: fields)
    entries.append(Entry(change: change, queuedAt: now(), attempts: 0))
    try save()
    return change
  }

  public var pending: [Change] { entries.map(\.change) }
  public var count: Int { entries.count }

  /// Sends what waits, oldest first, until the outbox is empty or a call
  /// fails. A taken or finally refused change leaves the outbox; a change
  /// answered `watch:failed`, or one the answer does not mention, stays for
  /// up to `maxAttempts` flushes. A batch refused as a whole (400, 413) is
  /// sent again one change at a time, and the change refused alone is dropped.
  public func flush(_ send: @Sendable ([Change]) async throws -> [ChangeResult]) async -> Outcome {
    var outcome = Outcome()
    guard !flushing else {
      outcome.remaining = entries.count
      return outcome
    }
    flushing = true
    defer { flushing = false }
    let started = generation
    // Drops to one change at a time after the server refused a whole batch
    // as malformed or too large, to find the change that it refuses.
    var size = Self.batchSize
    while !entries.isEmpty {
      let batch = Array(entries.prefix(size))
      let results: [ChangeResult]
      do {
        results = try await send(batch.map(\.change))
      } catch WatchAPIError.failed(let status) where status == 400 || status == 413 {
        guard generation == started else { break }
        if size > 1 {
          size = 1
          continue
        }
        // This one change is refused for good; the ones behind it go on.
        outcome.rejected.append(ChangeResult(key: batch[0].change.key, ok: false, kind: "watch:bad-request"))
        entries.removeFirst()
        try? save()
        continue
      } catch let error as WatchAPIError {
        outcome.stoppedBy = error
        break
      } catch {
        outcome.stoppedBy = .offline
        break
      }
      // Wiped while the batch was out: nothing of it comes back.
      guard generation == started else { break }
      let byKey = Dictionary(results.compactMap { r in r.key.map { ($0, r) } }, uniquingKeysWith: { a, _ in a })
      var keep: [Entry] = []
      var retry = false
      for var entry in batch {
        let result = byKey[entry.change.key]
        if let result, result.ok {
          outcome.applied.append(result)
        } else if result?.isRetryable ?? true, entry.attempts + 1 < Self.maxAttempts {
          // Asked again, or not mentioned in the answer.
          entry.attempts += 1
          keep.append(entry)
          retry = true
        } else {
          outcome.rejected.append(result ?? ChangeResult(key: entry.change.key, ok: false, kind: "watch:failed"))
        }
      }
      // Changes queued while the batch was out stay behind it.
      entries = keep + entries.dropFirst(batch.count)
      try? save()
      // Something failed on the server: try again on the next reconnect or
      // refresh, not in a loop now.
      if retry { break }
    }
    outcome.remaining = entries.count
    return outcome
  }

  /// Forgets every change: the key was revoked or the watch unpaired.
  public func wipe() {
    generation += 1
    entries = []
    LocalFile.remove(file)
  }

  private func save() throws {
    try LocalFile.write(JSONEncoder().encode(entries), to: file)
  }
}
