import Foundation

/// Today's hours on Energy's second page (APP-1316,
/// `designs/watch/W1316_final.md`): usage above the line, solar under it, both
/// from zero on one scale.
public struct EnergyUsageChart: Equatable, Sendable {
  public struct Bar: Equatable, Sendable {
    public let start: Date
    /// kWh; nil for an hour without data.
    public let usage: Double?
    /// kWh; nil without solar, or without data.
    public let solar: Double?
    /// After the last hour with data: a stub on the line. A gap before it stays
    /// empty.
    public let coming: Bool
    /// The hour now, with a mark under it.
    public let current: Bool
  }

  public let bars: [Bar]
  /// The address has solar, so the chart has a lower half.
  public let hasSolar: Bool

  /// The hour with the highest usage, for VoiceOver.
  public var highest: Bar? {
    bars.filter { $0.usage != nil }.max { ($0.usage ?? 0) < ($1.usage ?? 0) }
  }
  /// The hour with the most solar, for VoiceOver; nil while the sun gave none.
  public var sunniest: Bar? {
    bars.filter { ($0.solar ?? 0) > 0 }.max { ($0.solar ?? 0) < ($1.solar ?? 0) }
  }

  /// The smallest share of the chart either half keeps, so a cloudy day still
  /// has a lower half and a sunny one an upper half.
  static let smallestHalf = 0.28

  private var most: Double { max(0, bars.compactMap(\.usage).max() ?? 0) }
  private var sun: Double { max(0, bars.compactMap(\.solar).max() ?? 0) }

  /// The line's distance from the top of a chart of `height` points: its foot
  /// without solar, else where the two halves need it.
  public func line(in height: Double) -> Double {
    guard hasSolar else { return height }
    let share = most + sun > 0 ? most / (most + sun) : 1
    return height * min(1 - Self.smallestHalf, max(Self.smallestHalf, share))
  }

  /// A bar's usage above the line and solar under it, in a chart of `height`
  /// points. Nil draws nothing: no data, or an hour without sun.
  public func sizes(_ bar: Bar, in height: Double) -> (usage: Double?, solar: Double?) {
    let line = line(in: height)
    var scale = Double.infinity
    if most > 0 { scale = line / most }
    if sun > 0 { scale = min(scale, (height - line) / sun) }
    func size(_ kwh: Double) -> Double {
      kwh > 0 ? max(EnergyBarScale.minimum, kwh * scale) : EnergyBarScale.minimum
    }
    return (bar.usage.map(size), bar.solar.flatMap { $0 > 0 ? size($0) : nil })
  }

  /// The axis under the bars, as under the price bars.
  public func axis(in timeZone: TimeZone = .current) -> [EnergyAxisLabel] {
    EnergyAxisLabel.under(bars.map(\.start), in: timeZone)
  }
}

/// What the page draws while the copy is of today.
public struct EnergyUsageDay: Equatable, Sendable {
  public enum Cost: Equatable, Sendable {
    /// Whole cents, below zero when the address earned money.
    case cents(Int)
    case noContract
    case noPrices
    /// No data to count, with nothing to do about it.
    case unknown
  }

  /// "Vandaag tot 11:00": the end of the last hour with data, so the hour now
  /// never looks complete. Nil while today has none.
  public let until: Date?
  /// When the first hour ends, for "Het eerste uur verschijnt kort na 01:00."
  public let firstHourEnd: Date?
  /// The source gave nothing for over two hours when the copy was fetched.
  public let sourceBehind: Bool
  public let consumptionKwh: Double
  public let importKwh: Double
  /// Used without buying it; nil without solar or a battery.
  public let ownKwh: Double?
  /// Nil when the address cannot export.
  public let exportKwh: Double?
  public let cost: Cost
  /// The cost includes gas, so it is energy's, not electricity's.
  public let hasGas: Bool
  public let chart: EnergyUsageChart
  public let source: String?
  public let updatedAt: Date?
}

/// Energy's second page at a moment, from the App Group copy.
public enum EnergyUsageScreen: Equatable, Sendable {
  /// Typed meter readings alone: they have no hours.
  case meterReadingsOnly
  /// The copy is of an earlier day.
  case stale(fetchedAt: Date)
  case day(EnergyUsageDay)

  static let hour: TimeInterval = 3600
  /// How long after the last hour with data the source counts as behind.
  static let patience: TimeInterval = 2 * hour

  /// Nil when there is no second page: no electricity meter.
  public static func at(_ now: Date, copy: EnergyCopy) -> EnergyUsageScreen? {
    guard let usage = copy.answer.usage else { return nil }
    guard usage.hasHourly else { return .meterReadingsOnly }
    guard usage.day == amsterdamDay(now) else { return .stale(fetchedAt: copy.fetchedAt) }

    let until = usage.throughHour.map(date)
    let firstHourEnd = usage.hours.first.map { date($0.start).addingTimeInterval(hour) }
    // Against the copy's time, not now: a watch that is offline has an old
    // copy, not a broken source.
    let sourceBehind = (until ?? firstHourEnd).map { copy.fetchedAt > $0.addingTimeInterval(patience) } ?? false
    let bars = usage.hours.map { entry -> EnergyUsageChart.Bar in
      let start = date(entry.start)
      return EnergyUsageChart.Bar(
        start: start, usage: entry.consumptionKwh, solar: usage.channels.solar ? entry.solarKwh : nil,
        coming: entry.consumptionKwh == nil && until.map { start >= $0 } ?? true,
        current: start <= now && now < start.addingTimeInterval(hour))
    }
    let cost: EnergyUsageDay.Cost
    switch (usage.costStatus, usage.costCents) {
    case ("ok", let cents?): cost = .cents(Int(cents.rounded()))
    case ("noContract", _): cost = .noContract
    case ("noPrices", _): cost = .noPrices
    default: cost = .unknown
    }
    let channels = usage.channels
    return .day(
      EnergyUsageDay(
        until: until, firstHourEnd: firstHourEnd, sourceBehind: sourceBehind,
        consumptionKwh: usage.consumptionKwh, importKwh: usage.importKwh,
        ownKwh: channels.solar || channels.battery ? max(0, usage.consumptionKwh - usage.importKwh) : nil,
        exportKwh: channels.gridExport ? usage.exportKwh : nil, cost: cost, hasGas: channels.gas,
        chart: EnergyUsageChart(bars: bars, hasSolar: channels.solar), source: usage.source,
        updatedAt: usage.updatedAt.map(date)))
  }

  /// Days are Amsterdam days, as every price and meter day is.
  static func amsterdamDay(_ date: Date) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "Europe/Amsterdam") ?? .current
    let parts = calendar.dateComponents([.year, .month, .day], from: date)
    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }

  static func date(_ milliseconds: Double) -> Date { Date(timeIntervalSince1970: milliseconds / 1000) }
}
