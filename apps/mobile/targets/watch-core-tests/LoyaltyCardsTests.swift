import CoreGraphics
import Foundation
import Vision
import XCTest

@testable import GatherWatchCore

/// The 41 mm watch, the smallest Gather supports: 176 × 215 pt at 2×.
private let screenWidth = 352
private let barHeight = 140

private func fixture() throws -> CardsAnswer {
  let url = try XCTUnwrap(Bundle.module.url(forResource: "cards", withExtension: "json", subdirectory: "Fixtures"))
  return try JSONDecoder().decode(CardsAnswer.self, from: Data(contentsOf: url))
}

final class LoyaltyCardsAnswerTests: XCTestCase {
  func testReadsEveryFormatTheServerSends() throws {
    let answer = try fixture()
    XCTAssertEqual(answer.cards.count, 13)
    for card in answer.cards { XCTAssertNotNil(card.barcode, card.format) }
    let matrix = answer.cards.filter { $0.barcode?.isMatrix == true }.map(\.format)
    XCTAssertEqual(Set(matrix), ["QR", "PDF417", "AZTEC", "DATA_MATRIX"])
  }

  func testANumberThatDoesNotEncodeKeepsTheCard() throws {
    let json = #"{"version":1,"cards":[{"id":"c","storeName":"Kruidvat","catalogKey":null,"brandColor":null,"holder":null,"number":"871044129","format":"EAN_13","barcode":null}]}"#
    let answer = try JSONDecoder().decode(CardsAnswer.self, from: Data(json.utf8))
    XCTAssertEqual(answer.cards.first?.number, "871044129")
    XCTAssertNil(answer.cards.first?.barcode)
  }

  func testACodeThisBuildCannotReadShowsTheNumber() throws {
    let json = #"{"version":1,"cards":[{"id":"c","storeName":"X","number":"1","format":"NEW","barcode":{"dots":[1]}},{"id":"d","storeName":"Y","number":"2","format":"QR","barcode":{"size":2,"pixs":[1,0,1],"quiet":1}}]}"#
    let answer = try JSONDecoder().decode(CardsAnswer.self, from: Data(json.utf8))
    XCTAssertEqual(answer.cards.map(\.id), ["c", "d"])
    XCTAssertNil(answer.cards[0].barcode)
    // Three modules do not fill rows of two.
    XCTAssertNil(answer.cards[1].barcode)
  }

  func testKeepsTheServersOrder() throws {
    let answer = try fixture()
    XCTAssertEqual(answer.cards.first?.format, "EAN_13")
    XCTAssertEqual(answer.cards.last?.format, "DATA_MATRIX")
  }

  func testGroupsADigitNumberInFours() {
    let card = { (number: String) in LoyaltyCard(id: "c", storeName: "S", number: number, format: "EAN_13", barcode: nil) }
    XCTAssertEqual(card("2620123456789").spokenNumber, "2620 1234 5678 9")
    XCTAssertEqual(card("GAMMA-0042").spokenNumber, "GAMMA-0042")
    XCTAssertEqual(card("").spokenNumber, "")
  }

  func testReadsTheBrandColour() {
    let card = { (color: String?) in
      LoyaltyCard(id: "c", storeName: "S", brandColor: color, number: "1", format: "QR", barcode: nil)
    }
    let rgb = card("#00A0E2").brandRGB
    XCTAssertEqual(rgb?.red, 0)
    XCTAssertEqual(rgb?.blue ?? 0, 0xE2 / 255, accuracy: 0.0001)
    XCTAssertNil(card("blue").brandRGB)
    XCTAssertNil(card(nil).brandRGB)
  }
}

final class BarcodeLayoutTests: XCTestCase {
  func testAnEAN13GetsWholePixelModulesAndItsQuietZone() throws {
    let card = try XCTUnwrap(fixture().cards.first { $0.format == "EAN_13" })
    let layout = try XCTUnwrap(
      BarcodeLayout.fit(XCTUnwrap(card.barcode), maxWidth: screenWidth, maxHeight: 200, barHeight: barHeight))
    // 11 + 95 + 7 modules in 352 pixels: three each.
    XCTAssertEqual(layout.module, 3)
    XCTAssertEqual(layout.width, 113 * 3)
    XCTAssertEqual(layout.rects.first?.x, 11 * 3)
    XCTAssertEqual(layout.rects.last.map { $0.x + $0.width }, (11 + 95) * 3)
    for rect in layout.rects { XCTAssertEqual(rect.width % 3, 0) }
    // Flat guards: every bar fills the height.
    XCTAssertEqual(Set(layout.rects.map(\.height)), [barHeight])
  }

  func testAMatrixKeepsSquareModulesAndFitsTheShorterSide() throws {
    let qr = WatchBarcode.matrix(size: 2, pixs: [1, 0, 1, 1], quiet: 1)
    let layout = try XCTUnwrap(BarcodeLayout.fit(qr, maxWidth: 40, maxHeight: 22))
    XCTAssertEqual(layout.module, 5)
    XCTAssertEqual(layout.width, 20)
    XCTAssertEqual(layout.height, 20)
    XCTAssertEqual(
      layout.rects,
      [
        PixelRect(x: 5, y: 5, width: 5, height: 5),
        PixelRect(x: 5, y: 10, width: 10, height: 5),
      ])
  }

  func testACodeTooWideForOnePixelAModuleShowsTheNumber() {
    let wide = WatchBarcode.linear(sbs: Array(repeating: 1, count: 401), bhs: [1], bbs: [0], quietLeft: 0, quietRight: 0)
    XCTAssertNil(BarcodeLayout.fit(wide, maxWidth: 400, maxHeight: 100))
  }

  func testEveryFormatFitsTheSmallestWatch() throws {
    for card in try fixture().cards {
      let layout = try XCTUnwrap(
        BarcodeLayout.fit(XCTUnwrap(card.barcode), maxWidth: screenWidth, maxHeight: 300, barHeight: barHeight),
        card.format)
      XCTAssertLessThanOrEqual(layout.width, screenWidth, card.format)
      XCTAssertGreaterThanOrEqual(layout.module, 1, card.format)
    }
  }
}

/// Each format drawn at the 41 mm watch's own pixels, as the card screen
/// draws it, then read back with Vision. Proves the drawing, not a till
/// scanner: that stays a test at a real till.
final class BarcodeDecodeTests: XCTestCase {
  private let symbologies: [String: VNBarcodeSymbology] = [
    "EAN_13": .ean13, "EAN_8": .ean8, "UPC_A": .ean13, "UPC_E": .upce, "CODE_128": .code128,
    "CODE_39": .code39, "CODE_93": .code93, "CODABAR": .codabar, "ITF": .itf14, "QR": .qr,
    "PDF417": .pdf417, "AZTEC": .aztec, "DATA_MATRIX": .dataMatrix,
  ]

  func testEveryFormatDecodesAsDrawn() throws {
    for card in try fixture().cards {
      let layout = try XCTUnwrap(
        BarcodeLayout.fit(XCTUnwrap(card.barcode), maxWidth: screenWidth, maxHeight: 300, barHeight: barHeight))
      let image = try XCTUnwrap(Self.raster(layout))
      let request = VNDetectBarcodesRequest()
      if let symbology = symbologies[card.format] {
        request.symbologies = card.format == "ITF" ? [.itf14, .i2of5] : [symbology]
      }
      try VNImageRequestHandler(cgImage: image).perform([request])
      let payloads = (request.results ?? []).compactMap(\.payloadStringValue)
      XCTAssertTrue(
        payloads.contains { Self.same($0, card) }, "\(card.format): read \(payloads), sent \(card.number)")
    }
  }

  /// UPC-A reads as its EAN-13, with a leading zero; Codabar keeps its
  /// start and stop characters.
  private static func same(_ payload: String, _ card: LoyaltyCard) -> Bool {
    payload == card.number || payload == "0" + card.number || payload == "A\(card.number)A"
  }

  /// The layout on a white field with a margin, each device pixel as a
  /// block of four so Vision has samples to read; nearest-neighbour, so the
  /// edges stay where the watch draws them.
  private static func raster(_ layout: BarcodeLayout, zoom: Int = 4, margin: Int = 24) -> CGImage? {
    let width = (layout.width + 2 * margin) * zoom
    let height = (layout.height + 2 * margin) * zoom
    guard
      let context = CGContext(
        data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
    else { return nil }
    context.interpolationQuality = .none
    context.setShouldAntialias(false)
    context.setFillColor(gray: 1, alpha: 1)
    context.fill(CGRect(x: 0, y: 0, width: width, height: height))
    context.setFillColor(gray: 0, alpha: 1)
    for rect in layout.rects {
      // Core Graphics counts from the bottom.
      context.fill(
        CGRect(
          x: (margin + rect.x) * zoom, y: height - (margin + rect.y + rect.height) * zoom,
          width: rect.width * zoom, height: rect.height * zoom))
    }
    return context.makeImage()
  }
}
