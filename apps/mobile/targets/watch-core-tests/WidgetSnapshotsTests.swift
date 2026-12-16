import Foundation
import XCTest

@testable import GatherWatchCore

/// The shared read (APP-1102): the widgets see what the watch app saved in
/// the App Group, and nothing once it wiped.
final class WidgetSnapshotsTests: XCTestCase {
  private var directory: URL!

  override func setUp() {
    directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
  }

  override func tearDown() {
    try? FileManager.default.removeItem(at: directory)
  }

  func testTheGroupFollowsTheVariant() {
    XCTAssertEqual(AppGroup.identifier(bundle: "com.appelent.gather.watchkitapp"), "group.com.appelent.gather.watch")
    XCTAssertEqual(
      AppGroup.identifier(bundle: "com.appelent.gather.preview.watchkitapp.card"),
      "group.com.appelent.gather.preview.watch")
    XCTAssertEqual(
      AppGroup.identifier(bundle: "com.appelent.gather.preview.watchkitapp.widgets"),
      "group.com.appelent.gather.preview.watch")
    XCTAssertEqual(
      AppGroup.identifier(bundle: "com.appelent.gather.dev.watchkitapp"), "group.com.appelent.gather.dev.watch")
    XCTAssertNil(AppGroup.identifier(bundle: "com.appelent.gather"))
    XCTAssertNil(AppGroup.identifier(bundle: ".watchkitapp"))
  }

  func testReadsWhatTheWatchAppSaved() async throws {
    let at = Date(timeIntervalSince1970: 1_800_000_000)
    let cache = SnapshotCache(directory: directory, now: { at })
    try await cache.save(SharedSnapshot.modules, version: 1, data: Data(#"{"version":1}"#.utf8))
    try await cache.save("cards", version: 1, data: Data(#"{"version":1,"cards":[]}"#.utf8))
    let widgets = WidgetSnapshots(cache: SnapshotCache(directory: directory))

    let paired = await widgets.isPaired()
    let cards = await widgets.answer("cards", versions: 1...1, as: CardsAnswer.self)

    XCTAssertTrue(paired)
    XCTAssertEqual(cards?.value, CardsAnswer(version: 1, cards: []))
    XCTAssertEqual(cards?.fetchedAt, at)
  }

  func testAWipeLeavesEveryWidgetNotPaired() async throws {
    let cache = SnapshotCache(directory: directory)
    try await cache.save(SharedSnapshot.modules, version: 1, data: Data("{}".utf8))
    try await cache.save("today", version: 1, data: Data("{}".utf8))
    await cache.wipe()
    let widgets = WidgetSnapshots(cache: SnapshotCache(directory: directory))

    let paired = await widgets.isPaired()
    let today = await widgets.answer("today", versions: 1...1, as: TodayDay.self)

    XCTAssertFalse(paired)
    XCTAssertNil(today)
    XCTAssertEqual(Glance<GroceriesGlance>.of(paired: paired, nil), .notPaired)
  }

  func testAnUnreadableOrOtherVersionCopyIsNone() async throws {
    let cache = SnapshotCache(directory: directory)
    try await cache.save("cards", version: 2, data: Data(#"{"version":2,"cards":[]}"#.utf8))
    try await cache.save("today", version: 1, data: Data("not json".utf8))
    let widgets = WidgetSnapshots(cache: cache)

    let cards = await widgets.answer("cards", versions: 1...1, as: CardsAnswer.self)
    let today = await widgets.answer("today", versions: 1...1, as: TodayDay.self)

    XCTAssertNil(cards)
    XCTAssertNil(today)
    XCTAssertEqual(Glance<GroceriesGlance>.of(paired: true, nil), .waiting)
  }

  func testLinksRoundTripAndRefuseOtherInput() {
    XCTAssertEqual(WidgetLink(WidgetLink.card("k57abc_1").url), .card("k57abc_1"))
    XCTAssertEqual(WidgetLink(WidgetLink.module("groceries").url), .module("groceries"))
    XCTAssertEqual(WidgetLink(WidgetLink.module("energy").url), .module("energy"))
    XCTAssertEqual(WidgetLink(WidgetLink.energyUsage.url), .energyUsage)
    XCTAssertNil(WidgetLink(URL(string: "gather-watch://card/..%2Fx")!))
    XCTAssertNil(WidgetLink(URL(string: "gather-watch://other/x")!))
    XCTAssertNil(WidgetLink(URL(string: "https://card/x")!))
  }
}
