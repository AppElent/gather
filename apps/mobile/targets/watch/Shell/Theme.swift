import SwiftUI

/// The approved watch look (`designs/watch/`): dark on black, colour only on
/// tiles and check rings, numerals in ink.
enum Theme {
  static let ink = Color(red: 0xF1 / 255, green: 0xF3 / 255, blue: 0xF1 / 255)
  static let muted = Color(red: 0xA0 / 255, green: 0xA8 / 255, blue: 0xA4 / 255)
  static let row = Color(red: 0x1B / 255, green: 0x1E / 255, blue: 0x1D / 255)
  static let button = Color(red: 0x26 / 255, green: 0x2A / 255, blue: 0x28 / 255)
  static let accent = Color(red: 0x6F / 255, green: 0xD6 / 255, blue: 0xCD / 255)
  static let teal = Color(red: 0x0B / 255, green: 0x7C / 255, blue: 0x75 / 255)
  static let amber = Color(red: 0xD9 / 255, green: 0x9B / 255, blue: 0x2B / 255)
  static let onAmber = Color(red: 0x2B / 255, green: 0x1F / 255, blue: 0x06 / 255)
  /// Touch targets are at least this tall.
  static let minTarget: CGFloat = 44
}
