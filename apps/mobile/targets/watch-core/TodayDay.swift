import Foundation

/// `GET /watch/v1/today` (APP-656): the Group's day as the server answers it,
/// in the Group's own calendar day and clock. The watch draws it as is, also
/// from the last copy when offline.
public struct TodayDay: Codable, Equatable, Sendable {
  public struct Event: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    public let title: String
    public let allDay: Bool
    /// Minutes after midnight in the Group's time zone, on this day.
    public let startMinutes: Int?
    public let endMinutes: Int?
    public let location: String?
    public let calendarName: String?

    public init(
      id: String, title: String, allDay: Bool, startMinutes: Int? = nil, endMinutes: Int? = nil,
      location: String? = nil, calendarName: String? = nil
    ) {
      self.id = id
      self.title = title
      self.allDay = allDay
      self.startMinutes = startMinutes
      self.endMinutes = endMinutes
      self.location = location
      self.calendarName = calendarName
    }
  }

  public struct Task: Codable, Hashable, Sendable, Identifiable {
    public let id: String
    public let title: String
    public let listName: String
    /// Sent back as `occurrence` with `task.done` when the task repeats.
    public let dueDate: String?
    /// `HH:MM` on the Group's clock, or nil for an all-day task (APP-1259).
    /// Absent in copies from before due times.
    public let dueTime: String?
    /// The server's answer as it was fetched; `TodayDay.isOverdue` also
    /// counts a timed task whose minute has passed since.
    public let overdue: Bool
    public let repeats: Bool
    public let note: String?

    public init(
      id: String, title: String, listName: String, dueDate: String?, dueTime: String? = nil, overdue: Bool,
      repeats: Bool, note: String? = nil
    ) {
      self.id = id
      self.title = title
      self.listName = listName
      self.dueDate = dueDate
      self.dueTime = dueTime
      self.overdue = overdue
      self.repeats = repeats
      self.note = note
    }

    /// The due time as minutes after midnight on the Group's clock; nil for
    /// an all-day task, or a time that does not read as `HH:MM`.
    public var dueMinutes: Int? {
      guard let dueTime, dueTime.count == 5 else { return nil }
      let parts = dueTime.split(separator: ":", omittingEmptySubsequences: false)
      guard parts.count == 2, parts.allSatisfy({ $0.count == 2 }), let hour = Int(parts[0]),
        let minute = Int(parts[1]), (0..<24).contains(hour), (0..<60).contains(minute)
      else { return nil }
      return hour * 60 + minute
    }
  }

  public struct Meal: Codable, Equatable, Sendable, Identifiable {
    public let id: String
    /// `breakfast`, `lunch` or `dinner`; the watch says it in its own language.
    public let slot: String
    public let title: String

    public init(id: String, slot: String, title: String) {
      self.id = id
      self.slot = slot
      self.title = title
    }
  }

  public let version: Int
  /// The Group's calendar day, `YYYY-MM-DD`.
  public let date: String
  public let timeZone: String?
  public let events: [Event]
  public let tasks: [Task]
  public let meals: [Meal]
  public let tomorrow: Event?

  // Absent on snapshots from before the widget additions.
  public struct Pin: Codable, Equatable, Sendable {
    public let id, title, excerpt: String
  }

  public struct ListSummary: Codable, Equatable, Sendable {
    public let id, name: String
    public let open, overdue: Int
    public let first: String?
  }

  public struct NextDinner: Codable, Equatable, Sendable {
    public let date: String
    public let title: String?
  }

  public var pinnedNotes: [Pin]?
  public var taskLists: [ListSummary]?
  public var nextDinner: NextDinner?

  public init(
    version: Int = 1, date: String, timeZone: String? = nil, events: [Event] = [], tasks: [Task] = [],
    meals: [Meal] = [], tomorrow: Event? = nil
  ) {
    self.version = version
    self.date = date
    self.timeZone = timeZone
    self.events = events
    self.tasks = tasks
    self.meals = meals
    self.tomorrow = tomorrow
  }

  /// The tasks still to show: one marked done on the watch leaves the list at
  /// once, while its change waits in the outbox and after.
  public func openTasks(hiding done: [TaskDone]) -> [Task] {
    tasks.filter { task in !done.contains { $0.matches(task) } }
  }

  /// Nothing left to show today, so the screen says what tomorrow starts with.
  public func isEmpty(hiding done: [TaskDone]) -> Bool {
    events.isEmpty && meals.isEmpty && openTasks(hiding: done).isEmpty
  }

  /// False when this copy is of another day than the Group's today: the watch
  /// was offline over midnight.
  public func isCurrent(now: Date) -> Bool {
    Self.isoDate(now, timeZone: timeZone) == date
  }

  /// Whether a task is overdue at `now`: as the server said, or, for a timed
  /// task, once the Group's clock is past its minute (APP-1259), so it turns
  /// overdue without a fetch. An all-day task keeps the server's answer.
  public func isOverdue(_ task: Task, at now: Date) -> Bool {
    if task.overdue { return true }
    guard let due = task.dueDate, let minutes = task.dueMinutes else { return false }
    let today = Self.isoDate(now, timeZone: timeZone)
    if today != due { return today > due }
    return Self.minutes(now, timeZone: timeZone) > minutes
  }

  /// Minutes after midnight of a moment on a time zone's clock; the Group's,
  /// else the watch's.
  public static func minutes(_ moment: Date, timeZone: String?) -> Int {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
    let parts = calendar.dateComponents([.hour, .minute], from: moment)
    return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
  }

  /// `YYYY-MM-DD` of a moment in a time zone; the Group's, else the watch's.
  public static func isoDate(_ moment: Date, timeZone: String?) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = timeZone.flatMap(TimeZone.init(identifier:)) ?? .current
    let parts = calendar.dateComponents([.year, .month, .day], from: moment)
    return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
  }
}

/// How a task's due day reads: overdue is a word, in the danger colour.
public enum DueWord: Equatable, Sendable {
  case none
  /// Due the day before the Group's today.
  case yesterday
  /// Due earlier than that.
  case overdue

  /// `overdue` is the server's unless given: `TodayDay.isOverdue` at a moment.
  public init(_ task: TodayDay.Task, on date: String, overdue: Bool? = nil) {
    guard overdue ?? task.overdue, let due = task.dueDate else {
      self = .none
      return
    }
    self = DueWord.dayBefore(date) == due ? .yesterday : .overdue
  }

  static func dayBefore(_ date: String) -> String? {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    let parts = date.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3,
      let day = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])),
      let before = calendar.date(byAdding: .day, value: -1, to: day)
    else { return nil }
    return TodayDay.isoDate(before, timeZone: "UTC")
  }
}

/// A task marked done on the watch: the `task.done` change it sends, and the
/// row it hides. A repeating task is hidden at the due date shown only, so
/// its next occurrence still appears when that is due today too.
public struct TaskDone: Equatable, Hashable, Sendable {
  public static let kind = "task.done"

  public let taskId: String
  public let repeats: Bool
  /// The due date shown, for a repeating task.
  public let occurrence: String?

  public init(_ task: TodayDay.Task) {
    taskId = task.id
    repeats = task.repeats
    occurrence = task.repeats ? task.dueDate : nil
  }

  /// A `task.done` change waiting in the outbox.
  public init?(_ change: Change) {
    guard change.kind == Self.kind, let taskId = change.fields["taskId"]?.string else { return nil }
    self.taskId = taskId
    let occurrence = change.fields["occurrence"]
    repeats = occurrence != nil
    self.occurrence = occurrence?.string
  }

  /// The change's fields (`docs/contracts/watch-api.md`): `occurrence` only
  /// for a repeating task, so it moves on once.
  public var fields: [String: JSONValue] {
    var fields: [String: JSONValue] = ["taskId": .string(taskId)]
    if repeats { fields["occurrence"] = occurrence.map(JSONValue.string) ?? .null }
    return fields
  }

  /// The marks to keep once a fresh answer arrived. A mark made before it was
  /// asked for, whose change was in the outbox neither then nor now, was taken
  /// or refused for good before the server answered: the answer shows it as it
  /// is. Marks made since, and those still waiting, stay.
  public static func settle(
    _ done: [TaskDone], before: [TaskDone], waitingBefore: [TaskDone], waitingAfter: [TaskDone]
  ) -> [TaskDone] {
    done.filter { !before.contains($0) || waitingBefore.contains($0) || waitingAfter.contains($0) }
  }

  public func matches(_ task: TodayDay.Task) -> Bool {
    task.id == taskId && (!repeats || task.dueDate == occurrence)
  }
}

public enum ClockTime {
  /// Minutes after midnight as the watch's locale writes a time ("10:30",
  /// "10:30 AM"); they already are the Group's clock, so no zone moves them.
  public static func text(_ minutes: Int, locale: Locale = .current) -> String {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    let clamped = min(max(minutes, 0), 24 * 60 - 1)
    let moment = Date(timeIntervalSince1970: TimeInterval(clamped * 60))
    let formatter = DateFormatter()
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.locale = locale
    formatter.dateStyle = .none
    formatter.timeStyle = .short
    return formatter.string(from: moment)
  }
}
