import Foundation
import XCTest

@testable import GatherWatchCore

/// Which calls a foreground and a background run make, and what a refused
/// call does to the copies (APP-1193).
final class RefreshPlanTests: XCTestCase {
  private let now = Date(timeIntervalSince1970: 1_800_000_000)

  private func list(_ entries: [ModuleEntry]) -> ModuleList {
    ModuleList(version: 1, group: .init(name: "Verbeek"), modules: entries)
  }

  private let all = [
    ModuleEntry(id: "groceries", version: 1, fields: ["open": .number(3)]),
    ModuleEntry(id: "today", version: 1, fields: ["events": .number(2), "tasks": .number(1)]),
    ModuleEntry(id: "cards", version: 1, fields: ["cards": .number(4)]),
    ModuleEntry(id: "energy", version: 1, fields: ["address": .bool(true)]),
  ]

  /// Every widget answer's copy, fetched `age` ago while `modules` listed
  /// `listedAs` (nil: a copy from before APP-1193).
  private func copies(age: TimeInterval, listedAs: [ModuleEntry]? = nil) -> [String: Snapshot] {
    let rows = Dictionary(uniqueKeysWithValues: (listedAs ?? all).map { ($0.id, $0) })
    return Dictionary(
      uniqueKeysWithValues: RefreshPlan.widgetAnswers.map {
        ($0, copy(fetchedAt: now.addingTimeInterval(-age), listedAs: rows[$0]))
      })
  }

  private func copy(fetchedAt: Date, listedAs: ModuleEntry?) -> Snapshot {
    Snapshot(data: Data("{}".utf8), version: 1, fetchedAt: fetchedAt, listedAs: listedAs)
  }

  private func fetches(
    _ run: RefreshRun, _ current: [ModuleEntry], copies: [String: Snapshot], force: Bool = false
  ) -> [String] {
    RefreshPlan.fetches(run, list: list(current), copies: copies, now: now, force: force)
  }

  // MARK: - Foreground

  func testForegroundWithFreshUnchangedCopiesFetchesNothing() {
    XCTAssertEqual(fetches(.foreground, all, copies: copies(age: 4 * 60)), [])
  }

  func testForegroundFetchesCopiesOlderThanFiveMinutes() {
    XCTAssertEqual(
      fetches(.foreground, all, copies: copies(age: 5 * 60 + 1)), ["groceries", "today", "cards", "energy"])
  }

  func testForegroundFetchesAModuleWhoseCountsChanged() {
    var changed = all
    changed[0] = ModuleEntry(id: "groceries", version: 1, fields: ["open": .number(4)])
    XCTAssertEqual(fetches(.foreground, changed, copies: copies(age: 60)), ["groceries"])
  }

  func testForegroundFetchesAModuleWhoseVersionChanged() {
    var changed = all
    changed[2] = ModuleEntry(id: "cards", version: 2, fields: ["cards": .number(4)])
    XCTAssertEqual(fetches(.foreground, changed, copies: copies(age: 60)), ["cards"])
  }

  func testForegroundFetchesACopyFetchedUnderNoListing() {
    var some = copies(age: 60)
    some["energy"] = copy(fetchedAt: now.addingTimeInterval(-60), listedAs: nil)
    XCTAssertEqual(fetches(.foreground, all, copies: some), ["energy"])
  }

  func testACopyFromAnEarlierBuildIsFetchedOnceInTheForeground() {
    XCTAssertEqual(
      fetches(.foreground, all, copies: copies(age: 60, listedAs: [])), ["groceries", "today", "cards", "energy"])
    XCTAssertEqual(fetches(.background, all, copies: copies(age: 60, listedAs: [])), [])
  }

  /// A background run saw new counts but skipped the fresh copy: the next
  /// foreground run, though `modules` no longer changed, still fetches it.
  /// The same holds after a fetch that failed: the copy keeps its old row.
  func testAChangeSkippedEarlierIsFetchedInTheForeground() {
    var changed = all
    changed[0] = ModuleEntry(id: "groceries", version: 1, fields: ["open": .number(9)])
    let before = copies(age: 2 * 60)
    XCTAssertEqual(fetches(.background, changed, copies: before), [])
    XCTAssertEqual(fetches(.foreground, changed, copies: before), ["groceries"])
    var after = before
    after["groceries"] = copy(fetchedAt: now, listedAs: changed[0])
    XCTAssertEqual(fetches(.foreground, changed, copies: after), [])
  }

  func testAMissingCopyIsFetched() {
    var some = copies(age: 60)
    some["today"] = nil
    XCTAssertEqual(fetches(.foreground, all, copies: some), ["today"])
    XCTAssertEqual(fetches(.background, all, copies: some), ["today"])
  }

  func testACopyFromTheFutureIsFetched() {
    var some = copies(age: 60)
    some["cards"] = copy(fetchedAt: now.addingTimeInterval(3600), listedAs: all[2])
    XCTAssertEqual(fetches(.foreground, all, copies: some), ["cards"])
  }

  func testForceFetchesEveryListedAnswer() {
    XCTAssertEqual(
      fetches(.foreground, all, copies: copies(age: 0), force: true), ["groceries", "today", "cards", "energy"])
  }

  // MARK: - Background

  func testBackgroundFetchesOnlyCopiesOlderThanFifteenMinutes() {
    var mixed = copies(age: 14 * 60)
    mixed["cards"] = copy(fetchedAt: now.addingTimeInterval(-(15 * 60 + 1)), listedAs: all[2])
    XCTAssertEqual(fetches(.background, all, copies: mixed), ["cards"])
  }

  func testBackgroundIgnoresChangedCountsOnAFreshCopy() {
    var changed = all
    changed[0] = ModuleEntry(id: "groceries", version: 1, fields: ["open": .number(9)])
    XCTAssertEqual(fetches(.background, changed, copies: copies(age: 10 * 60)), [])
  }

  func testOnlyListedWidgetAnswersAreFetched() {
    let some = [all[1], ModuleEntry(id: "notes", version: 1)]
    XCTAssertEqual(fetches(.background, some, copies: [:]), ["today"])
    XCTAssertEqual(fetches(.foreground, some, copies: [:]), ["today"])
  }

  // MARK: - Refusals

  func testRevokedWipes() {
    XCTAssertEqual(RefreshPlan.action(for: .keyRevoked), .wipe)
  }

  func testRateLimitedAndOfflineKeepTheCopies() {
    XCTAssertEqual(RefreshPlan.action(for: .rateLimited(retryAfter: 12)), .pause(12))
    XCTAssertEqual(RefreshPlan.action(for: .offline), .keep)
    XCTAssertEqual(RefreshPlan.action(for: .failed(status: 500)), .keep)
  }

  /// From the status the server sends to what the watch does with its copies.
  func testStatusesEndInTheirAction() async {
    let pairing = Pairing(
      key: "gw_" + String(repeating: "0", count: 64), siteUrl: URL(string: "https://example.convex.site")!,
      groupId: "g1")
    let cases: [(StatusTransport, RefreshPlan.Action)] = [
      (StatusTransport(status: 401), .wipe),
      (StatusTransport(status: 403), .wipe),
      (StatusTransport(status: 429, headers: ["Retry-After": "30"]), .pause(30)),
      (StatusTransport(status: 503), .keep),
      (StatusTransport(error: URLError(.notConnectedToInternet)), .keep),
      (StatusTransport(error: URLError(.timedOut)), .keep),
    ]
    for (transport, expected) in cases {
      do {
        _ = try await WatchClient(pairing: pairing, transport: transport).modules()
        XCTFail("expected \(expected)")
      } catch let error as WatchAPIError {
        XCTAssertEqual(RefreshPlan.action(for: error), expected)
      } catch {
        XCTFail("unexpected \(error)")
      }
    }
  }

  // MARK: - Scheduling

  func testSchedulesTheNextRunOnlyWhileHoldingAKey() {
    XCTAssertEqual(RefreshPlan.nextBackgroundRun(holdsKey: true, now: now), now.addingTimeInterval(30 * 60))
    XCTAssertNil(RefreshPlan.nextBackgroundRun(holdsKey: false, now: now))
  }
}

private struct StatusTransport: HTTPTransport {
  var status = 200
  var headers: [String: String] = [:]
  var error: URLError?

  func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
    if let error { throw error }
    let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: headers)!
    return (Data("{}".utf8), response)
  }
}
