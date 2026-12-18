import SwiftUI
import WidgetKit

/// What the three Home Screen and Lock Screen widgets share (APP-1256): one
/// timeline over the App Group snapshot, the colours, the header and the
/// "Updated" footer. The rules live in `core/` and are tested on the Mac.

struct HomeEntry: TimelineEntry {
  let date: Date
  /// Nil: the neutral state, "Open Gather".
  let moment: HomeMoment?
}

struct HomeProvider: TimelineProvider {
  func placeholder(in context: Context) -> HomeEntry {
    HomeEntry(date: Date(), moment: HomeSample.moment)
  }

  func getSnapshot(in context: Context, completion: @escaping (HomeEntry) -> Void) {
    // The gallery shows the sample until the app has written a snapshot.
    let now = Date()
    let moment = HomeMoment.at(now, snapshot: HomeSnapshotFile.read())
    completion(HomeEntry(date: now, moment: moment ?? (context.isPreview ? HomeSample.moment : nil)))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<HomeEntry>) -> Void) {
    let snapshot = HomeSnapshotFile.read()
    let entries = HomeMoment.timeline(snapshot, from: Date()).map { date in
      HomeEntry(date: date, moment: HomeMoment.at(date, snapshot: snapshot))
    }
    // The app reloads the widgets with every snapshot it writes; past the last
    // entry nothing changes until then.
    completion(Timeline(entries: entries, policy: .never))
  }
}

/// Gather's colours (`src/theme/palette.ts`, `packages/core/src/moduleTints.ts`),
/// light and dark.
enum HomeTheme {
  static let surface = dynamic(0xFFFFFF, 0x1B1E1D)
  static let ink = dynamic(0x1A1F1D, 0xF1F3F1)
  static let muted = dynamic(0x5E6764, 0xA0A8A4)
  static let hair = dynamic(0xDFE2DE, 0x2E3331)
  static let strong = dynamic(0x9AA19D, 0x5A615E)
  static let danger = dynamic(0xA4372C, 0xF0917F)
  /// Kitchen: Tonight and Groceries.
  static let kitchenFill = dynamic(0x0B7C75, 0x0B7C75)
  static let kitchenOn = dynamic(0xFFFFFF, 0xFFFFFF)
  /// Home: Today.
  static let homeFill = dynamic(0xF2B233, 0xD99B2B)
  static let homeOn = dynamic(0x2B1F06, 0x2B1F06)

  private static func dynamic(_ light: UInt32, _ dark: UInt32) -> Color {
    Color(
      uiColor: UIColor { traits in
        let hex = traits.userInterfaceStyle == .dark ? dark : light
        return UIColor(
          red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255,
          blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
      })
  }
}

enum HomeModule {
  case kitchen, home

  var fill: Color { self == .kitchen ? HomeTheme.kitchenFill : HomeTheme.homeFill }
  var on: Color { self == .kitchen ? HomeTheme.kitchenOn : HomeTheme.homeOn }
}

/// The tile and title every Home Screen widget starts with.
struct HomeHeader: View {
  let title: String
  let icon: String
  let module: HomeModule
  var trailing: String? = nil

  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: icon)
        .font(.system(size: 11, weight: .semibold))
        .foregroundStyle(mode == .fullColor ? module.on : HomeTheme.ink)
        .frame(width: 20, height: 20)
        .background(
          mode == .fullColor ? module.fill : HomeTheme.ink.opacity(0.2), in: RoundedRectangle(cornerRadius: 6)
        )
        .widgetAccentable()
      Text(title).font(.subheadline.weight(.semibold)).foregroundStyle(HomeTheme.ink).lineLimit(1)
        .minimumScaleFactor(0.8)  // "Boodschappen" in a small widget
        .widgetAccentable()
      if let trailing {
        Spacer(minLength: 4)
        Text(trailing).font(.subheadline).foregroundStyle(HomeTheme.muted).lineLimit(1)
      }
    }
  }
}

/// "Updated 17:42", and the Group's name when the Member has more than one.
/// Stale after six hours: bold ink with a clock, never red.
struct HomeFooter: View {
  let moment: HomeMoment
  let now: Date
  var showGroup = false

  var body: some View {
    let words = HomeWords(locale: moment.snapshot.locale)
    let calendar = HomeMoment.calendar(moment.snapshot.timeZone)
    HStack(spacing: 4) {
      if moment.stale { Image(systemName: "clock").font(.caption2.weight(.semibold)) }
      Text(words.updated(moment.snapshot.updatedAt, now: now, calendar: calendar))
        .font(moment.stale ? .caption.weight(.semibold) : .caption)
      if showGroup && moment.snapshot.group.showName {
        Spacer(minLength: 4)
        Text(moment.snapshot.group.name).font(.caption).foregroundStyle(HomeTheme.muted)
      }
    }
    .foregroundStyle(moment.stale ? HomeTheme.ink : HomeTheme.muted)
    .lineLimit(1)
  }
}

/// No snapshot, no Group, signed out, just switched Group, or past tomorrow.
struct HomeNeutral: View {
  let title: String
  let icon: String
  let module: HomeModule

  @Environment(\.widgetFamily) private var family

  var body: some View {
    let words = HomeWords(locale: Locale.current.language.languageCode?.identifier)
    if family.isAccessory {
      VStack(alignment: .leading, spacing: 0) {
        Label(title, systemImage: icon).font(.headline).widgetAccentable()
        Text(words.openGather).font(.headline)
        Text(words.openGatherBody).font(.caption).lineLimit(2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    } else {
      VStack(alignment: .leading, spacing: 4) {
        HomeHeader(title: title, icon: icon, module: module)
        Spacer(minLength: 0)
        Text(words.openGather).font(.title3.weight(.bold)).foregroundStyle(HomeTheme.ink)
        Text(words.openGatherBody).font(.footnote).foregroundStyle(HomeTheme.muted).lineLimit(2)
        Spacer(minLength: 0)
      }
      .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
    }
  }
}

extension WidgetFamily {
  var isAccessory: Bool {
    self == .accessoryRectangular || self == .accessoryCircular || self == .accessoryInline
  }
}

extension View {
  /// The surface on the Home Screen; the Lock Screen draws its own.
  func homeBackground() -> some View {
    containerBackground(for: .widget) { HomeTheme.surface }
  }

  /// Opens a widget link; a malformed one opens the app.
  func homeLink(_ link: String?) -> some View {
    widgetURL(link.flatMap(URL.init(string:)))
  }
}

/// A row that opens its own record, on a medium widget.
struct HomeRowLink<Content: View>: View {
  let link: String
  @ViewBuilder let content: Content

  var body: some View {
    if let url = URL(string: link) { Link(destination: url) { content } } else { content }
  }
}

/// The gallery's example, in the phone's language.
enum HomeSample {
  static var moment: HomeMoment? {
    let dutch = Locale.current.language.languageCode?.identifier == "nl"
    let now = Date()
    let calendar = HomeMoment.calendar(TimeZone.current.identifier)
    let today = calendar.dateComponents([.year, .month, .day], from: now)
    let iso = { (days: Int) -> String in
      let date = calendar.date(byAdding: .day, value: days, to: calendar.date(from: today)!)!
      let parts = calendar.dateComponents([.year, .month, .day], from: date)
      return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
    }
    let json = """
      {
        "version": 1, "fetchedAt": \(now.timeIntervalSince1970 * 1000), "locale": "\(dutch ? "nl" : "en")",
        "timeZone": "\(TimeZone.current.identifier)", "group": { "name": "", "showName": false },
        "days": [
          { "date": "\(iso(0))", "events": [
              { "title": "\(dutch ? "Ouderavond op school" : "Parents' evening")", "allDay": true, "startMinutes": null, "endMinutes": null, "link": "" }
            ],
            "tasks": [
              { "title": "\(dutch ? "Papier aan de straat" : "Put the paper out")", "overdue": true, "link": "" },
              { "title": "\(dutch ? "Sportkleding wassen" : "Wash the sports kit")", "overdue": false, "link": "" }
            ],
            "taskCount": 2, "overdueCount": 1, "dinner": { "title": "\(dutch ? "Linzencurry met spinazie" : "Lentil curry with spinach")" },
            "dinnerLink": "", "calendarLink": "" },
          { "date": "\(iso(1))", "events": [], "tasks": [], "taskCount": 0, "overdueCount": 0,
            "dinner": { "title": "\(dutch ? "Pasta pesto met broccoli" : "Pesto pasta with broccoli")" },
            "dinnerLink": "", "calendarLink": "" }
        ],
        "groceries": { "name": "\(dutch ? "Weekboodschappen" : "Weekly shop")", "open": 7,
          "items": \(dutch ? #"["Halfvolle melk", "Bananen", "Basmatirijst"]"# : #"["Semi-skimmed milk", "Bananas", "Basmati rice"]"#),
          "link": "" }
      }
      """
    return HomeMoment.at(now, snapshot: HomeSnapshotFile.decode(Data(json.utf8)))
  }
}
