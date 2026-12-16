import SwiftUI

/// The read-only detail pushed from either chart or the All hours button.
struct EnergyAllHours: View {
  let prices: EnergyPrices
  let hours: EnergyHours

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 8) {
        EnergyHourRows(hours: hours, expanded: true)
        if prices.tomorrow == nil { EnergyPendingPrices() }
        EnergyPriceFooter(prices: prices)
      }
      .foregroundStyle(Theme.ink)
      .padding(.horizontal, 4)
    }
  }
}

struct EnergyPendingPrices: View {
  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text("Tomorrow").font(.footnote.bold()).accessibilityAddTraits(.isHeader)
      Text("Tomorrow's prices arrive around 14:00.").font(.footnote)
        .fixedSize(horizontal: false, vertical: true)
    }
  }
}

struct EnergyPriceFooter: View {
  let prices: EnergyPrices

  var body: some View {
    if let footer = EnergyWords.footer(prices) {
      Text(footer).font(.system(size: 11)).foregroundStyle(Theme.muted)
        .fixedSize(horizontal: false, vertical: true)
    }
    OfflineFooter()
  }
}

struct EnergyHourRows: View {
  let hours: EnergyHours
  let expanded: Bool

  var body: some View {
    VStack(alignment: .leading, spacing: 2) {
      Text(expanded ? String(localized: "Today") : String(localized: "Coming hours"))
        .font(.footnote.bold()).accessibilityAddTraits(.isHeader)
      ForEach(expanded ? hours.all[...] : hours.coming, id: \.bar.start) { row in
        if row.startsTomorrow {
          if expanded {
            let date = row.bar.start.formatted(.dateTime.weekday(.abbreviated).day().month(.abbreviated))
            Text("Tomorrow · \(date)").font(.footnote.bold()).accessibilityAddTraits(.isHeader)
          } else {
            Text("Tomorrow").font(.footnote.bold()).accessibilityAddTraits(.isHeader)
          }
        }
        if let change = row.change {
          Text(change == .forward ? String(localized: "Clocks go forward one hour") : String(localized: "Clocks go back one hour"))
            .font(.footnote).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
        EnergyHourRow(hours: hours, row: row)
      }
    }
  }
}

private struct EnergyHourRow: View {
  let hours: EnergyHours
  let row: EnergyHours.Row
  @Environment(\.dynamicTypeSize) private var typeSize

  private var time: String {
    row.bar.current ? String(localized: "Now") : EnergyWords.clock(row.bar.start)
  }
  private var cents: Int { EnergyPrice.cents(row.bar.price) }

  var body: some View {
    Group {
      if typeSize >= .xxLarge {
        VStack(spacing: 4) {
          ViewThatFits(in: .horizontal) {
            HStack {
              Text(time)
              Spacer(minLength: 4)
              price
            }
            VStack {
              Text(time)
              price
            }
          }
          bar.frame(height: 10)
        }
        .padding(.vertical, 4)
      } else {
        HStack(spacing: 4) {
          Text(time).fixedSize().frame(minWidth: 40, alignment: .leading)
          bar.frame(height: 8)
          price.fixedSize().frame(minWidth: 46, alignment: .trailing)
        }
        .frame(minHeight: 21)
      }
    }
    .font(.body.monospacedDigit())
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(spoken))
  }

  private var price: some View {
    HStack(alignment: .firstTextBaseline, spacing: 2) {
      Text(EnergyWords.signed(cents))
        .font(.system(.body, design: .rounded, weight: row.bar.kind == .cheapest ? .bold : .medium).monospacedDigit())
      Text("ct").font(.caption2).foregroundStyle(Theme.muted)
    }
  }

  private var bar: some View {
    GeometryReader { space in
      let width = space.size.width
      let frame = hours.frame(row.bar, in: width)
      let zero = hours.zero(in: width)
      BarShape(bar: row.bar).frame(width: frame.width).offset(x: frame.left)
      if zero > 0 {
        // Keep the baseline visible beyond either end of the fill.
        Rectangle().fill(EnergyTheme.line)
          .frame(width: 1, height: space.size.height + 6)
          .offset(x: max(0, zero - 1), y: -3)
      }
    }
  }

  private var spoken: String {
    let when = row.tomorrow ? String(localized: "Tomorrow \(time)") : time
    let amount = cents < 0 ? String(localized: "minus \(String(-cents))") : String(cents)
    let value = abs(cents) == 1 ? String(localized: "\(amount) cent") : String(localized: "\(amount) cents")
    var parts = [when, value]
    if row.bar.kind == .cheapest { parts.append(String(localized: "cheapest block")) }
    return parts.joined(separator: ", ")
  }
}
