import Foundation
import XCTest

@testable import GatherWatchCore

final class SnapshotCacheTests: XCTestCase {
  private var directory: URL!

  override func setUp() {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  }

  override func tearDown() {
    try? FileManager.default.removeItem(at: directory)
  }

  func testSavesAndLoadsPerModule() async throws {
    let at = Date(timeIntervalSince1970: 1_800_000_000)
    let cache = SnapshotCache(directory: directory, now: { at })
    try await cache.save("groceries", version: 1, data: Data("g".utf8))
    try await cache.save("cards", version: 1, data: Data("c".utf8))
    let groceries = await cache.load("groceries", version: 1)
    let cards = await cache.load("cards", version: 1)
    XCTAssertEqual(groceries, Snapshot(data: Data("g".utf8), version: 1, fetchedAt: at))
    XCTAssertEqual(cards?.data, Data("c".utf8))
  }

  func testSurvivesARestart() async throws {
    try await SnapshotCache(directory: directory).save("today", version: 1, data: Data("t".utf8))
    let loaded = await SnapshotCache(directory: directory).load("today", version: 1)
    XCTAssertEqual(loaded?.data, Data("t".utf8))
  }

  /// The row `modules` had when the answer was fetched stays with the copy
  /// (APP-1193); a copy written by an earlier build reads without one.
  func testKeepsTheListingTheAnswerWasFetchedUnder() async throws {
    let row = ModuleEntry(id: "groceries", version: 1, fields: ["open": .number(3)])
    try await SnapshotCache(directory: directory).save("groceries", version: 1, data: Data("g".utf8), listedAs: row)
    let loaded = await SnapshotCache(directory: directory).load("groceries", version: 1)
    XCTAssertEqual(loaded?.listedAs, row)

    try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
    let earlier = #"{"data":"Zw==","version":1,"fetchedAt":0}"#
    try Data(earlier.utf8).write(to: directory.appendingPathComponent("cards.json"))
    let old = await SnapshotCache(directory: directory).load("cards", version: 1)
    XCTAssertEqual(old?.data, Data("g".utf8))
    XCTAssertNil(old?.listedAs)
  }

  func testAnotherVersionIsNotHandedOut() async throws {
    let cache = SnapshotCache(directory: directory)
    try await cache.save("groceries", version: 1, data: Data("old".utf8))
    let loaded = await cache.load("groceries", version: 2)
    XCTAssertNil(loaded)
  }

  func testReplacesTheLastCopy() async throws {
    let cache = SnapshotCache(directory: directory)
    try await cache.save("groceries", version: 1, data: Data("a".utf8))
    try await cache.save("groceries", version: 1, data: Data("b".utf8))
    let loaded = await cache.load("groceries", version: 1)
    XCTAssertEqual(loaded?.data, Data("b".utf8))
  }

  func testAModuleIdCannotLeaveTheDirectory() async throws {
    let cache = SnapshotCache(directory: directory)
    try await cache.save("../../escape", version: 1, data: Data("x".utf8))
    let files = try FileManager.default.contentsOfDirectory(atPath: directory.path)
    XCTAssertEqual(files, ["escape.json"])
  }

  func testWipeDeletesEveryCopy() async throws {
    let cache = SnapshotCache(directory: directory)
    try await cache.save("groceries", version: 1, data: Data("g".utf8))
    await cache.wipe()
    let loaded = await cache.load("groceries", version: 1)
    XCTAssertNil(loaded)
    XCTAssertFalse(FileManager.default.fileExists(atPath: directory.path))
  }
}
