import SwiftUI
import WidgetKit

// Groceries, Today, Next appointment, Dinner tonight and Tasks today
// (`W1102-Meer`). Today's four read one Today copy; its timeline moves at
// each appointment's start and end, and goes out of date at midnight.

// MARK: - Groceries

struct GroceriesEntry: TimelineEntry {
  let date: Date
  let glance: Glance<GroceriesGlance>
}

struct GroceriesProvider: TimelineProvider {
  func placeholder(in context: Context) -> GroceriesEntry {
    GroceriesEntry(date: Date(), glance: .ready(TodaySample.groceries))
  }

  func getSnapshot(in context: Context, completion: @escaping (GroceriesEntry) -> Void) {
    Task { completion(await entry()) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<GroceriesEntry>) -> Void) {
    Task { completion(Timeline(entries: [await entry()], policy: .never)) }
  }

  private func entry() async -> GroceriesEntry {
    let paired = await SharedCopies.isPaired()
    let copy = await SharedCopies.answer("groceries", versions: 1...1, as: GroceryAnswer.self)
    return GroceriesEntry(date: Date(), glance: .of(paired: paired, copy.map { GroceriesGlance($0.value) }))
  }
}

struct GroceriesWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "groceries", provider: GroceriesProvider()) { entry in
      GroceriesView(glance: entry.glance)
        .widgetURL(WidgetLink.module("groceries").url)
        .widgetBackground()
    }
    .configurationDisplayName(Text("Groceries"))
    .description(Text("What is still on the list."))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}

struct GroceriesView: View {
  let glance: Glance<GroceriesGlance>
  @Environment(\.widgetFamily) private var family
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    switch glance {
    case .notPaired: NotPairedView()
    case .waiting: WaitingView(title: "Groceries")
    case .ready(let list):
      switch family {
      case .accessoryRectangular:
        VStack(alignment: .leading, spacing: 1) {
          WidgetTitle(
            text: list.count == 0 ? Text("Groceries") : Text("Groceries · \(list.count)"), color: WidgetTheme.kitchen,
            icon: "cart")
          if list.count == 0 {
            Text("All in your basket").font(.headline)
          } else {
            Text(list.first.joined(separator: ", ")).lineLimit(typeSize.isAccessibilitySize ? 1 : 2)
          }
          if let name = list.listName, !typeSize.isAccessibilitySize {
            Text(name).foregroundStyle(WidgetTheme.muted).lineLimit(1)
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      case .accessoryInline:
        list.count == 0 ? Text("All in your basket") : Text("\(list.count) groceries")
      case .accessoryCorner:
        Group {
          if list.count == 0 {
            Image(systemName: "checkmark").font(.title3.weight(.semibold))
          } else {
            Text("\(list.count)").font(WidgetTheme.number(20)).widgetCurvesContent()
          }
        }
        .widgetLabel { list.count == 0 ? Text("All in your basket") : Text("Groceries") }
      default:
        CountCircle(count: list.count, icon: "cart")
          .accessibilityLabel(list.count == 0 ? Text("All in your basket") : Text("\(list.count) groceries"))
      }
    }
  }
}

// MARK: - Today's copy

struct TodayEntry: TimelineEntry {
  let date: Date
  let glance: Glance<TodayGlance>
  /// After midnight, before the watch app synced: today's first appointment
  /// from yesterday's copy, for the Next widget only.
  var carried: TodayGlance.Next? = nil
}

struct TodayProvider: TimelineProvider {
  func placeholder(in context: Context) -> TodayEntry {
    TodayEntry(date: Date(), glance: .ready(TodaySample.today))
  }

  func getSnapshot(in context: Context, completion: @escaping (TodayEntry) -> Void) {
    Task { completion(await entries(from: Date()).first ?? placeholder(in: context)) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<TodayEntry>) -> Void) {
    Task { completion(Timeline(entries: await entries(from: Date()), policy: .never)) }
  }

  private func entries(from now: Date) async -> [TodayEntry] {
    let paired = await SharedCopies.isPaired()
    let day = await SharedCopies.answer("today", versions: 1...1, as: TodayDay.self)?.value
    return TodayGlance.timeline(from: now, day: day).map { date in
      TodayEntry(
        date: date, glance: .of(paired: paired, day.flatMap { TodayGlance($0, at: date) }),
        carried: paired ? day.flatMap { TodayGlance.nextAfterMidnight($0, at: date) } : nil)
    }
  }
}

/// One Today copy, drawn four ways.
enum TodayKind: String {
  case today, next, dinner, tasks
}

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    TodayConfiguration.make(.today, name: Text("Today"), description: Text("What is left today."))
      .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}

struct NextEventWidget: Widget {
  var body: some WidgetConfiguration {
    TodayConfiguration.make(.next, name: Text("Next event"), description: Text("Your next appointment."))
      .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline])
  }
}

struct DinnerWidget: Widget {
  var body: some WidgetConfiguration {
    TodayConfiguration.make(.dinner, name: Text("Dinner tonight"), description: Text("What is for dinner."))
      .supportedFamilies([.accessoryRectangular, .accessoryInline])
  }
}

struct TasksWidget: Widget {
  var body: some WidgetConfiguration {
    TodayConfiguration.make(.tasks, name: Text("Tasks today"), description: Text("Open and overdue tasks."))
      .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}

enum TodayConfiguration {
  static func make(_ kind: TodayKind, name: Text, description: Text) -> some WidgetConfiguration {
    StaticConfiguration(kind: kind.rawValue, provider: TodayProvider()) { entry in
      TodayKindView(kind: kind, glance: entry.glance, carried: entry.carried)
        .widgetURL(WidgetLink.module("today").url)
        .widgetBackground()
    }
    .configurationDisplayName(name)
    .description(description)
  }
}

struct TodayKindView: View {
  let kind: TodayKind
  let glance: Glance<TodayGlance>
  var carried: TodayGlance.Next? = nil

  var body: some View {
    switch glance {
    case .notPaired: NotPairedView()
    case .waiting:
      if kind == .next, let carried {
        NextEventView(next: carried)
      } else {
        WaitingView(title: title)
      }
    case .ready(let today):
      switch kind {
      case .today: TodayView(today: today)
      case .next: NextEventView(next: today.next)
      case .dinner: DinnerView(dinner: today.dinner)
      case .tasks: TasksView(today: today)
      }
    }
  }

  private var title: LocalizedStringKey {
    switch kind {
    case .today: "Today"
    case .next: "Next event"
    case .dinner: "Tonight"
    case .tasks: "Tasks today"
    }
  }
}

// MARK: - Today

struct TodayView: View {
  let today: TodayGlance
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        WidgetTitle(text: Text("Today"), color: WidgetTheme.home, icon: "calendar")
        if today.left == 0 {
          Text("Nothing left today").font(.headline)
          if case .tomorrow = today.next, let next = today.next { Text(EventText.line(next)).lineLimit(1) }
        } else {
          if let next = today.next, today.eventsLeft > 0 { Text(EventText.line(next)).lineLimit(1) }
          if today.tasks > 0 { Text(TaskText.counts(today)).lineLimit(1) }
          if let dinner = today.dinner {
            Text("Tonight: \(dinner)").foregroundStyle(WidgetTheme.muted).lineLimit(1)
          }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryInline:
      today.left == 0
        ? Text("Nothing left today")
        : Text("Today: \(EventText.count(today.eventsLeft)), \(TaskText.count(today.tasks))")
    default:
      CountCircle(count: today.left, icon: "calendar")
        .accessibilityLabel(
          today.left == 0
            ? Text("Nothing left today")
            : Text("Today: \(EventText.count(today.eventsLeft)), \(TaskText.count(today.tasks))"))
    }
  }
}

// MARK: - Next appointment

struct NextEventView: View {
  let next: TodayGlance.Next?
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        WidgetTitle(text: Text("Next event"), color: WidgetTheme.home, icon: "calendar")
        if let next {
          Text(EventText.title(next)).font(.headline).lineLimit(2)
          Text(EventText.when(next)).foregroundStyle(WidgetTheme.muted).lineLimit(1)
        } else {
          Text("No more events").font(.headline)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryInline:
      next.map { Text(EventText.line($0)) } ?? Text("No more events")
    default:
      ZStack {
        AccessoryWidgetBackground()
        if let next {
          VStack(spacing: -1) {
            Text(EventText.short(next)).font(WidgetTheme.number(13)).minimumScaleFactor(0.6)
            Text(EventText.title(next)).font(.system(size: 9)).lineLimit(1).minimumScaleFactor(0.7).widgetAccentable()
          }
          .padding(3)
        } else {
          Image(systemName: "calendar").font(.title3)
        }
      }
      .accessibilityLabel(next.map { Text(EventText.line($0)) } ?? Text("No more events"))
    }
  }
}

enum EventText {
  static func title(_ next: TodayGlance.Next) -> String {
    switch next {
    case .timed(let title, _, _, _), .allDay(let title, _), .tomorrow(let title, _, _): title
    }
  }

  /// "14:30–15:00 · Gezin", "Today · Gezin", "Tomorrow 09:00".
  static func when(_ next: TodayGlance.Next) -> String {
    switch next {
    case .timed(_, let start, let end, let calendar):
      let time = end.map { "\(clock(start))–\(clock($0))" } ?? clock(start)
      return calendar.map { "\(time) · \($0)" } ?? time
    case .allDay(_, let calendar):
      let today = String(localized: "Today")
      return calendar.map { "\(today) · \($0)" } ?? today
    case .tomorrow(_, let start, let allDay):
      let tomorrow = String(localized: "Tomorrow")
      return allDay || start == nil ? tomorrow : "\(tomorrow) \(clock(start ?? 0))"
    }
  }

  /// The round widget's first line: a time, or the day.
  static func short(_ next: TodayGlance.Next) -> String {
    switch next {
    case .timed(_, let start, _, _): clock(start)
    case .allDay: String(localized: "Today")
    case .tomorrow(_, let start, let allDay): allDay || start == nil ? String(localized: "Tomorrow") : clock(start ?? 0)
    }
  }

  /// "14:30 Tandarts Mila", "Today · Koningsdag", "Tomorrow 09:00 Zwemles".
  static func line(_ next: TodayGlance.Next) -> String {
    switch next {
    case .timed(let title, let start, _, _): "\(clock(start)) \(title)"
    case .allDay(let title, _): "\(String(localized: "Today")) · \(title)"
    case .tomorrow(let title, _, _): "\(when(next)) \(title)"
    }
  }

  static func count(_ events: Int) -> String { String(localized: "\(events) events") }
}

// MARK: - Dinner

struct DinnerView: View {
  let dinner: String?
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryInline:
      dinner.map { Text("Tonight: \($0)") } ?? Text("Nothing planned yet")
    default:
      VStack(alignment: .leading, spacing: 1) {
        WidgetTitle(text: Text("Tonight"), color: WidgetTheme.kitchen, icon: "fork.knife")
        Text(dinner ?? String(localized: "Nothing planned yet")).font(.headline).lineLimit(2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

// MARK: - Tasks

struct TasksView: View {
  let today: TodayGlance
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        WidgetTitle(text: Text("Tasks today"), color: WidgetTheme.home, icon: "checklist")
        if today.tasks == 0 {
          Text("All done").font(.headline)
        } else {
          Text(TaskText.counts(today)).font(.headline).lineLimit(1)
          if let first = today.firstTask { Text(first).foregroundStyle(WidgetTheme.muted).lineLimit(1) }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryInline:
      today.tasks == 0 ? Text("All done") : Text("Tasks today · \(TaskText.counts(today))")
    case .accessoryCorner:
      Group {
        if today.tasks == 0 {
          Image(systemName: "checkmark").font(.title3.weight(.semibold))
        } else {
          Text("\(today.tasks)").font(WidgetTheme.number(20)).widgetCurvesContent()
        }
      }
      .widgetLabel { today.tasks == 0 ? Text("All done") : Text("Tasks today") }
    default:
      CountCircle(count: today.tasks, icon: "checklist")
        .accessibilityLabel(today.tasks == 0 ? Text("All done") : Text(TaskText.counts(today)))
    }
  }
}

enum TaskText {
  /// "3 open · 1 overdue", or "3 open".
  static func counts(_ today: TodayGlance) -> String {
    let open = String(localized: "\(today.tasks) open")
    guard today.overdue > 0 else { return open }
    return "\(open) · \(String(localized: "\(today.overdue) overdue"))"
  }

  static func count(_ tasks: Int) -> String { String(localized: "\(tasks) tasks") }
}

// MARK: - Placeholders

enum TodaySample {
  static let groceries = GroceriesGlance(
    GroceryAnswer(
      version: 1, list: .init(id: "sample", name: "Albert Heijn"),
      sections: [
        .init(
          aisle: "produce",
          items: [String(localized: "Bananas"), String(localized: "Milk"), String(localized: "Bread"),
            String(localized: "Eggs")].map { GroceryItem(id: $0, title: $0) })
      ], checked: []))

  static var today: TodayGlance {
    let now = Date()
    let minute = Calendar.current.component(.hour, from: now) * 60 + 60
    let day = TodayDay(
      date: TodayDay.isoDate(now, timeZone: nil), timeZone: TimeZone.current.identifier,
      events: [.init(id: "e", title: String(localized: "Dentist"), allDay: false, startMinutes: minute, endMinutes: minute + 30)],
      tasks: [.init(id: "t", title: String(localized: "Take out the bins"), listName: String(localized: "Chores"), dueDate: nil, overdue: false, repeats: false)],
      meals: [.init(id: "m", slot: "dinner", title: "Pasta pesto")])
    return TodayGlance(day, at: now)
      ?? TodayGlance(TodayDay(date: TodayDay.isoDate(now, timeZone: nil), timeZone: nil), at: now)!
  }
}
