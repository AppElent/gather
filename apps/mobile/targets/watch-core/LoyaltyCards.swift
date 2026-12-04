import Foundation

/// `GET /watch/v1/cards` (APP-653): the Group's loyalty cards in its own order
/// (APP-440), each with the code the server encoded. The Module keeps this
/// answer as its offline copy: it holds what the card screen draws and
/// nothing else, no photos (APP-657).
public struct CardsAnswer: Decodable, Equatable, Sendable {
  public let version: Int
  public let cards: [LoyaltyCard]

  public init(version: Int, cards: [LoyaltyCard]) {
    self.version = version
    self.cards = cards
  }
}

public struct LoyaltyCard: Decodable, Equatable, Identifiable, Sendable {
  public let id: String
  public let storeName: String
  public let catalogKey: String?
  /// The programme's name for a Catalog card ("Bonuskaart", APP-1194), for
  /// the widget. Nil for a custom store, and in an answer or copy from a
  /// server that did not send it yet.
  public let cardName: String?
  /// `#rrggbb`, from the Catalog or the card.
  public let brandColor: String?
  public let holder: String?
  public let number: String
  public let format: String
  /// Nil when the number does not encode: the card shows its number only.
  public let barcode: WatchBarcode?

  public init(
    id: String, storeName: String, catalogKey: String? = nil, cardName: String? = nil, brandColor: String? = nil,
    holder: String? = nil, number: String, format: String, barcode: WatchBarcode?
  ) {
    self.id = id
    self.storeName = storeName
    self.catalogKey = catalogKey
    self.cardName = cardName
    self.brandColor = brandColor
    self.holder = holder
    self.number = number
    self.format = format
    self.barcode = barcode
  }

  /// The brand colour as 0...1 components, or nil when there is none or it
  /// is not `#rrggbb`.
  public var brandRGB: (red: Double, green: Double, blue: Double)? {
    guard let hex = brandColor, hex.count == 7, hex.first == "#",
      let value = UInt32(hex.dropFirst(), radix: 16)
    else { return nil }
    return (
      Double((value >> 16) & 0xFF) / 255, Double((value >> 8) & 0xFF) / 255, Double(value & 0xFF) / 255
    )
  }

  /// The number as the till types it: digits in groups of four, anything
  /// else as printed.
  public var spokenNumber: String {
    guard !number.isEmpty, number.allSatisfy(\.isASCIIDigit) else { return number }
    var groups: [Substring] = []
    var rest = Substring(number)
    while !rest.isEmpty {
      groups.append(rest.prefix(4))
      rest = rest.dropFirst(4)
    }
    return groups.joined(separator: " ")
  }

  private enum CodingKeys: String, CodingKey {
    case id, storeName, catalogKey, cardName, brandColor, holder, number, format, barcode
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    id = try container.decode(String.self, forKey: .id)
    storeName = try container.decode(String.self, forKey: .storeName)
    catalogKey = try container.decodeIfPresent(String.self, forKey: .catalogKey)
    cardName = try container.decodeIfPresent(String.self, forKey: .cardName)
    brandColor = try container.decodeIfPresent(String.self, forKey: .brandColor)
    holder = try container.decodeIfPresent(String.self, forKey: .holder)
    number = try container.decode(String.self, forKey: .number)
    format = try container.decode(String.self, forKey: .format)
    // A code this build cannot read is shown as its number, not dropped.
    barcode = try? container.decodeIfPresent(WatchBarcode.self, forKey: .barcode)
  }
}

extension Character {
  fileprivate var isASCIIDigit: Bool { ("0"..."9").contains(self) }
}

/// A code as the server encodes it (`convex/lib/watchBarcodes.ts`), in
/// modules: the watch fits them to its own pixels.
public enum WatchBarcode: Decodable, Equatable, Sendable {
  /// Bar, space, bar, … widths, starting with a bar. `bhs` and `bbs` are each
  /// bar's height and foot, relative: all bars equally tall is a flat code.
  case linear(sbs: [Int], bhs: [Double], bbs: [Double], quietLeft: Int, quietRight: Int)
  /// Rows of `size` square modules, 1 dark.
  case matrix(size: Int, pixs: [UInt8], quiet: Int)

  private enum CodingKeys: String, CodingKey {
    case sbs, bhs, bbs, quietLeft, quietRight, size, pixs, quiet
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: CodingKeys.self)
    if container.contains(.sbs) {
      let sbs = try container.decode([Int].self, forKey: .sbs)
      let bhs = try container.decode([Double].self, forKey: .bhs)
      let bbs = try container.decode([Double].self, forKey: .bbs)
      let quietLeft = try container.decode(Int.self, forKey: .quietLeft)
      let quietRight = try container.decode(Int.self, forKey: .quietRight)
      guard !sbs.isEmpty, sbs.allSatisfy({ $0 > 0 }), quietLeft >= 0, quietRight >= 0 else {
        throw DecodingError.dataCorruptedError(forKey: .sbs, in: container, debugDescription: "bad widths")
      }
      self = .linear(sbs: sbs, bhs: bhs, bbs: bbs, quietLeft: quietLeft, quietRight: quietRight)
    } else {
      let size = try container.decode(Int.self, forKey: .size)
      let pixs = try container.decode([UInt8].self, forKey: .pixs)
      let quiet = try container.decode(Int.self, forKey: .quiet)
      guard size > 0, !pixs.isEmpty, pixs.count % size == 0, quiet >= 0 else {
        throw DecodingError.dataCorruptedError(forKey: .pixs, in: container, debugDescription: "bad matrix")
      }
      self = .matrix(size: size, pixs: pixs, quiet: quiet)
    }
  }

  public var isMatrix: Bool {
    if case .matrix = self { return true }
    return false
  }
}

/// A dark rectangle, in whole device pixels from the top left of the code's
/// white field (quiet zone included).
public struct PixelRect: Equatable, Sendable {
  public let x: Int
  public let y: Int
  public let width: Int
  public let height: Int

  public init(x: Int, y: Int, width: Int, height: Int) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
  }
}

/// What the card screen draws: the white field's size and its dark parts,
/// all in whole pixels so no bar edge falls between two (APP-652).
public struct BarcodeLayout: Equatable, Sendable {
  public let width: Int
  public let height: Int
  /// One module, in pixels.
  public let module: Int
  public let rects: [PixelRect]

  /// The smallest module a scanner is asked to read, in pixels. A code that
  /// only fits smaller is shown as its number.
  public static let minimumModule = 1

  /// Fits `barcode` in `maxWidth` × `maxHeight` pixels. A linear code is as
  /// tall as `barHeight` allows; a matrix code keeps its modules square.
  /// Nil when even one pixel per module does not fit.
  public static func fit(
    _ barcode: WatchBarcode, maxWidth: Int, maxHeight: Int, barHeight: Int? = nil
  ) -> BarcodeLayout? {
    switch barcode {
    case .linear(let sbs, let bhs, let bbs, let quietLeft, let quietRight):
      let modules = quietLeft + sbs.reduce(0, +) + quietRight
      let module = maxWidth / max(modules, 1)
      guard module >= minimumModule else { return nil }
      let height = min(maxHeight, barHeight ?? maxHeight)
      guard height > 0 else { return nil }
      let tallest = bhs.max() ?? 0
      var rects: [PixelRect] = []
      var x = quietLeft * module
      for (index, width) in sbs.enumerated() {
        if index % 2 == 0 {
          let bar = index / 2
          // Relative heights; a flat code (every bar the same) fills the height.
          let share = tallest > 0 && bar < bhs.count ? bhs[bar] / tallest : 1
          let foot = tallest > 0 && bar < bbs.count ? bbs[bar] / tallest : 0
          let barPixels = max(1, Int((Double(height) * share).rounded()))
          let footPixels = Int((Double(height) * foot).rounded())
          rects.append(
            PixelRect(
              x: x, y: max(0, height - footPixels - barPixels), width: width * module,
              height: min(barPixels, height)))
        }
        x += width * module
      }
      return BarcodeLayout(width: modules * module, height: height, module: module, rects: rects)

    case .matrix(let size, let pixs, let quiet):
      let rows = pixs.count / size
      let across = size + 2 * quiet
      let down = rows + 2 * quiet
      let module = min(maxWidth / max(across, 1), maxHeight / max(down, 1))
      guard module >= minimumModule else { return nil }
      var rects: [PixelRect] = []
      for row in 0..<rows {
        // One rectangle per run of dark modules in a row.
        var column = 0
        while column < size {
          guard pixs[row * size + column] != 0 else {
            column += 1
            continue
          }
          let start = column
          while column < size, pixs[row * size + column] != 0 { column += 1 }
          rects.append(
            PixelRect(
              x: (quiet + start) * module, y: (quiet + row) * module, width: (column - start) * module,
              height: module))
        }
      }
      return BarcodeLayout(width: across * module, height: down * module, module: module, rects: rects)
    }
  }
}
