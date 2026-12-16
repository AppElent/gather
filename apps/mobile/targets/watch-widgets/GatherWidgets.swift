import SwiftUI
import WidgetKit

// Gather's widgets and complications on the Apple Watch (APP-1102,
// `designs/watch/widgets_final.md`). Each draws the copy the watch app keeps
// in the App Group (`AppGroup`, `WidgetSnapshots`): no network, no key. The
// watch app reloads every timeline after a sync and after a wipe.

@main
struct GatherWidgets: WidgetBundle {
  var body: some Widget {
    EnergyWidget()
    CardWidget()
    GroceriesWidget()
    TodayWidget()
    NextEventWidget()
    DinnerWidget()
    TasksWidget()
    PinWidget()
    UsageWidget()
  }
}

/// The watch app's colours (`targets/watch/Shell/Theme.swift`) and the two
/// group title colours of the design.
enum WidgetTheme {
  static let ink = Color(red: 0xF1 / 255, green: 0xF3 / 255, blue: 0xF1 / 255)
  static let muted = Color(red: 0xA0 / 255, green: 0xA8 / 255, blue: 0xA4 / 255)
  /// Bars and the gauge's track.
  static let track = Color(red: 0x4A / 255, green: 0x51 / 255, blue: 0x4E / 255)
  /// Energy, Today, appointments and tasks.
  static let home = Color(red: 0xF2 / 255, green: 0xC0 / 255, blue: 0x60 / 255)
  /// Groceries and dinner.
  static let kitchen = Color(red: 0x6F / 255, green: 0xD6 / 255, blue: 0xCD / 255)

  static func number(_ size: CGFloat) -> Font { .system(size: size, weight: .semibold, design: .rounded) }
}

/// The shared copies, read once per timeline.
enum SharedCopies {
  static let snapshots = WidgetSnapshots(bundle: Bundle.main.bundleIdentifier)

  static func isPaired() async -> Bool {
    await snapshots?.isPaired() ?? false
  }

  static func answer<T: Decodable>(_ id: String, versions: ClosedRange<Int>, as type: T.Type) async -> (
    value: T, fetchedAt: Date
  )? {
    await snapshots?.answer(id, versions: versions, as: type)
  }

  static func today() -> TodayDay? {
    guard let snapshots, snapshots.isPairedNow() else { return nil }
    return snapshots.answerNow("today", versions: 1...1, as: TodayDay.self)?.value
  }

  /// The Group's cards, in its order; none while not paired. Synchronous for
  /// the card widget's `recommendations()`.
  static func cards() -> [LoyaltyCard] {
    guard let snapshots, snapshots.isPairedNow() else { return [] }
    return snapshots.answerNow("cards", versions: 1...1, as: CardsAnswer.self)?.value.cards ?? []
  }
}

/// `14:30` for minutes after midnight.
func clock(_ minutes: Int) -> String {
  String(format: "%02d:%02d", (minutes / 60) % 24, minutes % 60)
}

func clock(_ date: Date) -> String {
  date.formatted(.dateTime.hour(.twoDigits(amPM: .omitted)).minute(.twoDigits))
}

// MARK: - Shared states

/// Unpaired, revoked or never synced: no Group data stays visible.
struct NotPairedView: View {
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        Text("Open Gather on your iPhone")
          .font(.headline).lineLimit(1).minimumScaleFactor(0.7).widgetAccentable()
        Text("Your watch then pairs by itself.")
          .font(.caption).lineLimit(2).minimumScaleFactor(0.8).foregroundStyle(WidgetTheme.muted)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryInline:
      Text("Open Gather on your iPhone")
    case .accessoryCorner:
      Image(systemName: "link").font(.title3).widgetLabel { Text("Open Gather on your iPhone") }
    default:
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: "link").font(.title3)
      }
      .accessibilityLabel(Text("Open Gather on your iPhone"))
    }
  }
}

/// Paired, but the watch app holds no current copy: it has not been opened
/// since the copy went out of date.
struct WaitingView: View {
  let title: LocalizedStringKey
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(.headline).widgetAccentable()
        Text("Open Gather on your watch.").foregroundStyle(WidgetTheme.muted)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryInline:
      Text("Open Gather on your watch.")
    case .accessoryCorner:
      Text("–").font(WidgetTheme.number(18)).widgetLabel { Text(title) }
    default:
      ZStack {
        AccessoryWidgetBackground()
        Text("–").font(WidgetTheme.number(20))
      }
      .accessibilityLabel(Text("Open Gather on your watch."))
    }
  }
}

/// A small title in the Module's group colour; tinted faces tint it.
struct WidgetTitle: View {
  let text: Text
  let color: Color
  var icon: String?

  var body: some View {
    HStack(spacing: 3) {
      if let icon { Image(systemName: icon).accessibilityHidden(true) }
      text
    }
    .font(.system(size: 13, weight: .semibold))
    .foregroundStyle(color)
    .widgetAccentable()
    .lineLimit(1)
  }
}

/// A round number with a glyph under it, or a check when it is zero.
struct CountCircle: View {
  let count: Int
  let icon: String

  var body: some View {
    ZStack {
      AccessoryWidgetBackground()
      if count == 0 {
        Image(systemName: "checkmark").font(.title3.weight(.semibold))
      } else {
        VStack(spacing: -2) {
          Text("\(count)").font(WidgetTheme.number(20)).minimumScaleFactor(0.6)
          Image(systemName: icon).font(.system(size: 10)).widgetAccentable()
        }
      }
    }
  }
}

extension View {
  /// The watch face draws the background; a widget draws none.
  func widgetBackground() -> some View {
    containerBackground(for: .widget) { Color.clear }
  }
}
