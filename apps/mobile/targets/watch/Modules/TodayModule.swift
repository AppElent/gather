import SwiftUI

// Today on the watch (APP-656, `designs/watch/Today.dc.html`): the Group's
// appointments by time, then open tasks due today or overdue, then today's
// meals. A task opens a detail with one large Done button; the change waits in
// the outbox when offline. Making or changing appointments, adding tasks and
// planning meals stay on the phone.

struct TodayModule: WatchModule {
  let id = "today"
  var name: String { String(localized: "Today") }
  let tint = Theme.amber
  let iconColor = Theme.onAmber
  let icon = "calendar"
  let versions = 1...1
  let snapshotPath = "today"
  let changes: Set<String> = [TaskDone.kind]

  func summary(_ entry: ModuleEntry, store: WatchStore, now: Date) -> String {
    let events = String(localized: "\(entry.count("events")) appointments")
    let tasks = String(localized: "\(entry.count("tasks")) tasks")
    return "\(events) · \(tasks)"
  }

  func root(_ store: WatchStore) -> AnyView { AnyView(TodayScreen(module: self)) }
}

/// The colours only Today uses, from its artboards.
private enum TodayTheme {
  /// "Overdue" and "Yesterday" on a task.
  static let danger = Color(red: 0xF0 / 255, green: 0x91 / 255, blue: 0x7F / 255)
  /// A task's check ring.
  static let ring = Color(red: 0xF2 / 255, green: 0xC0 / 255, blue: 0x60 / 255)
}

/// What Today shows and what was marked done on the watch.
@MainActor
final class TodayModel: ObservableObject {
  @Published private(set) var day: TodayDay?
  @Published private(set) var loading = true
  /// Marked done here, or waiting in the outbox from before a restart.
  @Published private(set) var done: [TaskDone] = []

  /// Moves on every load, so an answer that comes back after a newer one is dropped.
  private var generation = 0

  func load(_ store: WatchStore, module: TodayModule) async {
    generation += 1
    let mine = generation
    let waitingBefore = await waiting(store)
    done = Self.union(done, waitingBefore)
    let marksBefore = done
    if day == nil, let copy = await store.cached(module), mine == generation {
      day = Self.decode(copy.data) ?? day
    }
    if let fresh = try? await store.fetch(module), let next = Self.decode(fresh.data), mine == generation {
      day = next
      // A mark whose change had left the outbox before this answer was asked
      // for, taken or refused for good, is the server's to show now: also one
      // restored after a restart, which has no refusal callback.
      let waitingAfter = await waiting(store)
      done = TaskDone.settle(done, before: marksBefore, waitingBefore: waitingBefore, waitingAfter: waitingAfter)
    }
    if mine == generation { loading = false }
  }

  /// Hides the task at once, then queues `task.done`; a refusal puts it back.
  /// Reads Today again once sent, so a repeating task's next occurrence that
  /// is also due shows.
  func markDone(_ task: TodayDay.Task, store: WatchStore, module: TodayModule) {
    let mark = TaskDone(task)
    done = Self.union(done, [mark])
    Task { [weak self] in
      await store.submit(
        TaskDone.kind, mark.fields, from: module,
        onRefused: { _ in self?.done.removeAll { $0 == mark } })
      await self?.load(store, module: module)
    }
  }

  private func waiting(_ store: WatchStore) async -> [TaskDone] {
    await store.waiting(TaskDone.kind).compactMap(TaskDone.init)
  }

  private static func decode(_ data: Data) -> TodayDay? {
    try? JSONDecoder().decode(TodayDay.self, from: data)
  }

  private static func union(_ a: [TaskDone], _ b: [TaskDone]) -> [TaskDone] {
    a + b.filter { !a.contains($0) }
  }
}

struct TodayScreen: View {
  let module: TodayModule
  @EnvironmentObject private var store: WatchStore
  @StateObject private var model = TodayModel()
  @State private var openTask: TodayDay.Task?

  var body: some View {
    content
      .task { await model.load(store, module: module) }
      .onChange(of: store.updatedAt) { _, _ in Task { await model.load(store, module: module) } }
      .navigationDestination(item: $openTask) { task in
        TaskDetail(task: task, day: model.day) {
          openTask = nil
          model.markDone(task, store: store, module: module)
        }
      }
  }

  @ViewBuilder private var content: some View {
    if let day = model.day {
      if day.isEmpty(hiding: model.done) {
        ScrollView {
          VStack(spacing: 8) {
            NothingLeft(tomorrow: day.tomorrow)
            if !day.isCurrent(now: Date()) { StaleLine(day: day) }
            OfflineFooter()
          }
        }
      } else {
        list(day)
      }
    } else if model.loading {
      ProgressView().tint(Theme.accent)
    } else {
      // No copy at all and no answer: as the shell's error screen.
      ErrorScreen().navigationTitle(module.name)
    }
  }

  private func list(_ day: TodayDay) -> some View {
    List {
      ForEach(day.events) { event in
        NavigationLink {
          EventDetail(event: event)
        } label: {
          EventRow(event: event)
        }
        .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
      }
      ForEach(day.openTasks(hiding: model.done)) { task in
        Button {
          openTask = task
        } label: {
          TaskRow(task: task, day: day)
        }
        .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
      }
      ForEach(day.meals) { meal in
        MealRow(meal: meal)
          .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
      }
      if !day.isCurrent(now: Date()) { StaleLine(day: day).listRowBackground(Color.clear) }
      OfflineFooter().listRowBackground(Color.clear)
    }
  }
}

// MARK: - Rows

private struct EventRow: View {
  let event: TodayDay.Event

  var body: some View {
    HStack(spacing: 8) {
      Text(EventTime.start(event))
        .font(.system(size: 13, weight: .bold, design: .rounded).monospacedDigit())
        .frame(width: 44, alignment: .leading)
      VStack(alignment: .leading, spacing: 0) {
        Text(event.title).lineLimit(1)
        if let calendar = event.calendarName {
          Text(calendar).font(.system(size: 12)).foregroundStyle(Theme.muted).lineLimit(1)
        }
      }
    }
    .frame(minHeight: Theme.minTarget)
    .foregroundStyle(Theme.ink)
  }
}

private struct TaskRow: View {
  let task: TodayDay.Task
  let day: TodayDay

  var body: some View {
    HStack(spacing: 8) {
      Circle().strokeBorder(TodayTheme.ring, lineWidth: 2).frame(width: 20, height: 20)
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 0) {
        Text(task.title).lineLimit(1)
        // Every minute, so a timed task turns overdue at its minute (APP-1259).
        TimelineView(.everyMinute) { context in
          if let due = DueText.line(task, day: day, at: context.date) {
            due.font(.system(size: 12)).lineLimit(1)
          }
        }
      }
    }
    .frame(minHeight: Theme.minTarget)
    .foregroundStyle(Theme.ink)
    .accessibilityElement(children: .combine)
    .accessibilityHint(Text("Opens the task"))
  }
}

private struct MealRow: View {
  let meal: TodayDay.Meal

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(MealSlot.name(meal.slot)).lineLimit(1)
      Text(meal.title).font(.system(size: 12)).foregroundStyle(Theme.muted).lineLimit(1)
    }
    .frame(maxWidth: .infinity, minHeight: Theme.minTarget, alignment: .leading)
    .foregroundStyle(Theme.ink)
    .accessibilityElement(children: .combine)
  }
}

/// "Nothing more for today", with tomorrow's first appointment so the
/// screen is never blank.
private struct NothingLeft: View {
  let tomorrow: TodayDay.Event?

  var body: some View {
    VStack(spacing: 8) {
      Text("Nothing more for today").font(.system(size: 14)).multilineTextAlignment(.center)
      if let tomorrow {
        Text(line(tomorrow))
          .font(.system(size: 12)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
      }
    }
    .foregroundStyle(Theme.ink)
    .padding(.horizontal, 8)
    .padding(.top, 24)
    .frame(maxWidth: .infinity)
    .accessibilityElement(children: .combine)
  }

  private func line(_ event: TodayDay.Event) -> String {
    if event.allDay || event.startMinutes == nil { return String(localized: "Tomorrow: \(event.title)") }
    return String(localized: "Tomorrow: \(event.title) at \(EventTime.start(event))")
  }
}

/// Under a copy of another day: the watch was offline over midnight.
private struct StaleLine: View {
  let day: TodayDay

  var body: some View {
    Text("Copy of \(DueText.day(day.date))")
      .font(.system(size: 11)).foregroundStyle(Theme.muted)
      .frame(maxWidth: .infinity)
  }
}

// MARK: - Details

private struct TaskDetail: View {
  let task: TodayDay.Task
  let day: TodayDay?
  let onDone: () -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        Text(task.title)
          .font(.system(size: 20, weight: .bold, design: .rounded))
          .fixedSize(horizontal: false, vertical: true)
        subline.font(.system(size: 12)).foregroundStyle(Theme.muted)
        if let note = task.note, !note.isEmpty {
          Text(note).font(.system(size: 12)).foregroundStyle(Theme.muted)
        }
        Button(action: onDone) {
          Text("Done").font(.system(size: 15, weight: .semibold))
            .frame(maxWidth: .infinity, minHeight: Theme.minTarget)
        }
        .buttonStyle(.borderedProminent)
        .tint(Theme.amber)
        .foregroundStyle(Theme.onAmber)
        .padding(.top, 8)
      }
      .foregroundStyle(Theme.ink)
      .padding(.horizontal, 4)
    }
  }

  /// "Yesterday · 14:00 · Repeats · Chores": the due word in danger and the
  /// due time, then the rest.
  private var subline: Text {
    var parts: [String] = []
    if task.repeats { parts.append(String(localized: "Repeats")) }
    parts.append(task.listName)
    let rest = Text(parts.joined(separator: " · "))
    guard let day, let due = DueText.line(task, day: day, at: Date()) else { return rest }
    return due + Text(" · ") + rest
  }
}

/// A tapped appointment shows its time, place and calendar only.
private struct EventDetail: View {
  let event: TodayDay.Event

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 6) {
        Text(event.title)
          .font(.system(size: 20, weight: .bold, design: .rounded))
          .fixedSize(horizontal: false, vertical: true)
        Label(EventTime.range(event), systemImage: "clock")
        if let location = event.location, !location.isEmpty {
          Label(location, systemImage: "mappin.and.ellipse")
        }
        if let calendar = event.calendarName {
          Label(calendar, systemImage: "calendar")
        }
      }
      .font(.system(size: 13))
      .foregroundStyle(Theme.ink)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, 4)
    }
  }
}

// MARK: - Words

private enum EventTime {
  static func start(_ event: TodayDay.Event) -> String {
    guard !event.allDay, let start = event.startMinutes else { return String(localized: "All day") }
    return ClockTime.text(start)
  }

  static func range(_ event: TodayDay.Event) -> String {
    guard !event.allDay, let start = event.startMinutes else { return String(localized: "All day") }
    guard let end = event.endMinutes, end > start else { return ClockTime.text(start) }
    return "\(ClockTime.text(start))–\(ClockTime.text(end))"
  }
}

private enum DueText {
  static func word(_ due: DueWord) -> String? {
    switch due {
    case .none: nil
    case .yesterday: String(localized: "Yesterday")
    case .overdue: String(localized: "Overdue")
    }
  }

  /// "Overdue · 14:00", "Overdue", "14:00", or nil: the due word in danger and
  /// a timed task's time (APP-1259), with the word as of `now`.
  static func line(_ task: TodayDay.Task, day: TodayDay, at now: Date) -> Text? {
    let word = Self.word(DueWord(task, on: day.date, overdue: day.isOverdue(task, at: now)))
    let time = task.dueMinutes.map { ClockTime.text($0) }
    switch (word, time) {
    case let (word?, time?):
      return Text(word).foregroundColor(TodayTheme.danger) + Text(verbatim: " · \(time)").foregroundColor(Theme.muted)
    case let (word?, nil): return Text(word).foregroundColor(TodayTheme.danger)
    case let (nil, time?): return Text(verbatim: time).foregroundColor(Theme.muted)
    case (nil, nil): return nil
    }
  }

  /// "Sat 28 Nov", for a copy of another day.
  static func day(_ iso: String) -> String {
    let parts = iso.split(separator: "-").compactMap { Int($0) }
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = TimeZone(identifier: "UTC")!
    guard parts.count == 3,
      let date = calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2]))
    else { return iso }
    var style = Date.FormatStyle(date: .abbreviated, time: .omitted).weekday(.abbreviated)
    style.timeZone = calendar.timeZone
    return date.formatted(style)
  }
}

private enum MealSlot {
  static func name(_ slot: String) -> String {
    switch slot {
    case "breakfast": String(localized: "Breakfast")
    case "lunch": String(localized: "Lunch")
    default: String(localized: "Dinner")
    }
  }
}
