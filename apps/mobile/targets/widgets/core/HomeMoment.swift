import Foundation

/// What the widgets draw at one moment of their timeline (APP-1256,
/// `designs/widgets/iphone_final.md`): the snapshot's day that is today then,
/// the day after it when the snapshot has it, and whether the snapshot is
/// stale. Nil means the neutral state: no snapshot, or none for that day.
///
/// Foundation only, so the rules run in the Mac tests
/// (`targets/home-widgets-tests/`).
struct HomeMoment: Equatable {
  /// After this long without a new snapshot, "Updated" turns bold with a clock.
  static let staleAfter: TimeInterval = 6 * 60 * 60

  let snapshot: HomeSnapshot
  let day: HomeSnapshot.Day
  /// The day after `day`, when the snapshot holds it.
  let next: HomeSnapshot.Day?
  /// Minutes after midnight, in the Group's time zone.
  let minutes: Int
  let stale: Bool

  static func calendar(_ timeZone: String) -> Calendar {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: timeZone) ?? .current
    return calendar
  }

  static func at(_ date: Date, snapshot: HomeSnapshot?) -> HomeMoment? {
    guard let snapshot else { return nil }
    let calendar = calendar(snapshot.timeZone)
    let parts = calendar.dateComponents([.year, .month, .day, .hour, .minute], from: date)
    guard let year = parts.year, let month = parts.month, let dayOfMonth = parts.day else { return nil }
    let iso = String(format: "%04d-%02d-%02d", year, month, dayOfMonth)
    guard let index = snapshot.days.firstIndex(where: { $0.date == iso }) else { return nil }
    return HomeMoment(
      snapshot: snapshot,
      day: snapshot.days[index],
      next: snapshot.days.indices.contains(index + 1) ? snapshot.days[index + 1] : nil,
      minutes: (parts.hour ?? 0) * 60 + (parts.minute ?? 0),
      stale: date.timeIntervalSince(snapshot.updatedAt) >= staleAfter)
  }

  /// The moments a widget must draw again: now, each event's end, each
  /// midnight, the moment the snapshot turns stale, and the end of its last
  /// day, after which it is neutral.
  static func timeline(_ snapshot: HomeSnapshot?, from now: Date) -> [Date] {
    guard let snapshot else { return [now] }
    let calendar = calendar(snapshot.timeZone)
    var dates = [now, snapshot.updatedAt.addingTimeInterval(staleAfter)]
    for day in snapshot.days {
      guard let start = start(of: day.date, in: calendar) else { continue }
      dates.append(start)
      if let end = calendar.date(byAdding: .day, value: 1, to: start) { dates.append(end) }
      for event in day.events where !event.allDay {
        if let over = event.endMinutes ?? event.startMinutes {
          dates.append(start.addingTimeInterval(TimeInterval(over * 60)))
        }
      }
    }
    return Array(Set(dates.filter { $0 >= now })).sorted().prefix(60).map { $0 }
  }

  static func start(of iso: String, in calendar: Calendar) -> Date? {
    let parts = iso.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    return calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
  }

  // MARK: Today

  /// Today's events that are not over yet; all-day ones stay all day.
  var upcoming: [HomeSnapshot.Event] {
    day.events.filter { event in
      event.allDay || (event.endMinutes ?? event.startMinutes ?? 0) > minutes
    }
  }

  enum TodayRow: Equatable {
    case event(HomeSnapshot.Event)
    case task(HomeSnapshot.Task)

    var link: String {
      switch self {
      case .event(let event): event.link
      case .task(let task): task.link
      }
    }
  }

  /// Events first, then tasks with the overdue ones first.
  func todayRows(limit: Int) -> [TodayRow] {
    Array((upcoming.map(TodayRow.event) + day.tasks.map(TodayRow.task)).prefix(limit))
  }

  /// Nothing left on the day: Today shows tomorrow's first appointment.
  var dayDone: Bool { upcoming.isEmpty && day.taskCount == 0 }

  var tomorrowFirst: HomeSnapshot.Event? { next?.events.first }

  /// A small or Lock Screen Today opens the next event, else the first task,
  /// else the day in Calendar.
  var todayLink: String {
    upcoming.first?.link ?? day.tasks.first?.link ?? tomorrowFirst?.link ?? day.calendarLink
  }
}
