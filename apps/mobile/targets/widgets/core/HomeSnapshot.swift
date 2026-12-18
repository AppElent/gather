import Foundation

/// What the phone's Home Screen and Lock Screen widgets draw (APP-1256): the
/// snapshot the app writes after every change and on each return to the
/// foreground (`src/features/home-widgets/widget-snapshot.ts`; the keys here
/// and there must match). The widgets make no network call: with no snapshot,
/// or none they can read, they say "Open Gather".
struct HomeSnapshot: Decodable, Equatable {
  /// The shape this build reads.
  static let version = 1

  struct Group: Decodable, Equatable {
    let name: String
    /// The Member is in more than one Group, so the name says which.
    let showName: Bool
  }

  struct Event: Decodable, Equatable {
    let title: String
    let allDay: Bool
    /// Minutes after midnight in the Group's time zone, on this day.
    let startMinutes: Int?
    let endMinutes: Int?
    let link: String
  }

  struct Task: Decodable, Equatable {
    let title: String
    let overdue: Bool
    let link: String
  }

  struct Dinner: Decodable, Equatable {
    let title: String
  }

  struct Day: Decodable, Equatable {
    /// `YYYY-MM-DD`, the Group's calendar day.
    let date: String
    let events: [Event]
    /// Open tasks due by this day, overdue first; the first few.
    let tasks: [Task]
    let taskCount: Int
    let overdueCount: Int
    let dinner: Dinner?
    /// The recipe, or the meal planner on this day.
    let dinnerLink: String
    /// Calendar's agenda on this day.
    let calendarLink: String
  }

  struct Groceries: Decodable, Equatable {
    let name: String
    let open: Int
    /// The first few open items, in the list's aisle order.
    let items: [String]
    let link: String
  }

  let version: Int
  /// When the app last had this answer from Gather, in ms.
  let fetchedAt: Double
  /// Gather's own language, `nl` or `en`, which may differ from the phone's.
  let locale: String
  let timeZone: String
  let group: Group
  /// Today and tomorrow, in that order.
  let days: [Day]
  let groceries: Groceries?

  var updatedAt: Date { Date(timeIntervalSince1970: fetchedAt / 1000) }
}

/// Where the snapshot lives: `widgets/snapshot.json` in the App Group
/// `group.<app bundle id>`, which the app, its share extension and this widget
/// extension share. The app writes it (`modules/home-widgets`).
enum HomeSnapshotFile {
  static let path = "widgets/snapshot.json"

  /// `group.<app>`, from the extension's `<app>.widgets`.
  static func groupIdentifier(bundle: String) -> String? {
    guard bundle.hasSuffix(".widgets") else { return nil }
    let app = bundle.dropLast(".widgets".count)
    return app.isEmpty ? nil : "group.\(app)"
  }

  static func url(bundle: String?) -> URL? {
    guard let bundle, let id = groupIdentifier(bundle: bundle),
      let container = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id)
    else { return nil }
    return container.appendingPathComponent(path)
  }

  /// The snapshot, or nil when there is none at a version this build reads.
  static func decode(_ data: Data) -> HomeSnapshot? {
    guard let snapshot = try? JSONDecoder().decode(HomeSnapshot.self, from: data),
      snapshot.version == HomeSnapshot.version, !snapshot.days.isEmpty
    else { return nil }
    return snapshot
  }

  static func read(bundle: String? = Bundle.main.bundleIdentifier) -> HomeSnapshot? {
    guard let url = url(bundle: bundle), let data = try? Data(contentsOf: url) else { return nil }
    return decode(data)
  }
}
