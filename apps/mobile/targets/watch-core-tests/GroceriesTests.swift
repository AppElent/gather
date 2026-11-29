import Foundation
import XCTest

@testable import GatherWatchCore

final class GroceriesTests: XCTestCase {
  private let answerJSON = """
    {
      "version": 1,
      "list": { "id": "l1", "name": "Albert Heijn" },
      "aisleOrder": ["produce", "bakery", "dairy", "cheese_deli", "breakfast", "other"],
      "sections": [
        { "aisle": "produce", "items": [
          { "id": "b", "title": "Bananen", "quantity": 6, "unit": null, "note": null, "aisle": "produce" }
        ] },
        { "aisle": "dairy", "items": [
          { "id": "m", "title": "Melk", "quantity": 2, "unit": "pak", "note": null, "aisle": "dairy" },
          { "id": "y", "title": "Yoghurt", "quantity": null, "unit": null, "note": null, "aisle": "dairy" }
        ] }
      ],
      "checked": [
        { "id": "k", "title": "Kaas", "quantity": 1, "unit": "stuks", "note": null, "aisle": "cheese_deli" },
        { "id": "e", "title": "Eieren", "quantity": null, "unit": null, "note": null }
      ]
    }
    """

  private func answer() throws -> GroceryAnswer {
    try JSONDecoder().decode(GroceryAnswer.self, from: Data(answerJSON.utf8))
  }

  private func change(_ kind: String, _ fields: [String: JSONValue]) -> Change {
    Change(kind: kind, fields: fields)
  }

  func testReadsTheAnswer() throws {
    let answer = try answer()
    XCTAssertEqual(answer.list?.name, "Albert Heijn")
    XCTAssertEqual(answer.sections.map(\.aisle), ["produce", "dairy"])
    XCTAssertEqual(answer.sections[1].items[0], GroceryItem(id: "m", title: "Melk", quantity: 2, unit: "pak", aisle: "dairy"))
    XCTAssertNil(answer.checked[1].aisle)
  }

  func testReadsAnAnswerWithoutAListOrTheNewerFields() throws {
    let json = #"{ "version": 1, "list": null, "sections": [], "checked": [] }"#
    let answer = try JSONDecoder().decode(GroceryAnswer.self, from: Data(json.utf8))
    XCTAssertNil(answer.list)
    XCTAssertNil(answer.aisleOrder)
    XCTAssertTrue(GroceryBoard(answer, changes: []).isEmpty)
  }

  func testWithoutChangesTheBoardIsTheAnswer() throws {
    let board = GroceryBoard(try answer(), changes: [])
    XCTAssertEqual(board.sections.map(\.aisle), ["produce", "dairy"])
    XCTAssertEqual(board.basket.map(\.id), ["k", "e"])
    XCTAssertEqual(board.openCount, 3)
    XCTAssertFalse(board.isEmpty)
  }

  func testACheckMovesTheItemToTheTopOfTheBasket() throws {
    let board = GroceryBoard(try answer(), changes: [change("grocery.check", ["taskId": .string("b")])])
    // Its aisle is empty now, so it has no section.
    XCTAssertEqual(board.sections.map(\.aisle), ["dairy"])
    XCTAssertEqual(board.basket.map(\.id), ["b", "k", "e"])
    XCTAssertEqual(board.openCount, 2)
  }

  func testAnUncheckPutsTheItemBackInItsAisleInTheListsOrder() throws {
    let board = GroceryBoard(try answer(), changes: [change("grocery.uncheck", ["taskId": .string("k")])])
    // cheese_deli comes after dairy in the list's order, before nothing else shown.
    XCTAssertEqual(board.sections.map(\.aisle), ["produce", "dairy", "cheese_deli"])
    XCTAssertEqual(board.basket.map(\.id), ["e"])
  }

  func testAnUncheckJoinsAnAisleAlreadyShown() throws {
    let board = GroceryBoard(
      try answer(),
      changes: [
        change("grocery.check", ["taskId": .string("m")]),
        change("grocery.uncheck", ["taskId": .string("m")]),
      ])
    XCTAssertEqual(board.sections[1].items.map(\.id), ["y", "m"])
    XCTAssertEqual(board.basket.map(\.id), ["k", "e"])
  }

  func testAnItemWithoutAnAisleGoesBackUnderOther() throws {
    let board = GroceryBoard(try answer(), changes: [change("grocery.uncheck", ["taskId": .string("e")])])
    XCTAssertEqual(board.sections.map(\.aisle), ["produce", "dairy", "other"])
  }

  func testAnUncheckWithoutAnAisleOrderLandsLast() throws {
    let json = #"""
      { "version": 1, "list": { "id": "l", "name": "L" },
        "sections": [{ "aisle": "dairy", "items": [{ "id": "m", "title": "Melk" }] }],
        "checked": [{ "id": "b", "title": "Brood", "aisle": "bakery" }] }
      """#
    let answer = try JSONDecoder().decode(GroceryAnswer.self, from: Data(json.utf8))
    let board = GroceryBoard(answer, changes: [change("grocery.uncheck", ["taskId": .string("b")])])
    XCTAssertEqual(board.sections.map(\.aisle), ["dairy", "bakery"])
  }

  func testAddsWaitAsSaid() throws {
    let board = GroceryBoard(
      try answer(),
      changes: [
        change("grocery.add", ["text": .string("  2 pakken melk ")]),
        change("grocery.add", ["text": .string("   ")]),
      ])
    XCTAssertEqual(board.waiting, ["2 pakken melk"])
    XCTAssertEqual(board.openCount, 4)
  }

  func testChangesTheAnswerDoesNotHaveChangeNothing() throws {
    let answer = try answer()
    let board = GroceryBoard(
      answer,
      changes: [
        change("grocery.check", ["taskId": .string("gone")]),
        change("grocery.uncheck", ["taskId": .string("b")]),
        change("task.done", ["taskId": .string("m")]),
        change("grocery.check", [:]),
      ])
    XCTAssertEqual(board, GroceryBoard(answer, changes: []))
  }

  func testTheAmountReadsAsOnThePhone() {
    let nl = GroceryWords.nl
    XCTAssertEqual(nl.amount(2, unit: "pak"), "2 pak")
    XCTAssertEqual(nl.amount(2, unit: "fles"), "2 flessen")
    XCTAssertEqual(nl.amount(1, unit: "fles"), "1 fles")
    XCTAssertEqual(nl.amount(1.5, unit: "l"), "1,5 l")
    XCTAssertEqual(nl.amount(500, unit: "g"), "500 g")
    XCTAssertEqual(nl.amount(6, unit: nil), "6")
    XCTAssertEqual(nl.amount(3, unit: "stuks"), "3")
    XCTAssertEqual(nl.amount(1000, unit: "g"), "1000 g")
    XCTAssertNil(nl.amount(1, unit: nil))
    XCTAssertNil(nl.amount(1, unit: "stuks"))
    XCTAssertNil(nl.amount(nil, unit: nil))
    XCTAssertEqual(nl.amount(nil, unit: "zak"), "1 zak")
    XCTAssertEqual(GroceryWords.en.amount(1.25, unit: "kg"), "1.25 kg")
    XCTAssertEqual(GroceryWords.en.amount(2, unit: "pak"), "2 packs")
  }

  func testAislesAreNamedInTheWatchsLanguage() {
    XCTAssertEqual(GroceryWords.forLanguage("nl").aisle("dairy"), "Zuivel en eieren")
    XCTAssertEqual(GroceryWords.forLanguage("nl-NL").aisle("dairy"), "Zuivel en eieren")
    XCTAssertEqual(GroceryWords.forLanguage("en").aisle("dairy"), "Dairy and eggs")
    XCTAssertEqual(GroceryWords.forLanguage(nil).aisle("frozen"), "Frozen")
    // An aisle a newer server sends is drawn as Other rather than as its id.
    XCTAssertEqual(GroceryWords.nl.aisle("future_aisle"), "Overig")
  }
}
