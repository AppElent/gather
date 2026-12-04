import Foundation

/// Who asked for a refresh (APP-1193).
public enum RefreshRun: Equatable, Sendable {
  /// The app came to the front, launched, got its network back, or a pairing
  /// arrived: flush the outbox, read `modules`, then what is stale or changed.
  case foreground
  /// A background app refresh, with the app closed: read `modules` (which
  /// also checks the key), then only the widgets' stale answers.
  case background
}

/// What a refresh fetches, and what a refused call does. Pure, so the watch
/// app's `WatchStore` and the tests share one decision (APP-1193).
public enum RefreshPlan {
  /// How often the watch asks for a background app refresh while paired.
  /// watchOS may run it less often.
  public static let backgroundEvery: TimeInterval = 30 * 60
  /// A background run fetches a widget's answer only when its copy is older.
  public static let backgroundStale: TimeInterval = 15 * 60
  /// Coming to the front fetches an answer only when its copy is older, or
  /// `modules` shows that Module changed.
  public static let foregroundStale: TimeInterval = 5 * 60

  /// The answers the widgets draw, in the order they are fetched.
  public static let widgetAnswers = ["groceries", "today", "cards", SharedSnapshot.energy]

  /// The answers to fetch after `modules` answered `list`.
  /// - `previous`: the `modules` copy from before this answer, nil when none.
  /// - `copies`: when each answer's copy was fetched; a missing one has none.
  /// - `force`: "Try again" and a new pairing fetch every listed answer.
  public static func fetches(
    _ run: RefreshRun, list: ModuleList, previous: ModuleList?, copies: [String: Date], now: Date,
    force: Bool = false
  ) -> [String] {
    let listed = Dictionary(list.modules.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    let before = Dictionary(
      (previous?.modules ?? []).map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    let stale = run == .background ? backgroundStale : foregroundStale
    return widgetAnswers.filter { id in
      guard let entry = listed[id] else { return false }
      if force { return true }
      guard let fetchedAt = copies[id] else { return true }
      let age = now.timeIntervalSince(fetchedAt)
      // A copy from the future: the clock moved back, so its age says nothing.
      if age < 0 || age > stale { return true }
      // A background run is for the key and the widgets' freshness only.
      return run == .foreground && before[id] != entry
    }
  }

  /// What a refused or failed call does to the watch's copies and key.
  public enum Action: Equatable, Sendable {
    /// 401 or 403: delete the key, every copy and the outbox, and reload the
    /// widgets into "not paired".
    case wipe
    /// 429: keep everything and make no call until then.
    case pause(TimeInterval)
    /// No network, a timeout, another status: keep everything as it is.
    case keep
  }

  public static func action(for error: WatchAPIError) -> Action {
    switch error {
    case .keyRevoked: .wipe
    case .rateLimited(let seconds): .pause(seconds)
    case .offline, .failed: .keep
    }
  }

  /// When to ask for the next background run: only while the watch holds a
  /// key, or might (a locked Keychain cannot say). Unpaired or revoked, none.
  public static func nextBackgroundRun(holdsKey: Bool, now: Date) -> Date? {
    holdsKey ? now.addingTimeInterval(backgroundEvery) : nil
  }
}
