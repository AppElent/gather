import Foundation
import XCTest

@testable import GatherWatchCore

final class OutboxTests: XCTestCase {
  private var directory: URL!

  override func setUp() {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  }

  override func tearDown() {
    try? FileManager.default.removeItem(at: directory)
  }

  private var file: URL { directory.appendingPathComponent("outbox.json") }

  private func check(_ id: String) -> [String: JSONValue] { ["taskId": .string(id)] }

  func testEveryChangeHasItsOwnKey() async throws {
    let outbox = Outbox(file: file)
    let first = try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    let second = try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    XCTAssertNotEqual(first.key, second.key)
    XCTAssertGreaterThanOrEqual(first.key.count, 8)
    XCTAssertLessThanOrEqual(first.key.count, 64)
  }

  func testSurvivesARestart() async throws {
    let change = try await Outbox(file: file).enqueue(kind: "grocery.add", fields: ["text": .string("Eggs")])
    let reopened = Outbox(file: file)
    let pending = await reopened.pending
    XCTAssertEqual(pending, [change])
  }

  func testAnUnreadableFileIsAnEmptyOutbox() async throws {
    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    try Data("not json".utf8).write(to: file)
    let count = await Outbox(file: file).count
    XCTAssertEqual(count, 0)
  }

  func testFlushSendsInOrderAndEmpties() async throws {
    let outbox = Outbox(file: file)
    let a = try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    let b = try await outbox.enqueue(kind: "task.done", fields: check("b"))
    let sent = Sent()
    let outcome = await outbox.flush { changes in
      await sent.record(changes)
      return changes.map { ChangeResult(key: $0.key, ok: true, taskId: $0.fields["taskId"]?.string) }
    }
    let batches = await sent.batches
    XCTAssertEqual(batches, [[a, b]])
    XCTAssertEqual(outcome.applied.map(\.key), [a.key, b.key])
    XCTAssertEqual(outcome.remaining, 0)
    XCTAssertNil(outcome.stoppedBy)
    let reopened = await Outbox(file: file).count
    XCTAssertEqual(reopened, 0)
  }

  func testOfflineKeepsEverything() async throws {
    let outbox = Outbox(file: file)
    try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    let outcome = await outbox.flush { _ in throw WatchAPIError.offline }
    XCTAssertEqual(outcome.stoppedBy, .offline)
    XCTAssertEqual(outcome.remaining, 1)
  }

  func testAnyOtherThrowCountsAsOffline() async throws {
    let outbox = Outbox(file: file)
    try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    let outcome = await outbox.flush { _ in throw URLError(.timedOut) }
    XCTAssertEqual(outcome.stoppedBy, .offline)
    XCTAssertEqual(outcome.remaining, 1)
  }

  func testRevokedStopsAndKeeps() async throws {
    let outbox = Outbox(file: file)
    try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    let outcome = await outbox.flush { _ in throw WatchAPIError.keyRevoked }
    XCTAssertEqual(outcome.stoppedBy, .keyRevoked)
    XCTAssertEqual(outcome.remaining, 1)
  }

  func testAFinalRefusalLeavesAndIsReported() async throws {
    let outbox = Outbox(file: file)
    let gone = try await outbox.enqueue(kind: "grocery.check", fields: check("gone"))
    let fine = try await outbox.enqueue(kind: "grocery.check", fields: check("fine"))
    let outcome = await outbox.flush { _ in
      [
        ChangeResult(key: gone.key, ok: false, kind: "watch:not-found"),
        ChangeResult(key: fine.key, ok: true, taskId: "fine"),
      ]
    }
    XCTAssertEqual(outcome.rejected.map(\.key), [gone.key])
    XCTAssertEqual(outcome.applied.map(\.key), [fine.key])
    XCTAssertEqual(outcome.remaining, 0)
  }

  func testFailedStaysWithTheSameKeyAndStopsTheFlush() async throws {
    let outbox = Outbox(file: file)
    let change = try await outbox.enqueue(kind: "grocery.add", fields: ["text": .string("Milk")])
    let calls = Sent()
    let outcome = await outbox.flush { changes in
      await calls.record(changes)
      return [ChangeResult(key: change.key, ok: false, kind: "watch:failed")]
    }
    let batches = await calls.batches
    XCTAssertEqual(batches.count, 1, "no hot loop on a server failure")
    XCTAssertEqual(outcome.remaining, 1)
    let pending = await outbox.pending
    XCTAssertEqual(pending.first?.key, change.key, "the resend reuses the key, so the server counts it once")
  }

  func testGivesUpAfterMaxAttempts() async throws {
    let outbox = Outbox(file: file)
    let change = try await outbox.enqueue(kind: "grocery.add", fields: ["text": .string("Milk")])
    var last = Outbox.Outcome()
    for _ in 0..<Outbox.maxAttempts {
      last = await outbox.flush { _ in [ChangeResult(key: change.key, ok: false, kind: "watch:failed")] }
    }
    XCTAssertEqual(last.rejected.map(\.key), [change.key])
    XCTAssertEqual(last.remaining, 0)
  }

  func testAChangeTheAnswerDoesNotMentionStays() async throws {
    let outbox = Outbox(file: file)
    try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    var outcome = await outbox.flush { _ in [] }
    XCTAssertEqual(outcome.remaining, 1)
    for _ in 1..<Outbox.maxAttempts { outcome = await outbox.flush { _ in [] } }
    XCTAssertEqual(outcome.remaining, 0, "not for ever")
    XCTAssertEqual(outcome.rejected.count, 1)
  }

  func testABatchRefusedAsAWholeIsSentOneByOneAndTheBadChangeDropped() async throws {
    let outbox = Outbox(file: file)
    let good = try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    let bad = try await outbox.enqueue(kind: "grocery.add", fields: ["text": .string("too long")])
    let after = try await outbox.enqueue(kind: "grocery.check", fields: check("b"))
    let sent = Sent()
    let outcome = await outbox.flush { changes in
      await sent.record(changes)
      if changes.contains(where: { $0.key == bad.key }) { throw WatchAPIError.failed(status: 413) }
      return changes.map { ChangeResult(key: $0.key, ok: true) }
    }
    let sizes = await sent.batches.map(\.count)
    XCTAssertEqual(sizes, [3, 1, 1, 1])
    XCTAssertEqual(outcome.applied.map(\.key), [good.key, after.key])
    XCTAssertEqual(outcome.rejected.map(\.key), [bad.key])
    XCTAssertEqual(outcome.rejected.first?.kind, "watch:bad-request")
    XCTAssertNil(outcome.stoppedBy)
    XCTAssertEqual(outcome.remaining, 0)
  }

  func testBatchesOfFifty() async throws {
    let outbox = Outbox(file: file)
    for index in 0..<120 { try await outbox.enqueue(kind: "grocery.check", fields: check("\(index)")) }
    let sent = Sent()
    let outcome = await outbox.flush { changes in
      await sent.record(changes)
      return changes.map { ChangeResult(key: $0.key, ok: true) }
    }
    let sizes = await sent.batches.map(\.count)
    XCTAssertEqual(sizes, [50, 50, 20])
    XCTAssertEqual(outcome.applied.count, 120)
  }

  func testChangesMadeDuringAFlushAreKept() async throws {
    let outbox = Outbox(file: file)
    let first = try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    let gate = Gate()
    let flushing = Task {
      await outbox.flush { changes in
        await gate.wait()
        return changes.map { ChangeResult(key: $0.key, ok: true) }
      }
    }
    // Give the flush time to take its batch, then add a change behind it.
    try await Task.sleep(nanoseconds: 50_000_000)
    let later = try await outbox.enqueue(kind: "grocery.check", fields: check("b"))
    await gate.open()
    let outcome = await flushing.value
    XCTAssertTrue(outcome.applied.contains { $0.key == first.key })
    let applied = outcome.applied.map(\.key)
    let pending = await outbox.pending.map(\.key)
    XCTAssertTrue(applied.contains(later.key) || pending.contains(later.key))
    XCTAssertEqual(outcome.remaining, pending.count)
  }

  func testWipe() async throws {
    let outbox = Outbox(file: file)
    try await outbox.enqueue(kind: "grocery.check", fields: check("a"))
    await outbox.wipe()
    let count = await outbox.count
    XCTAssertEqual(count, 0)
    XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
  }

  func testWireShapeIsFlat() throws {
    let change = Change(key: "k-12345678", kind: "task.done", fields: ["taskId": .string("t1"), "occurrence": .null])
    let object = try JSONSerialization.jsonObject(with: JSONEncoder().encode(change)) as? [String: Any]
    XCTAssertEqual(object?["key"] as? String, "k-12345678")
    XCTAssertEqual(object?["kind"] as? String, "task.done")
    XCTAssertEqual(object?["taskId"] as? String, "t1")
    XCTAssertTrue(object?["occurrence"] is NSNull)
  }
}

private actor Sent {
  var batches: [[Change]] = []
  func record(_ changes: [Change]) { batches.append(changes) }
}

private actor Gate {
  private var waiters: [CheckedContinuation<Void, Never>] = []
  private var isOpen = false
  func wait() async {
    if isOpen { return }
    await withCheckedContinuation { waiters.append($0) }
  }
  func open() {
    isOpen = true
    waiters.forEach { $0.resume() }
    waiters = []
  }
}
