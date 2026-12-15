import Foundation
import XCTest

@testable import GatherWatchCore

final class ShopClueTests: XCTestCase {
  private let clue = ShopClue(cardID: "one", latitude: 1, longitude: 2)

  func testShopNameAndCardMustMatch() {
    XCTAssertTrue(ShopClue.matches(" Albert HEIJN "))
    XCTAssertFalse(ShopClue.matches("Jumbo"))
    XCTAssertFalse(ShopClue.matches("Albert Heijnstraat"))
    XCTAssertFalse(ShopClue.matches(nil))
    func card(_ id: String, _ key: String) -> LoyaltyCard {
      LoyaltyCard(id: id, storeName: "Example", catalogKey: key, holder: nil, number: "", format: "", barcode: nil)
    }
    let chosen = card("one", "albert-heijn")
    let other = card("two", "albert-heijn")
    XCTAssertEqual(clue.card(in: [other, chosen]), chosen)
    XCTAssertNil(clue.card(in: [other, card("one", "jumbo")]))
    XCTAssertNil(clue.card(in: []))
  }

  func testOffAndPairingWipeRemoveBranch() async throws {
    let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    defer { try? FileManager.default.removeItem(at: directory) }
    let file = ShopFile(directory: directory)
    let cache = SnapshotCache(directory: directory)
    XCTAssertNil(file.read())
    try await cache.save("cards", version: 1, data: Data())
    try file.save(clue)
    XCTAssertEqual(file.read(), clue)
    file.remove()
    XCTAssertNil(file.read())
    XCTAssertNotNil(cache.read("cards", version: 1))
    try file.save(clue)
    await cache.wipe()
    XCTAssertNil(file.read())
  }
}
