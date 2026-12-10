import Foundation

/// The watch app's last `/watch/v1/energy` answer and when it was fetched: the
/// same App Group copy the electricity widget reads (`SharedSnapshot.energy`).
public struct EnergyCopy: Equatable, Sendable {
  public let answer: EnergyAnswer
  public let fetchedAt: Date

  public init(answer: EnergyAnswer, fetchedAt: Date) {
    self.answer = answer
    self.fetchedAt = fetchedAt
  }
}

/// One day's chart on the Energy screen (APP-1192, `designs/watch/W1192_final.md`):
/// every hour of the day, 00 to 24.
public struct EnergyDayChart: Equatable, Sendable {
  public struct Bar: Equatable, Sendable {
    public enum Kind: Equatable, Sendable {
      /// Before the hour now: dimmed.
      case past
      /// In the day's cheapest block: filled ink.
      case cheapest
      case other
    }

    public let start: Date
    /// Euro per kWh.
    public let price: Double
    /// `.cheapest` or `.other` for the hour now, never `.past`.
    public let kind: Kind
    /// The hour now: an ink outline with a mark under it, over its fill, so
    /// inside the cheapest block it is both filled and outlined.
    public let current: Bool
  }

  public let bars: [Bar]
  /// The day's cheapest block and the average of its hours, for VoiceOver.
  public let cheapest: EnergyBlock?
  /// The day's dearest hour, for VoiceOver.
  public let dearest: Bar?

  /// Bars scale over the hours shown and zero; a negative price hangs under
  /// zero, so on a day below zero throughout the scale still reaches it.
  public var low: Double { min(0, bars.map(\.price).min() ?? 0) }
  public var high: Double { max(0, bars.map(\.price).max() ?? 0) }
  public var hasNegative: Bool { bars.contains { $0.price < 0 } }

  /// The zero line's distance from the top of a chart of `height` points: its
  /// foot, unless a price is negative.
  public func zero(in height: Double) -> Double {
    high > low ? height * high / (high - low) : height
  }

  /// A bar's top and height in a chart of `height` points: it stands on the
  /// zero line, or hangs under it with a negative price.
  public func frame(_ bar: Bar, in height: Double) -> (top: Double, height: Double) {
    let size = EnergyBarScale.size(bar.price, span: high - low, in: height)
    let zero = zero(in: height)
    return (bar.price < 0 ? zero : zero - size, size)
  }

  /// The axis under the bars (`EnergyAxisLabel.under`).
  public func axis(in timeZone: TimeZone = .current) -> [EnergyAxisLabel] {
    EnergyAxisLabel.under(bars.map(\.start), in: timeZone)
  }
}

/// An hour a day chart's axis names, under the bar that starts at it.
public struct EnergyAxisLabel: Equatable, Sendable {
  /// 0, 6, 12 or 18 on the watch's clock.
  public let hour: Int
  /// The bar it sits under.
  public let index: Int

  /// 00, 06, 12 and 18 under the bars that start then on the watch's clock,
  /// the clock the screen writes every other time in, so away from Amsterdam
  /// the axis and the written hours agree. A clock-change day has 23 or 25
  /// bars, so an hour is not a bar's index.
  static func under(_ starts: [Date], in timeZone: TimeZone) -> [EnergyAxisLabel] {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone
    return [0, 6, 12, 18].compactMap { hour in
      starts.firstIndex { calendar.component(.hour, from: $0) == hour }.map { EnergyAxisLabel(hour: hour, index: $0) }
    }
  }
}

/// A run of cheapest hours and the average price over them.
public struct EnergyBlock: Equatable, Sendable {
  public let interval: DateInterval
  /// Euro per kWh: the average of the block's hours, computed on the watch.
  public let average: Double

  public var cents: Int { EnergyPrice.cents(average) }
}

/// The cheapest-block line under today's chart.
public struct EnergyBlockLine: Equatable, Sendable {
  public enum Title: Equatable, Sendable {
    /// "Goedkoopst vandaag": today's block is still to come.
    case today
    /// "Nu het goedkoopst, tot 17:00": inside today's block.
    case now(until: Date)
    /// "Goedkoopst morgen": today's block has passed and tomorrow's is known.
    case tomorrow
  }

  public let title: Title
  public let block: EnergyBlock
}

public enum EnergyBasis: Equatable, Sendable {
  /// A dynamic contract: incl. VAT and energy tax.
  case allIn
  /// The market price, excl. VAT and taxes.
  case market
}

/// What the screen draws while the copy holds the hour now.
public struct EnergyPrices: Equatable, Sendable {
  /// The hour now, "Nu · 11:00–12:00".
  public let hour: DateInterval
  /// Euro per kWh.
  public let price: Double
  public let judgement: EnergyJudgement
  /// The day that holds the hour now.
  public let today: EnergyDayChart
  /// Left out once today's block has passed and tomorrow is not known.
  public let block: EnergyBlockLine?
  /// While the price now is below zero: when that run of hours ends.
  public let negativeUntil: Date?
  /// Nil until tomorrow's prices are published.
  public let tomorrow: EnergyDayChart?
  public let basis: EnergyBasis?
  public let fetchedAt: Date

  public var cents: Int { EnergyPrice.cents(price) }
}

/// The Energy screen's state at a moment, from the App Group copy.
public enum EnergyScreen: Equatable, Sendable {
  /// The Group has no address.
  case noAddress
  /// An address, but no price source or no prices for today.
  case noPrices
  /// The copy no longer holds the hour now.
  case stale(fetchedAt: Date)
  case prices(EnergyPrices)

  static let hour: TimeInterval = 3600

  public static func at(_ now: Date, copy: EnergyCopy) -> EnergyScreen {
    let answer = copy.answer
    guard answer.address else { return .noAddress }
    guard answer.today != nil else { return .noPrices }
    let days = [answer.today, answer.tomorrow].compactMap { $0 }
    let at = now.timeIntervalSince1970 * 1000
    func holdsNow(_ hour: EnergyAnswer.Hour) -> Bool { hour.start <= at && at < hour.start + Self.hour * 1000 }
    guard let dayIndex = days.firstIndex(where: { $0.hours.contains(where: holdsNow) }),
      let current = days[dayIndex].hours.first(where: holdsNow)
    else { return .stale(fetchedAt: copy.fetchedAt) }
    let today = days[dayIndex]
    let next = days.indices.contains(dayIndex + 1) ? days[dayIndex + 1] : nil

    // Today's block while it lasts, then tomorrow's once known.
    let todayBlock = block(of: today)
    let nextBlock = next.flatMap(block(of:))
    let line: EnergyBlockLine?
    if let todayBlock, todayBlock.interval.end > now {
      line = EnergyBlockLine(
        title: todayBlock.interval.start <= now ? .now(until: todayBlock.interval.end) : .today, block: todayBlock)
    } else if let nextBlock {
      line = EnergyBlockLine(title: .tomorrow, block: nextBlock)
    } else {
      line = nil
    }

    let hours = days[dayIndex...].flatMap(\.hours)
    var negativeUntil: Date?
    if current.price < 0, let index = hours.firstIndex(of: current) {
      let end = hours[index...].firstIndex { $0.price >= 0 }
      negativeUntil = date((end.map { hours[$0].start }) ?? (hours[hours.count - 1].start + Self.hour * 1000))
    }

    return .prices(
      EnergyPrices(
        hour: DateInterval(start: date(current.start), duration: Self.hour), price: current.price,
        judgement: EnergyJudgement(rawValue: current.judgement) ?? .average,
        today: chart(today, now: at), block: line, negativeUntil: negativeUntil,
        tomorrow: next.map { chart($0, now: nil) },
        basis: answer.basis == "allIn" ? .allIn : answer.basis == "market" ? .market : nil,
        fetchedAt: copy.fetchedAt))
  }

  /// A day's bars: past hours dimmed, the cheapest block filled, the hour
  /// now outlined, inside the block too. `now` is nil for tomorrow, which has
  /// no past and no hour now.
  static func chart(_ day: EnergyAnswer.Day, now: Double?) -> EnergyDayChart {
    let bars = day.hours.map { hour -> EnergyDayChart.Bar in
      let end = hour.start + Self.hour * 1000
      let current = now.map { hour.start <= $0 && $0 < end } ?? false
      let kind: EnergyDayChart.Bar.Kind
      if let now, end <= now {
        kind = .past
      } else if let cheapest = day.cheapest, cheapest.start <= hour.start, hour.start < cheapest.end {
        kind = .cheapest
      } else {
        kind = .other
      }
      return EnergyDayChart.Bar(start: date(hour.start), price: hour.price, kind: kind, current: current)
    }
    let dearest = bars.max { $0.price < $1.price }
    return EnergyDayChart(bars: bars, cheapest: block(of: day), dearest: dearest)
  }

  /// The day's cheapest block with the average of its hours; nil without one.
  static func block(of day: EnergyAnswer.Day) -> EnergyBlock? {
    guard let cheapest = day.cheapest, cheapest.end > cheapest.start else { return nil }
    let prices = day.hours.filter { cheapest.start <= $0.start && $0.start < cheapest.end }.map(\.price)
    guard !prices.isEmpty else { return nil }
    return EnergyBlock(
      interval: DateInterval(start: date(cheapest.start), end: date(cheapest.end)),
      average: prices.reduce(0, +) / Double(prices.count))
  }

  static func date(_ milliseconds: Double) -> Date { Date(timeIntervalSince1970: milliseconds / 1000) }
}

/// The start list's one-line summary for Energy, from the local copy.
public enum EnergyRowSummary: Equatable, Sendable {
  /// "Nog geen prijzen": no copy yet, no address, or no prices.
  case noPrices
  /// "Prijzen verouderd".
  case stale
  /// "29 ct · gemiddeld".
  case price(cents: Int, judgement: EnergyJudgement)

  public static func at(_ now: Date, copy: EnergyCopy?) -> EnergyRowSummary {
    guard let copy else { return .noPrices }
    switch EnergyScreen.at(now, copy: copy) {
    case .noAddress, .noPrices: return .noPrices
    case .stale: return .stale
    case .prices(let prices): return .price(cents: prices.cents, judgement: prices.judgement)
    }
  }
}

public enum EnergyPrice {
  /// Euro per kWh in whole cents, as the widgets and the screen write it.
  public static func cents(_ price: Double) -> Int { Int((price * 100).rounded()) }
}
