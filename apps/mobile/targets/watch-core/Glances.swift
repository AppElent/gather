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
  public let selectedList: TodayDay.ListSummary?
  public let missingList: Bool
  public let next: Next?
  /// Tonight's meal, or nil when none is planned.
  public let dinner: String?

  /// Appointments and tasks left: the round Today widget's number.
  public var left: Int { eventsLeft + tasks }

  /// The copy as of `now`, or nil when it is of another day: the watch was
  /// not opened since midnight.
  public init?(_ day: TodayDay, at now: Date, listID: String? = nil) {
    guard day.isCurrent(now: now) else { return nil }
    // Compared as moments, not minutes of the day: in the hour that repeats
    // when the clocks go back, an appointment that ended stays ended.
    let timed = day.events.filter { event in
      guard !event.allDay,
        let end = Self.moment(day.date, minutes: event.endMinutes ?? event.startMinutes ?? 0, timeZone: day.timeZone)
      else { return false }
      return end > now
    }
    eventsLeft = timed.count
    if listID != nil && day.taskLists == nil { return nil }
    selectedList = day.taskLists?.first { $0.id == listID }
    missingList = listID != nil && selectedList == nil
    tasks = listID == nil ? day.tasks.count : selectedList?.open ?? 0
    overdue = Self.overdue(day, at: now, list: listID == nil ? nil : selectedList)
    firstTask = listID == nil ? day.tasks.first?.title : selectedList?.first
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

  /// Overdue tasks at `now`, of the day or of one list. A timed task the
  /// server sent as not yet overdue counts once its minute has passed
  /// (APP-1259). A list's tasks are known by its name, so when two lists share
  /// it, the list keeps the server's count.
  static func overdue(_ day: TodayDay, at now: Date, list: TodayDay.ListSummary?) -> Int {
    guard let list else { return day.tasks.filter { day.isOverdue($0, at: now) }.count }
    guard day.taskLists?.filter({ $0.name == list.name }).count == 1 else { return list.overdue }
    let since = day.tasks.filter { $0.listName == list.name && !$0.overdue && day.isOverdue($0, at: now) }
    return list.overdue + since.count
  }

  /// The moments the Today widgets change: now, each start and end still
  /// ahead today, the minute after each timed task falls due (it is overdue
  /// from then), midnight, when the copy goes stale, and the end of
  /// tomorrow's first appointment, which the Next widget keeps after midnight.
  public static func timeline(from now: Date, day: TodayDay?) -> [Date] {
    guard let day, let midnight = moment(day.date, minutes: 24 * 60, timeZone: day.timeZone) else { return [now] }
    let carried = carriedUntil(day).flatMap { $0 > now && $0 > midnight ? [$0] : nil } ?? []
    guard day.isCurrent(now: now) else { return [now] + carried }
    let events = day.events.filter { !$0.allDay }.flatMap { [$0.startMinutes, $0.endMinutes].compactMap { $0 } }
    let due = day.tasks.filter { $0.dueDate == day.date && !$0.overdue }.compactMap { $0.dueMinutes.map { $0 + 1 } }
    let edges = events + due
    let ahead = Set(edges.compactMap { moment(day.date, minutes: $0, timeZone: day.timeZone) }).filter {
      $0 > now && $0 < midnight
    }
    return [now] + ahead.sorted() + [midnight] + carried
  }

  /// What the Today widgets show at each moment of `timeline`: the glance,
  /// and for the Next widget, today's first appointment carried past midnight.
  public static func entries(from now: Date, day: TodayDay?, paired: Bool) -> [TodayEntryValue] {
    timeline(from: now, day: day).map { date in
      TodayEntryValue(
        date: date, glance: .of(paired: paired, day.flatMap { TodayGlance($0, at: date) }),
        carried: paired ? day.flatMap { nextAfterMidnight($0, at: date) } : nil)
    }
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

/// One Today timeline entry, without WidgetKit.
public struct TodayEntryValue: Equatable, Sendable {
  public let date: Date
  public let glance: Glance<TodayGlance>
  /// After midnight, before the watch app synced: today's first appointment
  /// from yesterday's copy, for the Next widget only.
  public let carried: TodayGlance.Next?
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
  /// Energy's second page, today's usage (APP-1316); `.module("energy")` opens
  /// its prices.
  case energyUsage

  public var url: URL {
    switch self {
    case .energyUsage: return URL(string: "\(Self.scheme)://module/energy/usage")!
    case .module(let id): return URL(string: "\(Self.scheme)://module/\(Self.safe(id))")!
    case .card(let id): return URL(string: "\(Self.scheme)://card/\(Self.safe(id))")!
    }
  }

  public init?(_ url: URL) {
    guard url.scheme == Self.scheme, let host = url.host else { return nil }
    let id = url.pathComponents.dropFirst().first ?? ""
    guard !id.isEmpty, id == Self.safe(id) else { return nil }
    switch host {
    case "module": self = Array(url.pathComponents.dropFirst()) == ["energy", "usage"] ? .energyUsage : .module(id)
    case "card": self = .card(id)
    default: return nil
    }
  }

  /// Ids are letters, digits, `_` and `-`, at most 64.
  static func safe(_ id: String) -> String {
    String(id.filter { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }.prefix(64))
  }
}
