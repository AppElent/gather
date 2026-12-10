import RelevanceKit
import SwiftUI
import WidgetKit

// Electricity price (`W1102-Energie`): the price now, judged against the day,
// the next eight hours and the cheapest block. Option A: ink and a gauge, no
// traffic-light colours; meaning is carried by shape and words.

struct EnergyEntry: TimelineEntry {
  let date: Date
  let glance: EnergyGlance
}

struct EnergyProvider: TimelineProvider {
  func placeholder(in context: Context) -> EnergyEntry {
    EnergyEntry(date: Date(), glance: .price(EnergySample.moment))
  }

  func getSnapshot(in context: Context, completion: @escaping (EnergyEntry) -> Void) {
    Task { completion(await entries(from: Date()).first ?? placeholder(in: context)) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<EnergyEntry>) -> Void) {
    // One entry per hour the copy holds, so the widget moves on without the
    // network; the watch app reloads it after the next sync.
    Task { completion(Timeline(entries: await entries(from: Date()), policy: .never)) }
  }

  /// The Smart Stack's clues. watchOS reads these and ignores a timeline
  /// entry's `TimelineEntryRelevance` score, which is for iPhone and iPad.
  func relevance() async -> WidgetRelevance<Void> {
    let paired = await SharedCopies.isPaired()
    let intervals = EnergyGlance.relevantIntervals(from: Date(), answer: await sharedCopy()?.value, paired: paired)
    return WidgetRelevance(intervals.map { WidgetRelevanceAttribute(context: Self.clue($0)) })
  }

  private static func clue(_ interval: DateInterval) -> RelevantContext {
    if #available(watchOS 26, *) {
      // `.scheduled` ranks highest of the date kinds.
      return .date(interval: interval, kind: .scheduled)
    }
    return .date(from: interval.start, to: interval.end)
  }

  private func sharedCopy() async -> (value: EnergyAnswer, fetchedAt: Date)? {
    await SharedCopies.answer(SharedSnapshot.energy, versions: SharedSnapshot.energyVersions, as: EnergyAnswer.self)
  }

  private func entries(from now: Date) async -> [EnergyEntry] {
    let paired = await SharedCopies.isPaired()
    let copy = await sharedCopy()
    return EnergyGlance.timeline(from: now, answer: copy?.value).map { date in
      EnergyEntry(
        date: date, glance: EnergyGlance.at(date, answer: copy?.value, fetchedAt: copy?.fetchedAt, paired: paired))
    }
  }
}

struct EnergyWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: EnergyGlance.widgetKind, provider: EnergyProvider()) { entry in
      // Opens the watch app's Energy screen (APP-1192).
      EnergyView(glance: entry.glance)
        .widgetURL(WidgetLink.module(SharedSnapshot.energy).url)
        .widgetBackground()
    }
    .configurationDisplayName(Text("Electricity price"))
    .description(Text("The price now and the cheapest hours."))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryInline, .accessoryCorner])
  }
}

struct EnergyView: View {
  let glance: EnergyGlance
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch glance {
    case .notPaired: NotPairedView()
    case .waiting: WaitingView(title: "Electricity price")
    case .noPrices: EnergyMessage(title: "No prices yet", hint: "Choose a price source in Energy.", time: nil)
    case .stale(let fetchedAt): EnergyMessage(title: "Prices out of date", hint: "Open Gather on your watch.", time: fetchedAt)
    case .price(let moment):
      switch family {
      case .accessoryRectangular: EnergyRectangular(moment: moment)
      case .accessoryInline: Text(EnergyText.inline(moment))
      case .accessoryCorner:
        Text("\(moment.cents)")
          .font(WidgetTheme.number(20))
          .widgetCurvesContent()
          .widgetLabel { EnergyGauge(moment: moment) }
          .accessibilityLabel(EnergyText.spoken(moment))
      default: EnergyGauge(moment: moment).accessibilityLabel(EnergyText.spoken(moment))
      }
    }
  }
}

/// No prices, or out of date: words in rectangle and line, "–" in the round ones.
struct EnergyMessage: View {
  let title: LocalizedStringKey
  let hint: LocalizedStringKey
  let time: Date?
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        WidgetTitle(text: Text("Power"), color: WidgetTheme.home, icon: "bolt.fill")
        HStack {
          Text(title).font(.headline)
          if let time { Text(clock(time)).foregroundStyle(WidgetTheme.muted) }
        }
        Text(hint).foregroundStyle(WidgetTheme.muted).lineLimit(2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryInline:
      Text(title)
    case .accessoryCorner:
      Text("–").font(WidgetTheme.number(20)).widgetLabel { Text(title) }
    default:
      ZStack {
        AccessoryWidgetBackground()
        VStack(spacing: -2) {
          Text("–").font(WidgetTheme.number(20))
          Text("ct").font(.system(size: 10)).foregroundStyle(WidgetTheme.muted)
        }
      }
      .accessibilityLabel(Text(title))
    }
  }
}

/// A 270° gauge from today's cheapest to dearest hour; its dot is the price now.
struct EnergyGauge: View {
  let moment: EnergyMoment

  var body: some View {
    Gauge(value: moment.price, in: moment.low...max(moment.high, moment.low + 0.0001)) {
      Text("ct")
    } currentValueLabel: {
      VStack(spacing: -3) {
        Text("\(moment.cents)").font(WidgetTheme.number(18)).minimumScaleFactor(0.6)
        Text("ct").font(.system(size: 9)).foregroundStyle(WidgetTheme.muted)
      }
    }
    .gaugeStyle(.accessoryCircular)
    .tint(WidgetTheme.track)
  }
}

// Rectangular (`W1315-Energie`, option A): "Nu" ties the big number to the
// hour now, and that hour's bar is the first one, with a tick under it.
struct EnergyRectangular: View {
  let moment: EnergyMoment
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    VStack(alignment: .leading, spacing: 1) {
      HStack {
        WidgetTitle(text: Text("Power"), color: WidgetTheme.home, icon: "bolt.fill")
        Spacer(minLength: 4)
        Text(EnergyText.judgement(moment.judgement)).foregroundStyle(WidgetTheme.muted).lineLimit(1)
      }
      HStack(alignment: .bottom, spacing: 6) {
        HStack(alignment: .firstTextBaseline, spacing: 3) {
          Text("Now").font(.system(size: 12, weight: .semibold)).foregroundStyle(WidgetTheme.muted)
          (Text("\(moment.cents)").font(WidgetTheme.number(24)) + Text(" ct").font(.system(size: 13)))
        }
        .lineLimit(1)
        .fixedSize()
        // Larger text keeps "Now", the price and the judgement, and drops the bars.
        if !typeSize.isAccessibilitySize {
          Spacer(minLength: 0)
          EnergyBars(moment: moment)
        }
      }
      if let line = EnergyText.cheapest(moment) {
        Text(line).font(.system(size: 13)).foregroundStyle(WidgetTheme.muted).lineLimit(1)
          .minimumScaleFactor(0.8)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .accessibilityElement(children: .combine)
  }
}

/// Eight hours from now, scaled from zero to the dearest of those eight: the
/// cheapest block filled ink, the rest dark grey, the hour now an ink outline
/// (filled inside the block) with a tick under it, and a gap at midnight. On a
/// tinted face the shapes still tell them apart.
struct EnergyBars: View {
  let moment: EnergyMoment

  static let height: CGFloat = 24
  static let width: CGFloat = 7

  var body: some View {
    HStack(alignment: .top, spacing: 3) {
      ForEach(moment.bars, id: \.start) { bar in
        VStack(spacing: 2) {
          shape(bar)
            .frame(width: Self.width, height: moment.barHeight(bar, in: Self.height))
            .frame(height: Self.height, alignment: .bottom)
          RoundedRectangle(cornerRadius: 1)
            .fill(bar.current ? WidgetTheme.ink : .clear)
            .frame(width: Self.width, height: 3)
            .widgetAccentable()
        }
        .padding(.leading, bar.newDay ? 4 : 0)
      }
    }
    .accessibilityHidden(true)
  }

  @ViewBuilder private func shape(_ bar: EnergyMoment.Bar) -> some View {
    let shape = RoundedRectangle(cornerRadius: 2)
    if bar.cheapest {
      shape.fill(WidgetTheme.ink).widgetAccentable()
    } else if bar.current {
      shape.strokeBorder(WidgetTheme.ink, lineWidth: 1.5).widgetAccentable()
    } else {
      shape.fill(WidgetTheme.track)
    }
  }
}

enum EnergyText {
  static func judgement(_ judgement: EnergyJudgement) -> String {
    switch judgement {
    case .cheap: String(localized: "Cheap")
    case .average: String(localized: "Average")
    case .expensive: String(localized: "Expensive")
    }
  }

  /// The rectangular's third line: when the cheapest block starts, or until
  /// when it lasts, with its price; nil when no block is known.
  static func cheapest(_ moment: EnergyMoment) -> String? {
    guard let block = moment.block, let cents = moment.blockCents else { return nil }
    return block.start <= moment.hourStart
      ? String(localized: "Cheap until \(clock(block.end)) · \(cents) ct")
      : String(localized: "Cheapest \(clock(block.start)) · \(cents) ct")
  }

  static func inline(_ moment: EnergyMoment) -> String {
    switch moment.inline {
    case .cheapestAt(let start): String(localized: "\(moment.cents) ct · cheapest \(clock(start))")
    case .cheapUntil(let end): String(localized: "\(moment.cents) ct · cheap until \(clock(end))")
    case .none: String(localized: "\(moment.cents) ct")
    }
  }

  static func spoken(_ moment: EnergyMoment) -> Text {
    Text("\(moment.cents) cents per kilowatt hour, \(judgement(moment.judgement))")
  }
}

/// The gallery's and the placeholder's hour: 29 cents, cheapest in three
/// hours at 18 cents.
enum EnergySample {
  static var moment: EnergyMoment {
    let hour = Calendar.current.dateInterval(of: .hour, for: Date())?.start ?? Date()
    let prices = [0.29, 0.27, 0.24, 0.19, 0.17, 0.18, 0.25, 0.33]
    let bars = prices.enumerated().map { index, price in
      EnergyMoment.Bar(
        start: hour.addingTimeInterval(Double(index) * 3600), price: price, cheapest: (3...5).contains(index),
        current: index == 0)
    }
    let block = DateInterval(start: hour.addingTimeInterval(3 * 3600), duration: 3 * 3600)
    return EnergyMoment(
      hourStart: hour, price: 0.29, judgement: .expensive, bars: bars, low: 0.17, high: 0.33, block: block,
      blockPrice: 0.18, inline: .cheapestAt(block.start))
  }
}
