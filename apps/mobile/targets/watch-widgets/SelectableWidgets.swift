import AppIntents
import SwiftUI
import WidgetKit

// Re-resolve saved IDs from the current Group copy. A deleted choice must
// keep its ID so it cannot silently turn into the automatic default.

struct PinEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation { TypeDisplayRepresentation(name: "Note") }
  static var defaultQuery: PinQuery { PinQuery() }
  let id: String
  let name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  static var choices: [Self] {
    SharedCopies.today()?.pinnedNotes?.map { Self(id: $0.id, name: $0.title) } ?? []
  }
}

struct PinQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [PinEntity] {
    guard SharedCopies.snapshots?.isPairedNow() == true else {
      return identifiers.map { PinEntity(id: $0, name: String(localized: "Open Gather on your iPhone")) }
    }
    let choices = PinEntity.choices
    return identifiers.map { id in
      choices.first { $0.id == id } ?? PinEntity(id: id, name: String(localized: "No longer pinned"))
    }
  }

  func suggestedEntities() async throws -> [PinEntity] { PinEntity.choices }
}

struct SelectPinIntent: WidgetConfigurationIntent {
  static var title: LocalizedStringResource { "Choose a note" }
  @Parameter(title: "Note") var note: PinEntity?
  init() {}
  init(_ value: PinEntity) { note = value }
}

struct TasksEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation { TypeDisplayRepresentation(name: "List") }
  static var defaultQuery: TasksQuery { TasksQuery() }
  let id: String
  let name: String
  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

  static var choices: [Self] {
    SharedCopies.today()?.taskLists?.map { Self(id: $0.id, name: $0.name) } ?? []
  }
}

struct TasksQuery: EntityQuery {
  func entities(for identifiers: [String]) async throws -> [TasksEntity] {
    guard SharedCopies.snapshots?.isPairedNow() == true else {
      return identifiers.map { TasksEntity(id: $0, name: String(localized: "Open Gather on your iPhone")) }
    }
    let choices = TasksEntity.choices
    return identifiers.map { id in
      choices.first { $0.id == id } ?? TasksEntity(id: id, name: String(localized: "List not found"))
    }
  }

  func suggestedEntities() async throws -> [TasksEntity] { TasksEntity.choices }
}

struct SelectTasksIntent: WidgetConfigurationIntent {
  static var title: LocalizedStringResource { "Choose a list" }
  @Parameter(title: "List") var list: TasksEntity?
  init() {}
  init(_ value: TasksEntity) { list = value }
}

struct PinEntry: TimelineEntry {
  let date: Date
  let glance: Glance<PinGlance>
}

struct PinProvider: AppIntentTimelineProvider {
  func recommendations() -> [AppIntentRecommendation<SelectPinIntent>] {
    [AppIntentRecommendation(intent: SelectPinIntent(), description: Text("Latest pinned"))]
    + PinEntity.choices.map { AppIntentRecommendation(intent: SelectPinIntent($0), description: Text($0.name)) }
  }

  func placeholder(in context: Context) -> PinEntry { PinEntry(date: Date(), glance: .ready(.empty)) }

  func snapshot(for configuration: SelectPinIntent, in context: Context) async -> PinEntry {
    let pins = SharedCopies.today()?.pinnedNotes
    return PinEntry(date: Date(), glance: .of(paired: await SharedCopies.isPaired(),
      pins.map { PinGlance($0, selected: configuration.note?.id) }))
  }

  func timeline(for configuration: SelectPinIntent, in context: Context) async -> Timeline<PinEntry> {
    Timeline(entries: [await snapshot(for: configuration, in: context)], policy: .never)
  }
}

struct PinWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "pin", intent: SelectPinIntent.self, provider: PinProvider()) { entry in
      PinView(glance: entry.glance).privacySensitive().widgetBackground()
    }
    .configurationDisplayName(Text("Pinned note"))
    .description(Text("A pinned note from your household."))
    .supportedFamilies([.accessoryRectangular])
  }
}

struct PinView: View {
  let glance: Glance<PinGlance>

  var body: some View {
    switch glance {
    case .notPaired: NotPairedView()
    case .waiting: WaitingView(title: "Note")
    case .ready(.empty): WidgetMessage(title: "Note", message: "No pinned notes", hint: "Pin one on your iPhone.")
    case .ready(.removed): WidgetMessage(title: "Note", message: "No longer pinned", hint: "Choose another note.")
    case .ready(.note(let pin, let total)):
      VStack(alignment: .leading, spacing: 1) {
        HStack {
          WidgetTitle(text: Text(pin.title), color: WidgetTheme.home, icon: "pin.fill")
          if let total { Text("1 of \(total)").font(.caption2).foregroundStyle(WidgetTheme.muted).fixedSize() }
        }
        Text(pin.excerpt).lineLimit(2)
      }.frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

struct TasksProvider: AppIntentTimelineProvider {
  func recommendations() -> [AppIntentRecommendation<SelectTasksIntent>] {
    [AppIntentRecommendation(intent: SelectTasksIntent(), description: Text("All lists"))]
    + TasksEntity.choices.map { AppIntentRecommendation(intent: SelectTasksIntent($0), description: Text($0.name)) }
  }

  func placeholder(in context: Context) -> TodayEntry { TodayEntry(date: Date(), glance: .ready(TodaySample.today)) }

  func snapshot(for configuration: SelectTasksIntent, in context: Context) async -> TodayEntry {
    entries(configuration)[0]
  }

  func timeline(for configuration: SelectTasksIntent, in context: Context) async -> Timeline<TodayEntry> {
    Timeline(entries: entries(configuration), policy: .never)
  }

  private func entries(_ configuration: SelectTasksIntent) -> [TodayEntry] {
    let now = Date()
    let day = SharedCopies.today()
    let paired = SharedCopies.snapshots?.isPairedNow() ?? false
    var entries = [TodayEntry(date: now, glance: .of(paired: paired,
      day.flatMap { TodayGlance($0, at: now, listID: configuration.list?.id) }))]
    if paired, let day, day.isCurrent(now: now),
      let midnight = TodayGlance.moment(day.date, minutes: 1440, timeZone: day.timeZone) {
      entries.append(TodayEntry(date: midnight, glance: .waiting))
    }
    return entries
  }
}

struct TasksWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "tasks", intent: SelectTasksIntent.self, provider: TasksProvider()) { entry in
      Group {
        switch entry.glance {
        case .notPaired: NotPairedView()
        case .waiting: WaitingView(title: "Tasks today")
        case .ready(let today): TasksView(today: today)
        }
      }.widgetURL(WidgetLink.module("today").url).widgetBackground()
    }
    .configurationDisplayName(Text("Tasks today"))
    .description(Text("Open and overdue tasks."))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}
