import SwiftUI
import WidgetKit

/// Tonight, Groceries and Today on the Home Screen and the Lock Screen
/// (APP-1256, `designs/widgets/iphone_final.md`). They draw the App Group
/// snapshot the app writes and never reach the server. A tap opens the record
/// in its Group (`src/shell/widgetLink.ts`); without a snapshot it opens the
/// app. No check-off here: a widget only shows.

// MARK: Tonight

struct TonightWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "tonight", provider: HomeProvider()) { entry in
      TonightView(entry: entry).homeBackground()
    }
    .configurationDisplayName(Text("Tonight"))
    .description(Text("What is for dinner tonight, and tomorrow."))
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
  }
}

struct TonightView: View {
  let entry: HomeEntry
  @Environment(\.widgetFamily) private var family

  var body: some View {
    if let moment = entry.moment {
      let words = HomeWords(locale: moment.snapshot.locale)
      let meal = moment.day.dinner?.title ?? words.nothingPlanned
      Group {
        switch family {
        case .accessoryRectangular:
          VStack(alignment: .leading, spacing: 0) {
            Label(words.tonight, systemImage: "fork.knife").font(.headline).widgetAccentable()
            Text(meal).font(.headline).lineLimit(2)
            LockFooter(moment: moment, now: entry.date)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        case .systemMedium:
          VStack(alignment: .leading, spacing: 8) {
            HomeHeader(title: words.tonight, icon: "fork.knife", module: .kitchen)
            Spacer(minLength: 0)
            Text(meal).font(.title3.weight(.bold)).foregroundStyle(HomeTheme.ink).lineLimit(1)
            if let next = moment.next {
              Divider().overlay(HomeTheme.hair)
              HomeRowLink(link: next.dinnerLink) {
                HStack(spacing: 10) {
                  Text(words.tomorrow).foregroundStyle(HomeTheme.muted)
                  Text(next.dinner?.title ?? words.nothingPlanned).foregroundStyle(HomeTheme.ink).lineLimit(1)
                  Spacer(minLength: 0)
                }
                .font(.body)
              }
            }
            Spacer(minLength: 0)
            HomeFooter(moment: moment, now: entry.date, showGroup: true)
          }
        default:
          VStack(alignment: .leading, spacing: 4) {
            HomeHeader(title: words.tonight, icon: "fork.knife", module: .kitchen)
            Spacer(minLength: 0)
            Text(meal).font(.title3.weight(.bold)).foregroundStyle(HomeTheme.ink).lineLimit(3)
              .minimumScaleFactor(0.85)
            Spacer(minLength: 0)
            HomeFooter(moment: moment, now: entry.date)
          }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .privacySensitive()
      .homeLink(moment.day.dinnerLink)
    } else {
      HomeNeutral(title: HomeWords(locale: Locale.current.language.languageCode?.identifier).tonight,
        icon: "fork.knife", module: .kitchen)
    }
  }
}

// MARK: Groceries

struct GroceriesWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "groceries", provider: HomeProvider()) { entry in
      GroceriesView(entry: entry).homeBackground()
    }
    .configurationDisplayName(Text("Groceries"))
    .description(Text("What is still on your grocery list."))
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryCircular])
  }
}

struct GroceriesView: View {
  let entry: HomeEntry
  @Environment(\.widgetFamily) private var family
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    if let moment = entry.moment, let list = moment.snapshot.groceries {
      let words = HomeWords(locale: moment.snapshot.locale)
      Group {
        switch family {
        case .accessoryCircular:
          VStack(spacing: 0) {
            Image(systemName: "cart").font(.caption).widgetAccentable()
            Text(moment.stale ? "–" : "\(list.open)").font(.title2.weight(.bold)).minimumScaleFactor(0.6)
            if !moment.stale {
              Text(words.clock(Self.minutes(moment.snapshot.updatedAt, moment))).font(.system(size: 9))
            }
          }
          .containerBackground(for: .widget) { AccessoryWidgetBackground() }
        case .accessoryRectangular:
          VStack(alignment: .leading, spacing: 0) {
            // Three lines fit the Lock Screen: the count, the items, the time.
            if list.open == 0 {
              Label(words.groceries, systemImage: "cart").font(.headline).widgetAccentable()
              Text(words.allInBasket).lineLimit(1)
            } else {
              Label("\(list.open) \(words.toGet)" as String, systemImage: "cart").font(.headline).widgetAccentable()
              Text(list.items.prefix(2).joined(separator: ", ")).lineLimit(1)
            }
            LockFooter(moment: moment, now: entry.date)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        case .systemMedium:
          VStack(alignment: .leading, spacing: 6) {
            HomeHeader(title: words.groceries, icon: "cart", module: .kitchen, trailing: list.name)
            Spacer(minLength: 0)
            if list.open == 0 {
              Text(words.allInBasket).font(.title3.weight(.bold)).foregroundStyle(HomeTheme.ink)
            } else {
              let shown = size.isAccessibilitySize ? 1 : 3
              HStack(alignment: .center, spacing: 16) {
                VStack(alignment: .leading, spacing: 0) {
                  Text("\(list.open)").font(.system(size: 44, weight: .heavy)).foregroundStyle(HomeTheme.ink)
                  Text(words.toGet).foregroundStyle(HomeTheme.muted)
                }
                .frame(minWidth: 80, alignment: .leading)
                VStack(alignment: .leading, spacing: 2) {
                  ForEach(Array(list.items.prefix(shown).enumerated()), id: \.offset) { _, item in
                    Text(item).foregroundStyle(HomeTheme.ink).lineLimit(1)
                  }
                  if list.open > min(shown, list.items.count) {
                    Text(words.more(list.open - min(shown, list.items.count))).foregroundStyle(HomeTheme.muted)
                  }
                }
                Spacer(minLength: 0)
              }
            }
            Spacer(minLength: 0)
            HomeFooter(moment: moment, now: entry.date, showGroup: true)
          }
        default:
          VStack(alignment: .leading, spacing: 2) {
            HomeHeader(title: words.groceries, icon: "cart", module: .kitchen)
            Spacer(minLength: 0)
            if list.open == 0 {
              Text(words.allInBasket).font(.title3.weight(.bold)).foregroundStyle(HomeTheme.ink)
            } else {
              Text("\(list.open)").font(.system(size: 40, weight: .heavy)).foregroundStyle(HomeTheme.ink)
              if let first = list.items.first {
                Text(first).foregroundStyle(HomeTheme.ink).lineLimit(1)
                if list.open > 1 && !size.isAccessibilitySize {
                  Text(words.more(list.open - 1)).foregroundStyle(HomeTheme.muted)
                }
              }
            }
            Spacer(minLength: 0)
            HomeFooter(moment: moment, now: entry.date)
          }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .privacySensitive()
      .homeLink(list.link)
    } else if family == .accessoryCircular {
      VStack(spacing: 0) {
        Image(systemName: "cart").font(.caption).widgetAccentable()
        Text("–").font(.title2.weight(.bold))
      }
      .containerBackground(for: .widget) { AccessoryWidgetBackground() }
    } else {
      HomeNeutral(title: HomeWords(locale: Locale.current.language.languageCode?.identifier).groceries,
        icon: "cart", module: .kitchen)
    }
  }

  /// The snapshot's time, in the Group's clock.
  static func minutes(_ date: Date, _ moment: HomeMoment) -> Int {
    let parts = HomeMoment.calendar(moment.snapshot.timeZone).dateComponents([.hour, .minute], from: date)
    return (parts.hour ?? 0) * 60 + (parts.minute ?? 0)
  }
}

// MARK: Today

struct TodayWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "today", provider: HomeProvider()) { entry in
      TodayView(entry: entry).homeBackground()
    }
    .configurationDisplayName(Text("Today"))
    .description(Text("Your next appointments and tasks."))
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular])
  }
}

struct TodayView: View {
  let entry: HomeEntry
  @Environment(\.widgetFamily) private var family
  @Environment(\.dynamicTypeSize) private var size

  var body: some View {
    if let moment = entry.moment {
      let words = HomeWords(locale: moment.snapshot.locale)
      let calendar = HomeMoment.calendar(moment.snapshot.timeZone)
      Group {
        switch family {
        case .accessoryRectangular:
          VStack(alignment: .leading, spacing: 0) {
            // Three lines fit the Lock Screen: the label, the next thing, the time.
            Label(words.today, systemImage: "calendar").font(.headline).widgetAccentable()
            Group {
              if let next = moment.upcoming.first {
                Text("\(next.allDay ? words.allDay : words.clock(next.startMinutes ?? 0)) \(next.title)")
              } else if let task = moment.day.tasks.first {
                Text(task.title)
              } else {
                Text(words.nothingLeft)
              }
            }
            .lineLimit(1)
            LockFooter(moment: moment, now: entry.date)
          }
          .frame(maxWidth: .infinity, alignment: .leading)
        case .systemMedium:
          VStack(alignment: .leading, spacing: 6) {
            HomeHeader(
              title: words.today, icon: "calendar", module: .home,
              trailing: words.weekday(entry.date, calendar: calendar))
            if moment.dayDone {
              Spacer(minLength: 0)
              Text(words.nothingLeft).font(.title3.weight(.bold)).foregroundStyle(HomeTheme.ink)
              if let first = moment.tomorrowFirst {
                Divider().overlay(HomeTheme.hair)
                HomeRowLink(link: first.link) {
                  HStack(spacing: 10) {
                    Text("\(words.tomorrow) \(first.allDay ? "" : words.clock(first.startMinutes ?? 0))")
                      .foregroundStyle(HomeTheme.muted)
                    Text(first.title).foregroundStyle(HomeTheme.ink).lineLimit(1)
                    Spacer(minLength: 0)
                  }
                }
              }
            } else {
              let rows = moment.todayRows(limit: size.isAccessibilitySize ? 2 : 3)
              // Tasks line up under the event times only when there are times.
              let timed = rows.contains { if case .event = $0 { true } else { false } }
              ForEach(Array(rows.enumerated()), id: \.offset) { index, row in
                if index > 0 { Divider().overlay(HomeTheme.hair) }
                HomeRowLink(link: row.link) { TodayRowView(row: row, words: words, timed: timed) }
              }
            }
            Spacer(minLength: 0)
            HomeFooter(moment: moment, now: entry.date, showGroup: true)
          }
        default:
          VStack(alignment: .leading, spacing: 2) {
            HomeHeader(title: words.today, icon: "calendar", module: .home)
            Spacer(minLength: 0)
            TodaySummary(moment: moment, words: words)
            Spacer(minLength: 0)
            HomeFooter(moment: moment, now: entry.date)
          }
        }
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      .privacySensitive()
      .homeLink(moment.todayLink)
    } else {
      HomeNeutral(title: HomeWords(locale: Locale.current.language.languageCode?.identifier).today,
        icon: "calendar", module: .home)
    }
  }
}

/// The small and Lock Screen Today: the next appointment, then the tasks.
struct TodaySummary: View {
  let moment: HomeMoment
  let words: HomeWords

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let next = moment.upcoming.first {
        let time = next.allDay ? words.allDay : words.clock(next.startMinutes ?? 0)
        Text(time).font(.subheadline).foregroundStyle(HomeTheme.muted)
        Text(next.title).font(.headline.weight(.bold)).foregroundStyle(HomeTheme.ink).lineLimit(2)
      } else if moment.day.taskCount == 0 {
        Text(words.nothingLeft).font(.headline.weight(.bold)).foregroundStyle(HomeTheme.ink).lineLimit(2)
        if let first = moment.tomorrowFirst {
          Text("\(words.tomorrow) \(first.allDay ? "" : words.clock(first.startMinutes ?? 0)) \(first.title)")
            .font(.subheadline).foregroundStyle(HomeTheme.muted).lineLimit(1)
        }
      } else if let task = moment.day.tasks.first {
        Text(task.title).font(.headline.weight(.bold)).foregroundStyle(HomeTheme.ink).lineLimit(2)
      }
      if moment.day.taskCount > 0 {
        (Text(words.tasks(moment.day.taskCount))
          + (moment.day.overdueCount > 0
            ? Text(", ") + Text(words.overdueCount(moment.day.overdueCount)).foregroundColor(HomeTheme.danger)
            : Text("")))
          .font(.subheadline).foregroundStyle(HomeTheme.ink).lineLimit(1)
      }
    }
  }
}

struct TodayRowView: View {
  let row: HomeMoment.TodayRow
  let words: HomeWords
  var timed = true

  var body: some View {
    HStack(spacing: 10) {
      switch row {
      case .event(let event):
        Text(event.allDay ? words.allDay : words.clock(event.startMinutes ?? 0))
          .foregroundStyle(HomeTheme.muted).frame(minWidth: 44, alignment: .leading)
        Text(event.title).foregroundStyle(HomeTheme.ink).lineLimit(1)
        Spacer(minLength: 0)
      case .task(let task):
        Image(systemName: "circle").foregroundStyle(HomeTheme.strong)
          .frame(minWidth: timed ? 44 : nil, alignment: .leading)
        Text(task.title).foregroundStyle(HomeTheme.ink).lineLimit(1)
        Spacer(minLength: 4)
        if task.overdue { Text(words.overdue).foregroundStyle(HomeTheme.danger) }
      }
    }
    .font(.body)
  }
}

// MARK: Lock Screen

/// The Lock Screen's "Updated", with the clock when stale.
struct LockFooter: View {
  let moment: HomeMoment
  let now: Date

  var body: some View {
    let words = HomeWords(locale: moment.snapshot.locale)
    HStack(spacing: 3) {
      if moment.stale { Image(systemName: "clock") }
      Text(words.updated(moment.snapshot.updatedAt, now: now, calendar: HomeMoment.calendar(moment.snapshot.timeZone)))
    }
    .font(moment.stale ? .caption2.weight(.semibold) : .caption2)
    .opacity(moment.stale ? 1 : 0.7)
    .lineLimit(1)
  }
}
