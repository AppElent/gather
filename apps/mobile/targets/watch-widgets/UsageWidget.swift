import SwiftUI
import WidgetKit

struct UsageEntry: TimelineEntry {
  let date: Date
  let glance: Glance<UsageGlance>
}

struct UsageProvider: TimelineProvider {
  func placeholder(in context: Context) -> UsageEntry { UsageEntry(date: Date(), glance: .ready(.noMeter)) }

  func getSnapshot(in context: Context, completion: @escaping (UsageEntry) -> Void) {
    Task { completion(await entries()[0]) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<UsageEntry>) -> Void) {
    Task { completion(Timeline(entries: await entries(), policy: .never)) }
  }

  private func entries() async -> [UsageEntry] {
    let snapshot = await SharedCopies.answer(SharedSnapshot.energy, versions: SharedSnapshot.energyVersions, as: EnergyAnswer.self)
    let copy = snapshot.map { EnergyCopy(answer: $0.value, fetchedAt: $0.fetchedAt) }
    let paired = await SharedCopies.isPaired()
    return UsageGlance.timeline(from: Date()).map { date in
      UsageEntry(date: date, glance: .of(paired: paired, copy.map { UsageGlance.at(date, copy: $0) }))
    }
  }
}

struct UsageWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: "usage", provider: UsageProvider()) { entry in
      UsageView(glance: entry.glance).widgetURL(WidgetLink.energyUsage.url).widgetBackground()
    }
    .configurationDisplayName(Text("Usage today"))
    .description(Text("Today's energy usage and cost."))
    .supportedFamilies([.accessoryCircular, .accessoryCorner, .accessoryInline, .accessoryRectangular])
  }
}

struct WidgetMessage: View {
  let title: LocalizedStringKey
  let message: LocalizedStringKey
  let hint: LocalizedStringKey
  var stamp: Date? = nil
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        HStack {
          WidgetTitle(text: Text(title), color: WidgetTheme.home)
          if let stamp { Text(stamp, format: .dateTime.weekday().hour().minute()).font(.caption2) }
        }
        Text(message).font(.headline).lineLimit(1).minimumScaleFactor(0.7)
        Text(hint).font(.caption).foregroundStyle(WidgetTheme.muted).lineLimit(1).minimumScaleFactor(0.7)
      }.frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryInline: Text(message)
    case .accessoryCircular:
      ZStack { AccessoryWidgetBackground(); Text("–").font(WidgetTheme.number(18)) }.accessibilityLabel(Text(message))
    default: Text("–").font(WidgetTheme.number(18)).accessibilityLabel(Text(message))
    }
  }
}

struct UsageView: View {
  let glance: Glance<UsageGlance>
  @Environment(\.widgetFamily) private var family
  @Environment(\.dynamicTypeSize) private var size
  @Environment(\.locale) private var locale

  var body: some View {
    switch glance {
    case .notPaired: NotPairedView()
    case .waiting: WaitingView(title: "Usage")
    case .ready(.noMeter):
      WidgetMessage(title: "Usage", message: "No electricity meter", hint: "Connect a meter in Energy.")
    case .ready(.manual):
      WidgetMessage(title: "Usage", message: "No usage per hour", hint: "Connect Home Assistant.")
    case .ready(.noHours(let early)):
      WidgetMessage(title: "Usage", message: "No hours yet today",
        hint: early ? "First hour after 01:00." : "Check Sources in Energy.")
    case .ready(.stale(let date)):
      WidgetMessage(title: "Usage", message: "Usage out of date", hint: "Open Gather on your watch.", stamp: date)
    case .ready(.measured(let day)): measured(day)
    }
  }

  private func number(_ kwh: Double) -> String {
    kwh.formatted(.number.locale(locale).precision(.fractionLength(1)))
  }

  @ViewBuilder private func measured(_ day: EnergyUsageDay) -> some View {
    let value = number(day.consumptionKwh)
    let amount = "\(value) kWh"
    let cost = price(day.cost)
    switch family {
    case .accessoryCircular:
      VStack(spacing: 0) {
        Text(value).font(WidgetTheme.number(17)).minimumScaleFactor(0.5).lineLimit(1)
        Text(verbatim: "kWh").font(.caption2).widgetAccentable()
      }.padding(3).background(AccessoryWidgetBackground()).accessibilityElement(children: .combine)
    case .accessoryCorner:
      Text(amount).font(WidgetTheme.number(14)).widgetCurvesContent()
    case .accessoryInline:
      if let cost { Text("\(amount) · \(cost) today") } else { Text("\(amount) today") }
    default:
      VStack(alignment: .leading, spacing: 0) {
        HStack {
          WidgetTitle(text: Text("Usage"), color: WidgetTheme.home, icon: "bolt.fill")
          if !size.isAccessibilitySize, let until = day.until {
            Spacer(minLength: 2)
            Text("until \(clock(until))").font(.caption2).foregroundStyle(WidgetTheme.muted)
          }
        }
        let layout = size.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0)) : AnyLayout(HStackLayout(spacing: 4))
        layout {
          Text(amount).font(WidgetTheme.number(20))
          if let cost {
            if !size.isAccessibilitySize { Spacer(minLength: 0) }
            Text(cost).font(WidgetTheme.number(15))
          }
        }
        if !size.isAccessibilitySize { detail(day).font(.caption).foregroundStyle(WidgetTheme.muted) }
      }.lineLimit(1).minimumScaleFactor(0.7).frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private func price(_ cost: EnergyUsageDay.Cost) -> String? {
    guard case .cents(let cents) = cost else { return nil }
    let amount = (abs(Double(cents)) / 100).formatted(.currency(code: "EUR").locale(locale))
    return cents < 0 ? "−" + amount : amount
  }

  @ViewBuilder private func detail(_ day: EnergyUsageDay) -> some View {
    if day.sourceBehind { Text("Source behind") }
    else if day.cost == .noContract { Text("Cost: no contract") }
    else if day.cost == .noPrices || day.cost == .unknown { Text("Cost not yet known") }
    else if let exported = day.exportKwh, exported > 0 { Text("Returned \(number(exported)) kWh") }
    else if let own = day.ownKwh { Text("Solar and battery \(number(own)) kWh") }
    else if let source = day.source {
      Text(day.updatedAt.map { "\(source) · \(clock($0))" } ?? source)
    }
  }
}
