import Foundation

/// What a widget shows before its own content (APP-1102,
/// `designs/watch/widgets_final.md`): not paired, or paired with no usable
/// copy yet, or the content.
public enum Glance<Value: Equatable & Sendable>: Equatable, Sendable {
  /// Unpaired, revoked, or never synced: "Open Gather op je iPhone".
  case notPaired
  /// Paired, but the watch app holds no current copy: "Open Gather op je watch".
  case waiting
  case ready(Value)

  public static func of(paired: Bool, _ value: Value?) -> Glance {
    guard paired else { return .notPaired }
    return value.map(Glance.ready) ?? .waiting
  }
}

// MARK: - Groceries

/// The grocery widget: the open count, the first items, the list's name.
public struct GroceriesGlance: Equatable, Sendable {
  public let count: Int
  /// Up to three, in the list's order.
  public let first: [String]
  public let listName: String?

  public init(_ answer: GroceryAnswer) {
    let open = answer.sections.flatMap(\.items)
    count = open.count
    first = open.prefix(3).map(\.title)
    listName = answer.list?.name
  }
}

// MARK: - Today

/// The Today, Next appointment, Dinner and Tasks widgets read one Today copy.
public struct TodayGlance: Equatable, Sendable {
  public enum Next: Equatable, Sendable {
    /// A timed appointment today that has not ended.
    case timed(title: String, startMinutes: Int, endMinutes: Int?, calendar: String?)
    /// An all-day one today: "Vandaag · Koningsdag".
    case allDay(title: String, calendar: String?)
    /// Today has none left: tomorrow's first.
    case tomorrow(title: String, startMinutes: Int?, allDay: Bool)
  }

  /// Timed appointments still to come or under way.
  public let eventsLeft: Int
  public let tasks: Int
  public let overdue: Int
  public let firstTask: String?
  public let next: Next?
  /// Tonight's meal, or nil when none is planned.
  public let dinner: String?

  /// Appointments and tasks left: the round Today widget's number.
  public var left: Int { eventsLeft + tasks }

  /// The copy as of `now`, or nil when it is of another day: the watch was
  /// not opened since midnight.
  public init?(_ day: TodayDay, at now: Date) {
    guard day.isCurrent(now: now) else { return nil }
    let minute = Self.minuteOfDay(now, timeZone: day.timeZone)
    let timed = day.events.filter { !$0.allDay && ($0.endMinutes ?? $0.startMinutes ?? 0) > minute }
    eventsLeft = timed.count
    tasks = day.tasks.count
    overdue = day.tasks.filter(\.overdue).count
    firstTask = day.tasks.first?.title
    dinner = day.meals.first { $0.slot == "dinner" }?.title
    if let event = timed.first, let start = event.startMinutes {
      next = .timed(title: event.title, startMinutes: start, endMinutes: event.endMinutes, calendar: event.calendarName)
    } else if let event = day.events.first(where: \.allDay) {
      next = .allDay(title: event.title, calendar: event.calendarName)
    } else if let event = day.tomorrow {
      next = .tomorrow(title: event.title, startMinutes: event.startMinutes, allDay: event.allDay)
    } else {
      next = nil
    }
  }

  /// The moments the Today widgets change: now, each start and end still
  /// ahead today, midnight, when the copy goes stale, and the end of
  /// tomorrow's first appointment, which the Next widget keeps after midnight.
  public static func timeline(from now: Date, day: TodayDay?) -> [Date] {
    guard let day, let midnight = moment(day.date, minutes: 24 * 60, timeZone: day.timeZone) else { return [now] }
    let carried = carriedUntil(day).flatMap { $0 > now ? [$0] : nil } ?? []
    guard day.isCurrent(now: now) else { return [now] + carried }
    let edges = day.events.filter { !$0.allDay }.flatMap { [$0.startMinutes, $0.endMinutes].compactMap { $0 } }
    let ahead = Set(edges.compactMap { moment(day.date, minutes: $0, timeZone: day.timeZone) }).filter {
      $0 > now && $0 < midnight
    }
    return [now] + ahead.sorted() + [midnight] + carried
  }

  /// After midnight the copy is of yesterday, but it still knows today's first
  /// appointment: the Next widget keeps showing it until it ends.
  public static func nextAfterMidnight(_ day: TodayDay, at now: Date) -> Next? {
    guard let event = day.tomorrow, let until = carriedUntil(day), now < until,
      let midnight = moment(day.date, minutes: 24 * 60, timeZone: day.timeZone), now >= midnight
    else { return nil }
    if event.allDay { return .allDay(title: event.title, calendar: event.calendarName) }
    guard let start = event.startMinutes else { return nil }
    return .timed(title: event.title, startMinutes: start, endMinutes: event.endMinutes, calendar: event.calendarName)
  }

  /// When tomorrow's first appointment stops being news: its end, its start
  /// without one, or the end of tomorrow when it lasts all day.
  static func carriedUntil(_ day: TodayDay) -> Date? {
    guard let event = day.tomorrow else { return nil }
    let minutes = event.allDay ? 24 * 60 : (event.endMinutes ?? event.startMinutes)
    guard let minutes else { return nil }
    return moment(day.date, minutes: 24 * 60 + minutes, timeZone: day.timeZone)
  }

  static func calendar(_ timeZone: String?) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
    return calendar
  }

  static func minuteOfDay(_ moment: Date, timeZone: String?) -> Int {
    let parts = calendar(timeZone).dateComponents([.hour, .minute], from: moment)
    return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
  }

  /// The wall-clock time `minutes` after the start of `date` (`YYYY-MM-DD`)
  /// in the Group's zone: 540 is 09:00 also on a daylight-saving day, and
  /// 1440 is the next midnight. Minutes past 1440 fall on the next day.
  static func moment(_ date: String, minutes: Int, timeZone: String?) -> Date? {
    let parts = date.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    let calendar = calendar(timeZone)
    guard let start = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])),
      let day = calendar.date(byAdding: .day, value: minutes / (24 * 60), to: start)
    else { return nil }
    let rest = minutes % (24 * 60)
    let ymd = calendar.dateComponents([.year, .month, .day], from: day)
    return calendar.date(
      from: DateComponents(year: ymd.year, month: ymd.month, day: ymd.day, hour: rest / 60, minute: rest % 60))
  }
}

// MARK: - Loyalty card

/// The loyalty-card widget for the card picked for it.
public enum CardGlance: Equatable, Sendable {
  /// The Group has no cards: "Voeg kaarten toe op je iPhone".
  case noCards
  /// No card picked yet: "Kies een kaart".
  case notChosen
  /// The picked card is no longer in the Group: "Kaart niet gevonden".
  case gone
  case card(LoyaltyCard)

  public init(_ answer: CardsAnswer, chosen: String?) {
    if answer.cards.isEmpty {
      self = .noCards
    } else if let chosen {
      self = answer.cards.first { $0.id == chosen }.map(CardGlance.card) ?? .gone
    } else {
      self = .notChosen
    }
  }

  /// One or two letters for a card without a logo: "AH", "AM".
  public static func initials(_ storeName: String) -> String {
    let words = storeName.split(whereSeparator: { $0 == " " || $0 == "-" }).filter { $0.first?.isLetter == true }
    let letters = words.count > 1 ? words.prefix(2).compactMap(\.first) : Array(storeName.filter(\.isLetter).prefix(2))
    return String(letters).uppercased()
  }
}

/// The links a widget opens in the watch app.
public enum WidgetLink: Equatable, Sendable {
  public static let scheme = "gather-watch"

  case module(String)
  case card(String)

  public var url: URL {
    switch self {
    case .module(let id): return URL(string: "\(Self.scheme)://module/\(Self.safe(id))")!
    case .card(let id): return URL(string: "\(Self.scheme)://card/\(Self.safe(id))")!
    }
  }

  public init?(_ url: URL) {
    guard url.scheme == Self.scheme, let host = url.host else { return nil }
    let id = url.pathComponents.dropFirst().first ?? ""
    guard !id.isEmpty, id == Self.safe(id) else { return nil }
    switch host {
    case "module": self = .module(id)
    case "card": self = .card(id)
    default: return nil
    }
  }

  /// Ids are letters, digits, `_` and `-`, at most 64.
  static func safe(_ id: String) -> String {
    String(id.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }.prefix(64))
  }
}
