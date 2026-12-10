import SwiftUI

// Energy's second page (APP-1316, `designs/watch/W1316_final.md`): today's
// usage and cost so far, its hours as bars with solar under the line, and
// where the electricity came from. It draws the same copy as the prices page.

struct EnergyUsageView: View {
  let copy: EnergyCopy
  /// Nil while a fetch runs.
  let retry: (() -> Void)?

  var body: some View {
    // The mark moves with the hour, and at midnight the copy goes stale.
    TimelineView(.everyMinute) { context in
      switch EnergyUsageScreen.at(context.date, copy: copy) {
      case .meterReadingsOnly:
        EnergyMessage(
          title: String(localized: "No usage per hour"),
          hint: String(localized: "Meter readings alone give no usage per hour. Connect Home Assistant in Energy."))
      case .stale(let fetchedAt):
        EnergyMessage(
          title: String(localized: "Usage out of date"),
          hint: String(localized: "Last copy: \(EnergyWords.copyDate(fetchedAt)). Gather couldn't update it."),
          retry: retry)
      case .day(let day):
        ScrollView { EnergyUsageContent(day: day, footer: OfflineFooter()) }
      case nil:
        EmptyView()
      }
    }
  }
}

/// The page without its scroll view. The shell's footer comes from outside, so
/// this draws from the day alone.
struct EnergyUsageContent<Footer: View>: View {
  let day: EnergyUsageDay
  let footer: Footer
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      VStack(alignment: .leading, spacing: 0) {
        Text(day.until.map { String(localized: "Today until \(EnergyWords.clock($0))") } ?? String(localized: "Today"))
          .font(.system(size: typeSize.isAccessibilitySize ? 15 : 12)).foregroundStyle(Theme.muted)
        if day.until == nil {
          Text("No hours yet today").font(.system(size: 15, weight: .semibold))
            .fixedSize(horizontal: false, vertical: true)
        } else {
          UsageNow(day: day)
        }
      }
      if day.sourceBehind, let until = day.until {
        VStack(alignment: .leading, spacing: 1) {
          Text("No new hours since \(EnergyWords.clock(until))").font(.system(size: 13, weight: .semibold))
          hint(String(localized: "Check Sources in Energy."))
        }
        .fixedSize(horizontal: false, vertical: true)
        .accessibilityElement(children: .combine)
      }
      UsageChart(chart: day.chart, label: UsageWords.chart(day))
      if day.until != nil {
        facts
      } else if day.sourceBehind {
        hint(String(localized: "Check Sources in Energy."))
      } else if let end = day.firstHourEnd {
        hint(String(localized: "The first hour appears shortly after \(EnergyWords.clock(end))."))
      }
      if let source = UsageWords.footer(day) {
        Text(source).font(.system(size: 11)).foregroundStyle(Theme.muted)
          .fixedSize(horizontal: false, vertical: true)
      }
      footer
    }
    .foregroundStyle(Theme.ink)
    .padding(.horizontal, 4)
  }

  private var facts: some View {
    VStack(alignment: .leading, spacing: 4) {
      UsageFacts(day: day)
      switch day.cost {
      case .noContract: hint(String(localized: "Choose a contract in Energy."))
      case .noPrices: hint(String(localized: "Not available yet"))
      case .cents, .unknown: EmptyView()
      }
    }
  }

  private func hint(_ text: String) -> some View {
    Text(text).font(.system(size: 12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
  }
}

/// "4,1 kWh" with "€ 1,21" on its right, or under it at the larger text sizes.
private struct UsageNow: View {
  let day: EnergyUsageDay
  @Environment(\.dynamicTypeSize) private var typeSize

  var body: some View {
    Group {
      if typeSize.isAccessibilitySize {
        VStack(alignment: .leading, spacing: 0) {
          usage(52, unit: 22)
          cost(20)
        }
      } else {
        // A small watch and a day above ten kWh: a smaller figure, never a cut one.
        ViewThatFits(in: .horizontal) {
          row(40, unit: 17)
          row(32, unit: 14)
          row(26, unit: 12)
        }
      }
    }
    .accessibilityElement(children: .combine)
  }

  private func row(_ size: CGFloat, unit: CGFloat) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 6) {
      usage(size, unit: unit)
      Spacer(minLength: 0)
      cost(15)
    }
  }

  private func usage(_ size: CGFloat, unit: CGFloat) -> some View {
    (Text(UsageWords.kwh(day.consumptionKwh))
      .font(.system(size: size, weight: .bold, design: .rounded).monospacedDigit())
      + Text(verbatim: " kWh").font(.system(size: unit, weight: .bold, design: .rounded)))
      .lineLimit(1)
      .minimumScaleFactor(0.6)
  }

  @ViewBuilder private func cost(_ size: CGFloat) -> some View {
    if let cost = UsageWords.cost(day.cost) {
      Text(cost).font(.system(size: size, weight: .semibold).monospacedDigit()).lineLimit(1).minimumScaleFactor(0.7)
    }
  }
}

/// Label left, value right. All values go under their labels at the larger text
/// sizes, and where a small watch cannot fit every row.
private struct UsageFacts: View {
  let day: EnergyUsageDay
  @Environment(\.dynamicTypeSize) private var typeSize

  private struct Fact: Identifiable {
    let label: String
    let value: String
    var id: String { label }
  }

  private var facts: [Fact] {
    var facts = [Fact(label: String(localized: "From the grid"), value: UsageWords.amount(day.importKwh))]
    if let own = day.ownKwh {
      facts.append(Fact(label: String(localized: "Solar and battery"), value: UsageWords.amount(own)))
    }
    if let returned = day.exportKwh {
      facts.append(Fact(label: String(localized: "Returned"), value: UsageWords.amount(returned)))
    }
    facts.append(
      Fact(
        label: day.hasGas ? String(localized: "Energy cost") : String(localized: "Electricity cost"),
        value: UsageWords.cost(day.cost) ?? "\u{2014}"))
    return facts
  }

  var body: some View {
    if typeSize.isAccessibilitySize {
      stacked(label: 17, value: 20)
    } else {
      ViewThatFits(in: .horizontal) {
        rows(label: 14, value: 15)
        rows(label: 12, value: 13)
        stacked(label: 12, value: 15)
      }
    }
  }

  private func rows(label: CGFloat, value: CGFloat) -> some View {
    VStack(spacing: 4) {
      ForEach(facts) { fact in
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          name(fact, label)
          Spacer(minLength: 0)
          amount(fact, value)
        }
        .accessibilityElement(children: .combine)
      }
    }
  }

  private func stacked(label: CGFloat, value: CGFloat) -> some View {
    VStack(alignment: .leading, spacing: 4) {
      ForEach(facts) { fact in
        VStack(alignment: .leading, spacing: 0) {
          name(fact, label)
          amount(fact, value)
        }
        .accessibilityElement(children: .combine)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func name(_ fact: Fact, _ size: CGFloat) -> some View {
    Text(fact.label).font(.system(size: size)).foregroundStyle(Theme.muted).lineLimit(1)
  }

  private func amount(_ fact: Fact, _ size: CGFloat) -> some View {
    Text(fact.value).font(.system(size: size, weight: .semibold).monospacedDigit()).lineLimit(1)
  }
}

/// Every hour of the day: usage in ink above the line, solar in amber under
/// it, a stub for each hour still to come and a mark under the hour now.
private struct UsageChart: View {
  let chart: EnergyUsageChart
  let label: String
  private let gap: CGFloat = 2

  var body: some View {
    let height: CGFloat = chart.hasSolar ? 48 : 34
    VStack(spacing: 0) {
      GeometryReader { space in
        let count = CGFloat(max(chart.bars.count, 1))
        let width = max(1, (space.size.width - gap * (count - 1)) / count)
        let line = chart.line(in: height)
        ZStack(alignment: .topLeading) {
          Rectangle().fill(EnergyTheme.line).frame(width: space.size.width, height: 1).offset(y: line)
          ForEach(Array(chart.bars.enumerated()), id: \.offset) { index, bar in
            let x = CGFloat(index) * (width + gap)
            let sizes = chart.sizes(bar, in: height)
            if bar.coming {
              Rectangle().fill(EnergyTheme.past).frame(width: width, height: 2).offset(x: x, y: line - 2)
            }
            if let usage = sizes.usage {
              RoundedRectangle(cornerRadius: 1.5).fill(Theme.ink).frame(width: width, height: usage)
                .offset(x: x, y: line - usage)
            }
            if let solar = sizes.solar {
              RoundedRectangle(cornerRadius: 1.5).fill(Theme.amber).frame(width: width, height: solar)
                .offset(x: x, y: line + 1)
            }
            if bar.current {
              Capsule().fill(Theme.ink).frame(width: width, height: 3).offset(x: x, y: height + 4)
            }
          }
        }
      }
      // The line's point, then the mark's gap and height.
      .frame(height: height + 7)
      EnergyAxis(labels: chart.axis(), count: chart.bars.count, gap: gap).padding(.top, 2)
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(label))
  }
}

/// The first sync with the usage page open: the page's shape.
struct EnergyUsageSkeleton: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      RoundedRectangle(cornerRadius: 6).fill(Theme.row).frame(width: 96, height: 12)
      HStack(alignment: .bottom) {
        RoundedRectangle(cornerRadius: 10).fill(Theme.row).frame(width: 84, height: 36)
        Spacer()
        RoundedRectangle(cornerRadius: 6).fill(Theme.row).frame(width: 52, height: 14)
      }
      HStack(spacing: 2) {
        ForEach(0..<24, id: \.self) { _ in RoundedRectangle(cornerRadius: 1.5).fill(Theme.row).frame(height: 20) }
      }
      .frame(height: 48)
      ForEach(0..<2, id: \.self) { _ in
        RoundedRectangle(cornerRadius: 6).fill(Theme.row).frame(maxWidth: .infinity).frame(height: 14)
      }
      Spacer(minLength: 0)
    }
    .padding(.horizontal, 4)
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text("Loading usage"))
  }
}

private enum UsageWords {
  /// "4,1": one decimal, as the artboards write it.
  static func kwh(_ value: Double) -> String { value.formatted(.number.precision(.fractionLength(1))) }

  static func amount(_ value: Double) -> String { String(localized: "\(kwh(value)) kWh") }

  /// "€ 1,21", and "−€ 1,36" with a real minus sign when the day earned money.
  static func cost(_ cost: EnergyUsageDay.Cost) -> String? {
    guard case .cents(let cents) = cost else { return nil }
    let amount = (Double(abs(cents)) / 100).formatted(.currency(code: "EUR"))
    return cents < 0 ? "\u{2212}\(amount)" : amount
  }

  /// "Home Assistant · bijgewerkt 11:04".
  static func footer(_ day: EnergyUsageDay) -> String? {
    guard let source = day.source else { return nil }
    return day.updatedAt.map { String(localized: "\(source) · updated \(EnergyWords.clock($0))") } ?? source
  }

  /// VoiceOver: "Verbruik per uur vandaag, tot 11:00. Het hoogst om 07:00,
  /// 0,7 kWh. Zon het hoogst om 10:00, 0,3 kWh."
  static func chart(_ day: EnergyUsageDay) -> String {
    guard let until = day.until else { return String(localized: "No usage yet today.") }
    var parts = [String(localized: "Usage per hour today, until \(EnergyWords.clock(until)).")]
    if day.sourceBehind {
      parts.append(String(localized: "No new hours since \(EnergyWords.clock(until))."))
    } else {
      if let bar = day.chart.highest {
        parts.append(String(localized: "Highest at \(EnergyWords.clock(bar.start)), \(kwh(bar.usage ?? 0)) kWh."))
      }
      if let bar = day.chart.sunniest {
        parts.append(String(localized: "Solar highest at \(EnergyWords.clock(bar.start)), \(kwh(bar.solar ?? 0)) kWh."))
      }
    }
    return parts.joined(separator: " ")
  }
}
