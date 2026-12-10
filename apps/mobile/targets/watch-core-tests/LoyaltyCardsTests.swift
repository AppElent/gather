import CoreGraphics
import Foundation
import Vision
import XCTest

@testable import GatherWatchCore

/// The 40 mm watch, the smallest watchOS 11 runs on: 162 pt wide at 2×.
private let screenWidth = 324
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


  func testReadsTheCardNameAndAnAnswerWithoutIt() throws {
    let json = #"""
      {"version":1,"cards":[
        {"id":"a","storeName":"Albert Heijn","catalogKey":"albert-heijn","cardName":"Bonuskaart","number":"1","format":"QR","barcode":null},
        {"id":"b","storeName":"Bakker","catalogKey":null,"cardName":null,"number":"2","format":"QR","barcode":null},
        {"id":"c","storeName":"Jumbo","catalogKey":"jumbo","number":"3","format":"QR","barcode":null}
      ]}
      """#
    let cards = try JSONDecoder().decode(CardsAnswer.self, from: Data(json.utf8)).cards
    XCTAssertEqual(cards.map(\.cardName), ["Bonuskaart", nil, nil])
    // The server's own fixture carries the field, null for a custom card.
    XCTAssertTrue(try fixture().cards.allSatisfy { $0.cardName == nil })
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
    // 11 + 95 + 7 modules in 324 pixels: two each.
    XCTAssertEqual(layout.module, 2)
    XCTAssertEqual(layout.width, 113 * 2)
    XCTAssertEqual(layout.rects.first?.x, 11 * 2)
    XCTAssertEqual(layout.rects.last.map { $0.x + $0.width }, (11 + 95) * 2)
    for rect in layout.rects { XCTAssertEqual(rect.width % 2, 0) }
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

}

/// Each format drawn at the 40 mm watch's own pixels, as the card screen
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

/// Finding a card's logo among the ones the widget ships (APP-1194), also from
/// the watch app that embeds the widget (APP-1273). The
/// plugin writes them (`plugins/with-watch-logos.test.ts`); that they decode
/// on watchOS is checked on a watch simulator (the PR's evidence).
final class RetailerLogoTests: XCTestCase {
  private var folder: URL!

  override func setUpWithError() throws {
    folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    for name in ["albert-heijn-96.png", "albert-heijn-192.png", "jumbo-96.webp"] {
      FileManager.default.createFile(atPath: folder.appendingPathComponent(name).path, contents: Data())
    }
  }

  override func tearDownWithError() throws {
    try FileManager.default.removeItem(at: folder)
  }

  func testFindsACatalogCardsLogoByItsKey() throws {
    let bundle = try XCTUnwrap(Bundle(url: folder))
    let url = try XCTUnwrap(RetailerLogo.url(for: "albert-heijn", in: bundle))
    XCTAssertEqual(url.lastPathComponent, "albert-heijn-96.png")
  }

  func testACardWithoutALogoFindsNone() throws {
    let bundle = try XCTUnwrap(Bundle(url: folder))
    // A custom store; a gone or logo-less Catalog entry; a WebP the watch cannot read.
    XCTAssertNil(RetailerLogo.url(for: nil, in: bundle))
    XCTAssertNil(RetailerLogo.url(for: "ziengs", in: bundle))
    XCTAssertNil(RetailerLogo.url(for: "jumbo", in: bundle))
    // Never a path out of the bundle.
    XCTAssertNil(RetailerLogo.resourceName("../albert-heijn"))
    XCTAssertNil(RetailerLogo.resourceName("Albert-Heijn"))
    XCTAssertNil(RetailerLogo.resourceName(""))
  }

  func testTheWatchAppFindsALogoInTheWidgetExtensionItEmbeds() throws {
    let app = folder.appendingPathComponent("watch.app")
    let widgets = app.appendingPathComponent("PlugIns/\(RetailerLogo.widgetExtension)")
    try FileManager.default.createDirectory(at: widgets, withIntermediateDirectories: true)
    let logo = widgets.appendingPathComponent("albert-heijn-96.png")
    FileManager.default.createFile(atPath: logo.path, contents: Data())

    let bundle = try XCTUnwrap(Bundle(url: app))
    let url = try XCTUnwrap(RetailerLogo.url(for: "albert-heijn", embeddedIn: bundle))
    XCTAssertEqual(url.resolvingSymlinksInPath().path, logo.resolvingSymlinksInPath().path)
    XCTAssertNil(RetailerLogo.url(for: "ziengs", embeddedIn: bundle))
    XCTAssertNil(RetailerLogo.url(for: nil, embeddedIn: bundle))
  }

  func testAnAppWithoutTheWidgetExtensionFindsNoLogo() throws {
    // `folder` holds the logo itself, but embeds no extension.
    let bundle = try XCTUnwrap(Bundle(url: folder))
    XCTAssertNil(RetailerLogo.url(for: "albert-heijn", embeddedIn: bundle))
  }
}
