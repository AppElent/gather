import SwiftUI

/// Gather on the Apple Watch (APP-646, APP-654): a companion of the iPhone
/// app that calls `/watch/v1/*` by itself with the key the phone gave it.
@main
struct GatherWatchApp: App {
  @StateObject private var store: WatchStore
  private let link: PhoneLink

  init() {
    let store = WatchStore()
    _store = StateObject(wrappedValue: store)
    link = PhoneLink { [weak store] message in store?.receive(message) }
    link.activate()
    #if DEBUG
      // Simulator only: `simctl launch … -GatherWatchContext '<json>'` hands the
      // watch a context as the phone would (docs/runbooks/mobile-verification.md).
      // Compiled out of Release, so no store build takes a key this way.
      // Base64 of the JSON: the argument domain would read raw JSON as a plist.
      if let encoded = UserDefaults.standard.string(forKey: "GatherWatchContext"),
        let json = Data(base64Encoded: encoded),
        let context = try? JSONSerialization.jsonObject(with: json) as? [String: Any]
      {
        store.receive(PhoneContext.read(context))
      }
    #endif
  }

  var body: some Scene {
    WindowGroup {
      RootView()
        .environmentObject(store)
        .preferredColorScheme(.dark)
    }
    // The phone's unpair arrives while the app is closed: take it in the
    // background, so the widgets drop the Group's data without a launch.
    .backgroundTask(.watchConnectivity) {
      await link.drain()
      await store.settle()
    }
    // A revoke on the server reaches no one in the background: the watch
    // checks its key itself every half hour or so (APP-1193).
    .backgroundTask(.appRefresh(BackgroundCheck.identifier)) {
      await store.checkInBackground()
    }
  }
}
