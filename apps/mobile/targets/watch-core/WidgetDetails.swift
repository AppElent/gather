import Foundation

enum PinGlance: Equatable, Sendable {
  case empty, removed
  case note(TodayDay.Pin, total: Int?)

  init(_ pins: [TodayDay.Pin], selected: String?) {
    if let selected {
      self = pins.first { $0.id == selected }.map { .note($0, total: nil) } ?? .removed
    } else if let first = pins.first {
      self = .note(first, total: pins.count > 1 ? pins.count : nil)
    } else {
      self = .empty
    }
  }
}

struct DinnerGlance: Equatable, Sendable {
  let title: String?
  // A date distinguishes an empty tomorrow from a day beyond the snapshot.
  let tomorrow: TodayDay.NextDinner?
  let weekday: Date?
  let timeZone: String?

  static func timeline(_ day: TodayDay?, from now: Date) -> [Date] {
    guard let day else { return [now] }
    return [now] + [1200, 1440, 2640, 2880].compactMap {
      TodayGlance.moment(day.date, minutes: $0, timeZone: day.timeZone)
    }.filter { $0 > now }
  }

  static func at(_ now: Date, day: TodayDay) -> Self? {
    let date = TodayDay.isoDate(now, timeZone: day.timeZone)
    let calendar = TodayGlance.calendar(day.timeZone)
    let evening = calendar.component(.hour, from: now) >= 20
    if day.date == date && (!evening || day.nextDinner == nil) {
      return Self(title: day.meals.first { $0.slot == "dinner" }?.title,
        tomorrow: day.nextDinner, weekday: nil, timeZone: day.timeZone)
    }
    guard let next = day.nextDinner else { return nil }
    if date == next.date && !evening {
      return Self(title: next.title, tomorrow: nil, weekday: nil, timeZone: day.timeZone)
    }
    guard date == day.date && evening else { return nil }
    return Self(title: next.title, tomorrow: nil, weekday: calendar.date(byAdding: .day, value: 1, to: now),
      timeZone: day.timeZone)
  }
}

enum UsageGlance: Equatable, Sendable {
  case noMeter, manual, noHours(early: Bool), stale(Date), measured(EnergyUsageDay)

  static var calendar: Calendar { TodayGlance.calendar("Europe/Amsterdam") }

  static func timeline(from now: Date) -> [Date] {
    let start = calendar.startOfDay(for: now)
    return [now] + [calendar.date(bySettingHour: 3, minute: 0, second: 0, of: start),
      calendar.date(byAdding: .day, value: 1, to: start)].compactMap { $0 }.filter { $0 > now }
  }

  static func at(_ now: Date, copy: EnergyCopy) -> Self {
    switch EnergyUsageScreen.at(now, copy: copy) {
    case nil: return .noMeter
    case .meterReadingsOnly: return .manual
    case .stale(let date): return .stale(date)
    case .day(let day):
      return day.until == nil ? .noHours(early: calendar.component(.hour, from: now) < 3) : .measured(day)
    }
  }
}
