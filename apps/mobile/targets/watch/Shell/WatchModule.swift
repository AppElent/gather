import SwiftUI

/// One Module on the watch (APP-654). The shell draws its start-list row and
/// keeps its snapshot; the Module draws its own screens and names the change
/// kinds it sends. A new Module is one type that conforms, added to
/// `WatchModules.all`; nothing else in the shell changes.
protocol WatchModule {
  /// The id `/watch/v1/modules` uses (`groceries`, `today`, `cards`).
  var id: String { get }
  var name: String { get }
  /// The tile behind the icon on the start list.
  var tint: Color { get }
  /// The icon's colour on that tile.
  var iconColor: Color { get }
  /// An SF Symbol.
  var icon: String { get }
  /// The answer versions this build reads; another version skips the Module.
  var versions: ClosedRange<Int> { get }
  /// `GET /watch/v1/<snapshotPath>`: the answer the shell caches for it.
  var snapshotPath: String { get }
  /// The `POST /watch/v1/changes` kinds it sends.
  var changes: Set<String> { get }

  /// The start list's one-line summary, from the Module's row or, for a
  /// Module whose row holds no counts (Energy), the store's copy at `now`.
  @MainActor func summary(_ entry: ModuleEntry, store: WatchStore, now: Date) -> String

  @MainActor func root(_ store: WatchStore) -> AnyView
}

enum WatchModules {
  /// Every Module this build has. The start list shows those the server
  /// lists, in the phone's order.
  static let all: [any WatchModule] = [GroceriesModule(), TodayModule(), CardsModule(), EnergyModule()]

  static func module(_ id: String) -> (any WatchModule)? {
    all.first { $0.id == id }
  }

  static var supported: [String: ClosedRange<Int>] {
    Dictionary(all.map { ($0.id, $0.versions) }, uniquingKeysWith: { first, _ in first })
  }
}
