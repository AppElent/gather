import Foundation

/// `GET /watch/v1/energy` (APP-1102): the address's electricity prices per
/// hour, today and tomorrow, each hour judged against its day's average, and
/// each day's cheapest block. Times are milliseconds since 1970.
public struct EnergyAnswer: Codable, Equatable, Sendable {
  public struct Hour: Codable, Equatable, Sendable {
    public let start: Double
    /// Euro per kWh, all-in with a dynamic contract, else the market price.
    public let price: Double
    /// `cheap`, `average` or `expensive`.
    public let judgement: String

    public init(start: Double, price: Double, judgement: String) {
      self.start = start
      self.price = price
      self.judgement = judgement
    }
  }

  public struct Block: Codable, Equatable, Sendable {
    public let start: Double
    public let end: Double

    public init(start: Double, end: Double) {
      self.start = start
      self.end = end
    }
  }

  public struct Day: Codable, Equatable, Sendable {
    public let day: String
    public let average: Double
    public let cheapest: Block?
    public let hours: [Hour]

    public init(day: String, average: Double, cheapest: Block?, hours: [Hour]) {
      self.day = day
      self.average = average
      self.cheapest = cheapest
      self.hours = hours
    }
  }

  /// Today's usage and costs so far (APP-1316), the phone's day.
  public struct Usage: Codable, Equatable, Sendable {
    public struct Hour: Codable, Equatable, Sendable {
      public let start: Double
      /// Nil for an hour without data.
      public let consumptionKwh: Double?
      /// Nil without solar, or without data.
      public let solarKwh: Double?
    }

    /// What the address measures besides its grid import.
    public struct Channels: Codable, Equatable, Sendable {
      public let solar: Bool
      public let battery: Bool
      public let gridExport: Bool
      public let gas: Bool
    }

    /// The Amsterdam day, `YYYY-MM-DD`.
    public let day: String
    /// False with typed meter readings alone, which have no hours.
    public let hasHourly: Bool
    /// The end of the last hour with data; nil while today has none.
    public let throughHour: Double?
    public let channels: Channels
    public let consumptionKwh: Double
    public let importKwh: Double
    public let exportKwh: Double
    /// The day's total, fixed costs and gas included; nil unless `costStatus`
    /// is `ok`.
    public let costCents: Double?
    /// `ok`, `noData`, `noContract` or `noPrices`.
    public let costStatus: String
    /// Every hour of the day, 23 or 25 of them when the clock changes.
    public let hours: [Hour]
    /// The label of the source that measures the import, and its last sync.
    public let source: String?
    public let updatedAt: Double?
  }

  public let version: Int
  /// False while the Group has no address.
  public let address: Bool
  public let basis: String?
  public let today: Day?
  public let tomorrow: Day?
  /// Nil without an electricity meter, and in a copy from before APP-1316.
  public let usage: Usage?

  public init(
    version: Int = 1, address: Bool, basis: String? = nil, today: Day?, tomorrow: Day?, usage: Usage? = nil
  ) {
    self.version = version
    self.address = address
    self.basis = basis
    self.today = today
    self.tomorrow = tomorrow
    self.usage = usage
  }
}

public enum EnergyJudgement: String, Equatable, Sendable {
  case cheap, average, expensive
}

/// One hour of the electricity widget (`W1102-Energie`, rectangular
/// `W1315-Energie`).
public struct EnergyMoment: Equatable, Sendable {
  public struct Bar: Equatable, Sendable {
    public let start: Date
    public let price: Double
    /// Filled ink: in the cheapest block.
    public let cheapest: Bool
    /// The hour now, whose price the widget shows: always the first bar. Drawn
    /// with a tick under it, and an ink outline unless it is filled.
    public let current: Bool
    /// The first hour of the next day: the bars leave a gap before it.
    public let newDay: Bool

    public init(start: Date, price: Double, cheapest: Bool, current: Bool, newDay: Bool = false) {
      self.start = start
      self.price = price
      self.cheapest = cheapest
      self.current = current
      self.newDay = newDay
    }
  }

  /// What the inline line says after the price.
  public enum Inline: Equatable, Sendable {
    /// "goedkoopst 14:00": the next cheapest block starts then.
    case cheapestAt(Date)
    /// "goedkoop tot 17:00": inside the cheapest block.
    case cheapUntil(Date)
    /// The price alone: today's block is over and tomorrow is not known.
    case none
  }

  public let hourStart: Date
  /// Euro per kWh.
  public let price: Double
  public let judgement: EnergyJudgement
  /// Up to eight hours from this one.
  public let bars: [Bar]
  /// Today's cheapest and dearest hour, for the gauge.
  public let low: Double
  public let high: Double
  /// The block the rectangular widget names: today's until it is over, then
  /// tomorrow's once known.
  public let block: DateInterval?
  /// The block's price: the mean of its hours, euro per kWh.
  public let blockPrice: Double?
  public let inline: Inline

  public init(
    hourStart: Date, price: Double, judgement: EnergyJudgement, bars: [Bar], low: Double, high: Double,
    block: DateInterval?, blockPrice: Double? = nil, inline: Inline
  ) {
    self.hourStart = hourStart
    self.price = price
    self.judgement = judgement
    self.bars = bars
    self.low = low
    self.high = high
    self.block = block
    self.blockPrice = blockPrice
    self.inline = inline
  }

  /// The price in whole cents, as the widgets write it.
  public var cents: Int { Self.cents(price) }
  /// The block's price in whole cents.
  public var blockCents: Int? { blockPrice.map(Self.cents) }
  /// A bar's height in a chart of `height` points, from zero to the dearest of
  /// the bars shown, also when they run into tomorrow. A price at or below
  /// zero keeps the smallest bar, as on the phone (`energyPriceHeights`).
  public func barHeight(_ bar: Bar, in height: Double) -> Double {
    EnergyBarScale.size(max(0, bar.price), span: bars.map(\.price).max() ?? 0, in: height)
  }

  static func cents(_ euro: Double) -> Int { Int((euro * 100).rounded()) }
}

/// Price bars scale from zero, so half the price is half the height (APP-1445).
enum EnergyBarScale {
  /// The smallest bar, in points, so every hour has one to see.
  static let minimum = 2.0

  /// The size of a bar for `price` where `span` euro fills `height` points.
  static func size(_ price: Double, span: Double, in height: Double) -> Double {
    guard span > 0 else { return minimum }
    return max(minimum, height * abs(price) / span)
  }
}

public enum EnergyGlance: Equatable, Sendable {
  case notPaired
  /// Paired, but the watch app has no price copy yet.
  case waiting
  /// No address, no price source, or no prices for today.
  case noPrices
  /// The copy no longer holds the hour now: the watch app has not synced.
  case stale(fetchedAt: Date)
  case price(EnergyMoment)

  /// The widget's kind, for the extension that draws it and the watch app that
  /// tells watchOS its clues changed.
  public static let widgetKind = "energy"

  static let hour: TimeInterval = 3600
  /// Bars on the rectangular widget.
  static let barCount = 8

  public static func at(_ now: Date, answer: EnergyAnswer?, fetchedAt: Date?, paired: Bool) -> EnergyGlance {
    guard paired else { return .notPaired }
    guard let answer else { return .waiting }
    let days = [answer.today, answer.tomorrow].compactMap { $0 }
    if !answer.address || days.isEmpty { return .noPrices }
    let hours = days.flatMap(\.hours)
    let at = now.timeIntervalSince1970 * 1000
    guard let index = hours.firstIndex(where: { $0.start <= at && at < $0.start + hour * 1000 }),
      let day = days.first(where: { $0.hours.contains(hours[index]) })
    else { return fetchedAt.map(EnergyGlance.stale) ?? .waiting }
    let current = hours[index]
    let blocks = days.compactMap(\.cheapest)
    func inBlock(_ start: Double) -> Bool { blocks.contains { $0.start <= start && start < $0.end } }
    let firstOfDays = Set(days.dropFirst().compactMap { $0.hours.first?.start })
    let bars = hours[index..<min(hours.count, index + barCount)].map { hour in
      EnergyMoment.Bar(
        start: date(hour.start), price: hour.price, cheapest: inBlock(hour.start), current: hour == current,
        newDay: hour != current && firstOfDays.contains(hour.start))
    }
    // Today's block while it lasts, then tomorrow's; tomorrow is the second day.
    let upcoming = blocks.first { $0.end > at }
    let inline: EnergyMoment.Inline =
      upcoming.map { $0.start <= at ? .cheapUntil(date($0.end)) : .cheapestAt(date($0.start)) } ?? .none
    let blockPrice = upcoming.flatMap { block -> Double? in
      let inside = hours.filter { block.start <= $0.start && $0.start < block.end }.map(\.price)
      return inside.isEmpty ? nil : inside.reduce(0, +) / Double(inside.count)
    }
    let prices = day.hours.map(\.price)
    return .price(
      EnergyMoment(
        hourStart: date(current.start), price: current.price,
        judgement: EnergyJudgement(rawValue: current.judgement) ?? .average,
        bars: Array(bars), low: prices.min() ?? current.price, high: prices.max() ?? current.price,
        block: upcoming.map { DateInterval(start: date($0.start), end: date($0.end)) }, blockPrice: blockPrice,
        inline: inline))
  }

  /// The moments the widget changes: now, every hour the copy holds after
  /// it, and the end of the last one, when the copy goes stale.
  public static func timeline(from now: Date, answer: EnergyAnswer?) -> [Date] {
    let starts = [answer?.today, answer?.tomorrow].compactMap { $0 }.flatMap(\.hours).map { date($0.start) }
    var dates = [now]
    dates += starts.filter { $0 > now }
    if let last = starts.last, last.addingTimeInterval(hour) > now { dates.append(last.addingTimeInterval(hour)) }
    return dates
  }

  /// When the Smart Stack should bring the widget up (APP-1450): each known
  /// cheapest block that has not ended, from an hour before its start.
  public static func relevantIntervals(from now: Date, answer: EnergyAnswer?, paired: Bool) -> [DateInterval] {
    guard paired, let answer, answer.address else { return [] }
    return [answer.today, answer.tomorrow].compactMap { $0?.cheapest }
      .filter { $0.start < $0.end && date($0.end) > now }
      .map { DateInterval(start: date($0.start).addingTimeInterval(-hour), end: date($0.end)) }
  }

  static func date(_ milliseconds: Double) -> Date { Date(timeIntervalSince1970: milliseconds / 1000) }
}
