import SwiftUI

// Power on the watch (APP-1192, `designs/watch/W1192_final.md`): the price
// now, today's hours as bars, the cheapest block and tomorrow once known. It
// reads the App Group copy the electricity widget reads, which the shell
// refreshes from `GET /watch/v1/energy` on every sync. Ink only, no
// traffic-light colours: meaning is carried by shape and words. With an
// electricity meter a second page holds today's usage (`EnergyUsageView.swift`).

struct EnergyModule: WatchModule {
  let id = SharedSnapshot.energy
  var name: String { String(localized: "Power") }
  let tint = Theme.amber
  let iconColor = Theme.onAmber
  let icon = "bolt.fill"
  let versions = SharedSnapshot.energyVersions
  let snapshotPath = SharedSnapshot.energy
  let changes: Set<String> = []

  /// "29 ct · gemiddeld", from the local copy, not a wider `/modules`.
  func summary(_ entry: ModuleEntry, store: WatchStore, now: Date) -> String {
    switch EnergyRowSummary.at(now, copy: store.energy) {
    case .noPrices: String(localized: "No prices yet")
    case .stale: String(localized: "Prices out of date")
    case .price(let cents, let judgement):
      String(localized: "\(EnergyWords.signed(cents)) ct · \(EnergyWords.judgement(judgement).localizedLowercase)")
    }
  }

  func root(_ store: WatchStore) -> AnyView { AnyView(EnergyScreenView(module: self)) }
}

/// The colours only Energy uses, from its artboards.
enum EnergyTheme {
  /// Hours before now, and on the usage chart the hours to come.
  static let past = Color(red: 0x2A / 255, green: 0x2E / 255, blue: 0x2C / 255)
  /// Every other hour outside the cheapest block.
  static let bar = Color(red: 0x4A / 255, green: 0x51 / 255, blue: 0x4E / 255)
  /// The line between usage and solar.
  static let line = Color(red: 0x5E / 255, green: 0x67 / 255, blue: 0x64 / 255)
  /// The bolt on the empty and stale states.
  static let bolt = Color(red: 0xF2 / 255, green: 0xC0 / 255, blue: 0x60 / 255)
}

/// Energy's two vertical pages (APP-1316). The page last viewed is kept, so
/// Power opens on it; a widget's link sets it first (`StartList.follow`).
enum EnergyPage: String {
  case prices, usage

  static let key = "watch.energyPage"
}

struct EnergyScreenView: View {
  let module: EnergyModule
  @EnvironmentObject private var store: WatchStore
  @AppStorage(EnergyPage.key) private var page = EnergyPage.prices
  @State private var loading = false
  @State private var tried = false
  @State private var showingHours = false

  var body: some View {
    // One container for every state, so the fetch runs once per visit.
    ZStack {
      if let copy = store.energy {
        if copy.answer.usage != nil {
          // watchOS draws the page indicator, and the Crown goes on to the
          // next page past the end of one.
          TabView(selection: $page) {
            prices(copy).tag(EnergyPage.prices)
            EnergyUsageView(copy: copy, retry: retry).tag(EnergyPage.usage)
          }
          .tabViewStyle(.verticalPage)
        } else {
          prices(copy)
        }
      } else if loading || !tried {
        if page == .usage { EnergyUsageSkeleton() } else { EnergySkeleton() }
      } else {
        // No copy at all and no answer: as the shell's error screen.
        ErrorScreen().navigationTitle(module.name)
      }
    }
    .task { await load() }
    .navigationDestination(isPresented: $showingHours) {
      Group {
        if let copy = store.energy {
          prices(copy, allHours: true)
        } else {
          ErrorScreen()
        }
      }
      .navigationTitle("All hours")
      // StartList can select the same Energy path again from a widget.
      // Reveal the requested page even when the path itself didn't change.
      .onReceive(store.$link) { link in
        if link == .module(SharedSnapshot.energy) || link == .energyUsage {
          showingHours = false
        }
      }
    }
  }

  private func prices(_ copy: EnergyCopy, allHours: Bool = false) -> some View {
    // The hour moves on without the network: the copy holds today and tomorrow.
    TimelineView(.everyMinute) { context in
      switch EnergyScreen.at(context.date, copy: copy) {
      case .noAddress:
        EnergyMessage(title: String(localized: "No prices yet"), hint: String(localized: "Add an address in Energy on your iPhone."))
      case .noPrices:
        EnergyMessage(title: String(localized: "No prices yet"), hint: String(localized: "Choose a price source in Energy."))
      case .stale(let fetchedAt):
        EnergyMessage(
          title: String(localized: "Prices out of date"),
          hint: String(localized: "Last copy: \(EnergyWords.copyDate(fetchedAt)). Gather couldn't update them."),
          retry: retry)
      case .prices(let prices):
        let hours = EnergyHours(today: prices.today, tomorrow: prices.tomorrow)
        if allHours {
          EnergyAllHours(prices: prices, hours: hours)
        } else {
          EnergyPricesView(prices: prices, hours: hours) { showingHours = true }
        }
      }
    }
  }

  /// Nil while a fetch runs.
  private var retry: (() -> Void)? {
    loading ? nil : { Task { await load() } }
  }

  /// Fetches the answer; the copy stays on screen meanwhile.
  private func load() async {
    loading = true
    _ = try? await store.fetch(module)
    loading = false
    tried = true
  }
}

// MARK: - Prices

private struct EnergyPricesView: View {
  let prices: EnergyPrices
  let hours: EnergyHours
  let openHours: () -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        PriceNow(prices: prices)
        chart(prices.today, label: EnergyWords.todayLabel(prices))
        BlockLine(prices: prices)
        if !hours.coming.isEmpty {
          EnergyHourRows(hours: hours, expanded: false)
        }
        if hours.hasMore {
          Button(action: openHours) {
            HStack {
              Text("All hours")
              Spacer()
              Image(systemName: "chevron.right").accessibilityHidden(true)
            }
            .font(.headline)
            .frame(minHeight: Theme.minTarget)
          }
          .buttonStyle(.bordered)
        }
        if let tomorrow = prices.tomorrow {
          Text("Tomorrow").font(.footnote.bold()).accessibilityAddTraits(.isHeader)
          chart(tomorrow, label: EnergyWords.tomorrowLabel(tomorrow))
        } else {
          EnergyPendingPrices()
        }
        EnergyPriceFooter(prices: prices)
      }
      .foregroundStyle(Theme.ink)
      .padding(.horizontal, 4)
    }
  }

  private func chart(_ day: EnergyDayChart, label: String) -> some View {
    Button(action: openHours) {
      EnergyChart(chart: day, label: label).contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(Text(label))
    .accessibilityHint("Tap for all hours.")
  }
}

/// "Nu · 11:00–12:00" over the price, so it is visibly the hour now (APP-1315).
private struct PriceNow: View {
  let prices: EnergyPrices
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Text("Now · \(EnergyWords.clock(prices.hour.start))–\(EnergyWords.clock(prices.hour.end))")
        .font(.system(size: typeSize.isAccessibilitySize ? 15 : 12)).foregroundStyle(Theme.muted)
      if typeSize.isAccessibilitySize {
        // Larger text: price and judgement stack.
        price(52, unit: 22)
        judgement.font(.system(size: 20, weight: .semibold))
      } else {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          price(40, unit: 17)
          Spacer(minLength: 0)
          judgement.font(.system(size: 15, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
        }
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(
      Text(
        "Now \(EnergyWords.clock(prices.hour.start)) to \(EnergyWords.clock(prices.hour.end)): \(EnergyWords.signed(prices.cents)) cents, \(EnergyWords.judgement(prices.judgement))"
      ))
  }

  private func price(_ size: CGFloat, unit: CGFloat) -> some View {
    (Text(EnergyWords.signed(prices.cents)).font(.system(size: size, weight: .bold, design: .rounded).monospacedDigit())
      + Text(" ct").font(.system(size: unit, weight: .bold, design: .rounded)))
      .lineLimit(1)
      .minimumScaleFactor(0.6)
  }

  private var judgement: Text { Text(EnergyWords.judgement(prices.judgement)) }
}

/// "Goedkoopst vandaag · 14:00–17:00 · 19 ct", or "Negatief tot 15:00".
private struct BlockLine: View {
  let prices: EnergyPrices

  var body: some View {
    if prices.negativeUntil != nil || prices.block != nil {
      VStack(alignment: .leading, spacing: 1) {
        if let until = prices.negativeUntil {
          Text("Negative until \(EnergyWords.clock(until))").font(.system(size: 13))
        } else if let line = prices.block {
          Text(EnergyWords.title(line.title)).font(.system(size: 12)).foregroundStyle(Theme.muted)
        }
        if let block = prices.block?.block {
          HStack(alignment: .firstTextBaseline) {
            Text("\(EnergyWords.clock(block.interval.start))–\(EnergyWords.clock(block.interval.end))")
              .font(.system(size: 15))
            Spacer(minLength: 4)
            Text(EnergyWords.cents(block.cents))
              .font(.system(size: 17, weight: .bold, design: .rounded).monospacedDigit())
          }
          .lineLimit(1)
          .minimumScaleFactor(0.8)
        }
      }
      .accessibilityElement(children: .combine)
    }
  }
}

/// A day's hours as bars, 00 to 24: past hours dimmed, the cheapest block
/// filled ink, the hour now an ink outline with a mark under it. Bars scale
/// from zero; prices below it hang under a zero line.
private struct EnergyChart: View {
  let chart: EnergyDayChart
  let label: String
  private let height: CGFloat = 46
  private let gap: CGFloat = 2

  var body: some View {
    VStack(spacing: 0) {
      GeometryReader { space in
        let count = max(chart.bars.count, 1)
        let width = max(1, (space.size.width - gap * CGFloat(count - 1)) / CGFloat(count))
        ZStack(alignment: .topLeading) {
          if chart.hasNegative {
            Rectangle().fill(Theme.muted.opacity(0.6)).frame(width: space.size.width, height: 1)
              .offset(y: chart.zero(in: height))
          }
          ForEach(Array(chart.bars.enumerated()), id: \.offset) { index, bar in
            let (top, barHeight) = chart.frame(bar, in: height)
            BarShape(bar: bar)
              .frame(width: width, height: barHeight)
              .offset(x: CGFloat(index) * (width + gap), y: top)
          }
        }
      }
      .frame(height: height)
      if let index = chart.bars.firstIndex(where: \.current) {
        GeometryReader { space in
          let count = max(chart.bars.count, 1)
          let width = max(1, (space.size.width - gap * CGFloat(count - 1)) / CGFloat(count))
          Capsule().fill(Theme.ink).frame(width: width, height: 3)
            .offset(x: CGFloat(index) * (width + gap))
        }
        .frame(height: 3)
        .padding(.top, 3)
      }
      EnergyAxis(labels: chart.axis(), count: chart.bars.count, gap: gap).padding(.top, 2)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(label))
  }
}

/// A bar's fill by its kind; the hour now adds an ink outline over it, so
/// inside the cheapest block it is filled and outlined both. Outside the block
/// the hour now is the outline alone.
struct BarShape: View {
  let bar: EnergyDayChart.Bar

  var body: some View {
    let shape = RoundedRectangle(cornerRadius: 1.5)
    ZStack {
      switch (bar.kind, bar.current) {
      case (.cheapest, _): shape.fill(Theme.ink)
      case (_, true): Color.clear
      case (.past, false): shape.fill(EnergyTheme.past)
      case (.other, false): shape.fill(EnergyTheme.bar)
      }
      if bar.current { shape.strokeBorder(Theme.ink, lineWidth: 1.5) }
    }
  }
}

/// 00, 06, 12 and 18 under the bars that start then, also on a 23- or 25-hour day.
struct EnergyAxis: View {
  let labels: [EnergyAxisLabel]
  let count: Int
  let gap: CGFloat

  var body: some View {
    GeometryReader { space in
      // A bar and its gap, as both charts place them.
      let step = (space.size.width + gap) / CGFloat(max(count, 1))
      ForEach(labels, id: \.hour) { label in
        Text(String(format: "%02d", label.hour))
          .font(.system(size: 10).monospacedDigit())
          .foregroundStyle(Theme.muted)
          .offset(x: CGFloat(label.index) * step)
      }
    }
    .frame(height: 12)
    .accessibilityHidden(true)
  }
}

// MARK: - States

/// Nothing to draw, or out of date: the bolt, what is wrong, and what helps.
struct EnergyMessage: View {
  let title: String
  let hint: String
  var retry: (() -> Void)?

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        Image(systemName: "bolt.fill").font(.system(size: 24)).foregroundStyle(EnergyTheme.bolt)
          .accessibilityHidden(true)
        Text(title).font(.system(size: 14, weight: .semibold)).multilineTextAlignment(.center)
        Text(hint).font(.system(size: 12)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
        if let retry {
          Button(action: retry) {
            Text("Try again").font(.system(size: 15, weight: .semibold))
              .frame(maxWidth: .infinity, minHeight: Theme.minTarget)
          }
          .buttonStyle(.borderedProminent)
          .tint(Theme.button)
        }
        OfflineFooter()
      }
      .foregroundStyle(Theme.ink)
      .padding(.horizontal, 8)
      .padding(.top, 16)
    }
  }
}

/// The first sync, with no copy yet: the screen's shape.
private struct EnergySkeleton: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      RoundedRectangle(cornerRadius: 6).fill(Theme.row).frame(width: 96, height: 12)
      HStack(alignment: .bottom) {
        RoundedRectangle(cornerRadius: 10).fill(Theme.row).frame(width: 84, height: 36)
        Spacer()
        RoundedRectangle(cornerRadius: 6).fill(Theme.row).frame(width: 62, height: 14)
      }
      HStack(alignment: .bottom, spacing: 2) {
        ForEach(0..<24, id: \.self) { _ in RoundedRectangle(cornerRadius: 1.5).fill(Theme.row).frame(height: 24) }
      }
      .frame(height: 46, alignment: .bottom)
      RoundedRectangle(cornerRadius: 6).fill(Theme.row).frame(width: 110, height: 12)
      RoundedRectangle(cornerRadius: 6).fill(Theme.row).frame(width: 150, height: 16)
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 4)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Loading prices"))
  }
}

// MARK: - Words

enum EnergyWords {
  static func judgement(_ judgement: EnergyJudgement) -> String {
    switch judgement {
    case .cheap: String(localized: "Cheap")
    case .average: String(localized: "Average")
    case .expensive: String(localized: "Expensive")
    }
  }

  /// "−4": a real minus sign, as the artboards write it.
  static func signed(_ cents: Int) -> String {
    cents < 0 ? "\u{2212}\(-cents)" : "\(cents)"
  }

  static func cents(_ cents: Int) -> String {
    String(localized: "\(signed(cents)) ct")
  }

  /// On the watch's clock, as the chart's axis (`EnergyDayChart.axis`).
  static func clock(_ date: Date) -> String {
    date.formatted(.dateTime.hour(.twoDigits(amPM: .omitted)).minute(.twoDigits))
  }

  /// "zo 6 dec, 22:10": when the stale copy was fetched.
  static func copyDate(_ date: Date) -> String {
    "\(date.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))), \(clock(date))"
  }

  static func title(_ title: EnergyBlockLine.Title) -> String {
    switch title {
    case .today: String(localized: "Cheapest today")
    case .now(let until): String(localized: "Cheapest now, until \(clock(until))")
    case .tomorrow: String(localized: "Cheapest tomorrow")
    }
  }

  static func footer(_ prices: EnergyPrices) -> String? {
    switch prices.basis {
    case .allIn: String(localized: "Including VAT and energy tax · updated \(clock(prices.fetchedAt))")
    case .market: String(localized: "Market price, excluding VAT and tax")
    case nil: nil
    }
  }

  /// VoiceOver: "Prijs per uur vandaag. Nu 29 cent. Goedkoopst 14:00 tot
  /// 17:00, gemiddeld 19 cent. Duurst om 08:00, 35 cent."
  static func todayLabel(_ prices: EnergyPrices) -> String {
    var parts = [
      String(localized: "Price per hour today."),
      String(localized: "Now \(signed(prices.cents)) cents."),
    ]
    parts += details(prices.today)
    return parts.joined(separator: " ")
  }

  static func tomorrowLabel(_ chart: EnergyDayChart) -> String {
    ([String(localized: "Price per hour tomorrow.")] + details(chart)).joined(separator: " ")
  }

  private static func details(_ chart: EnergyDayChart) -> [String] {
    var parts: [String] = []
    if let block = chart.cheapest {
      parts.append(
        String(
          localized:
            "Cheapest \(clock(block.interval.start)) to \(clock(block.interval.end)), average \(signed(block.cents)) cents."
        ))
    }
    if let dearest = chart.dearest {
      parts.append(
        String(
          localized: "Most expensive at \(clock(dearest.start)), \(signed(EnergyPrice.cents(dearest.price))) cents."))
    }
    return parts
  }
}
