import SwiftUI
import WidgetKit

struct DinnerEntry: TimelineEntry {
  let date: Date
  let glance: Glance<DinnerGlance>
}

struct DinnerProvider: TimelineProvider {
  func placeholder(in context: Context) -> DinnerEntry {
    DinnerEntry(date: Date(), glance: .ready(.init(title: TodaySample.today.dinner, tomorrow: nil, weekday: nil, timeZone: nil)))
  }

  func getSnapshot(in context: Context, completion: @escaping (DinnerEntry) -> Void) {
    completion(entries()[0])
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<DinnerEntry>) -> Void) {
    completion(Timeline(entries: entries(), policy: .never))
  }

  private func entries() -> [DinnerEntry] {
    let day = SharedCopies.today()
    let paired = SharedCopies.snapshots?.isPairedNow() ?? false
    return DinnerGlance.timeline(day, from: Date()).map { date in
      DinnerEntry(date: date, glance: .of(paired: paired, day.flatMap { DinnerGlance.at(date, day: $0) }))
    }
  }
}

struct DinnerWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "dinner", provider: DinnerProvider()) { entry in
      Group {
        switch entry.glance {
        case .notPaired: NotPairedView()
        case .waiting: WaitingView(title: "Dinner")
        case .ready(let dinner): DinnerView(dinner: dinner)
        }
      }.widgetURL(WidgetLink.module("today").url).widgetBackground()
    }
    .configurationDisplayName(Text("Dinner"))
    .description(Text("What is for dinner."))
    .supportedFamilies([.accessoryRectangular, .accessoryInline])
  }
}

struct DinnerView: View {
  let dinner: DinnerGlance
  @Environment(\.widgetFamily) private var family
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    let meal = dinner.title ?? String(localized: "Nothing planned yet")
    if family == .accessoryInline {
      if let title = dinner.title {
        dinner.weekday == nil ? Text("Tonight: \(title)") : Text("Tomorrow: \(title)")
      } else {
        dinner.weekday == nil ? Text("Tonight: nothing planned yet") : Text("Tomorrow: nothing planned yet")
      }
    } else {
      VStack(alignment: .leading, spacing: 1) {
        HStack {
          WidgetTitle(text: dinner.weekday == nil ? Text("Tonight") : Text("Tomorrow"),
            color: WidgetTheme.kitchen, icon: "fork.knife")
          if let weekday = dinner.weekday {
            Spacer(minLength: 2)
            Text(weekday, format: .dateTime.weekday(.wide))
              .environment(\.timeZone, TodayGlance.calendar(dinner.timeZone).timeZone)
              .font(.caption2).foregroundStyle(WidgetTheme.muted)
          }
        }
        Text(meal).font(.headline).lineLimit(size.isAccessibilitySize ? 2 : 1)
        if !size.isAccessibilitySize {
          Group {
            if let next = dinner.tomorrow?.title { Text("Tomorrow: \(next)") }
            else if dinner.title != nil && dinner.weekday != nil { Text("Nothing known after that yet") }
            else if dinner.title != nil && dinner.tomorrow != nil { Text("Tomorrow: nothing planned yet") }
          }.foregroundStyle(WidgetTheme.muted).lineLimit(1)
        }
      }.frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}
