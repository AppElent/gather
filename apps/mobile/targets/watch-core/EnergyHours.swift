import Foundation

/// Both lists share the same scale, including Now and every published hour
/// after it. The chart keeps its own full-day scale.
struct EnergyHours {
  enum ClockChange { case forward, back }

  struct Row {
    let bar: EnergyDayChart.Bar
    let tomorrow: Bool
    let startsTomorrow: Bool
    let change: ClockChange?
  }

  let all: [Row]
  var coming: ArraySlice<Row> { all.dropFirst().prefix(6) }
  var hasMore: Bool { all.count > coming.count + 1 }

  private let low: Double
  private let span: Double

  init(today: EnergyDayChart, tomorrow: EnergyDayChart?, timeZone: TimeZone = .current) {
    let remaining = today.bars.filter { $0.kind != .past }
    let bars = remaining + (tomorrow?.bars ?? [])
    let minimum = min(0, bars.map(\.price).min() ?? 0)
    low = minimum
    span = max(0, bars.map(\.price).max() ?? 0) - minimum

    // Compare offsets, not clock labels. The two 02:00 rows have distinct starts.
    all = bars.enumerated().map { index, bar in
      var change: ClockChange?
      if index > 0 {
        let before = timeZone.secondsFromGMT(for: bars[index - 1].start)
        let after = timeZone.secondsFromGMT(for: bar.start)
        if before != after { change = after > before ? .forward : .back }
      }
      return Row(bar: bar, tomorrow: index >= remaining.count, startsTomorrow: index == remaining.count, change: change)
    }
  }

  func zero(in width: Double) -> Double { span > 0 ? -low / span * width : 0 }

  func frame(_ bar: EnergyDayChart.Bar, in width: Double) -> (left: Double, width: Double) {
    let origin = zero(in: width)
    guard bar.price != 0 else { return (origin, 0) }
    let size = EnergyBarScale.size(bar.price, span: span, in: width)
    if bar.price < 0 {
      let length = min(origin, size)
      return (origin - length, length)
    }
    return (origin, min(width - origin, size))
  }
}
