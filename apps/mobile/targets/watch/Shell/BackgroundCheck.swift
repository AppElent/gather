import Foundation
import WatchKit

/// The background app refresh that checks the key with the app closed
/// (APP-1193): a revoke that happens only on the server (a Member removed,
/// a key ended on the web) then wipes the widgets' copies without a launch.
enum BackgroundCheck {
  /// `.backgroundTask(.appRefresh(identifier))` in `GatherWatchApp` runs the
  /// refresh scheduled with this `userInfo`.
  static let identifier = "watch.keyCheck"
  @MainActor private static var lastAsked: Date?

  /// Asks for the next run about `RefreshPlan.backgroundEvery` from now;
  /// watchOS may run it later. Asks for none without a key: a run already
  /// asked for then finds no key and asks for no next one.
  @MainActor
  static func schedule(holdsKey: Bool, replacing: Bool = false) {
    let now = Date()
    guard let planned = RefreshPlan.nextBackgroundRun(holdsKey: holdsKey, now: now) else { return }
    // Launch asks twice (appearing, then becoming active): once is enough.
    if !replacing, let lastAsked, now.timeIntervalSince(lastAsked) < 60 { return }
    lastAsked = now
    let date = sooner(now) ?? planned
    WKApplication.shared().scheduleBackgroundRefresh(
      withPreferredDate: date, userInfo: identifier as NSString
    ) { error in
      if let error {
        NSLog("[watch] could not schedule the key check: \(error)")
        Task { @MainActor in
          if lastAsked == now { lastAsked = nil }
        }
      }
    }
  }

  /// Simulator only: `-GatherKeyCheckSeconds 60` asks for the run sooner
  /// (docs/runbooks/mobile-verification.md). Compiled out of Release.
  private static func sooner(_ now: Date) -> Date? {
    #if DEBUG
      let seconds = UserDefaults.standard.integer(forKey: "GatherKeyCheckSeconds")
      return seconds > 0 ? now.addingTimeInterval(TimeInterval(seconds)) : nil
    #else
      return nil
    #endif
  }
}
