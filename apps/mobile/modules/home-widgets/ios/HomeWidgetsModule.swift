// The app's half of the iPhone widgets (APP-1256). The app writes one JSON
// snapshot to its App Group, `group.<bundle id>`, the one the share extension
// already uses; the widget extension reads it from the same folder
// (`targets/widgets/core/HomeSnapshot.swift`). A local module: it is a file
// write and a WidgetKit call.

import ExpoModulesCore
import WidgetKit

public class HomeWidgetsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GatherHomeWidgets")

    /// Replaces the snapshot and redraws the widgets. Resolves false when the
    /// app has no App Group (a build without the entitlement).
    AsyncFunction("write") { (json: String) -> Bool in
      guard let url = Self.snapshotURL() else { return false }
      try FileManager.default.createDirectory(
        at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
      try Data(json.utf8).write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
      WidgetCenter.shared.reloadAllTimelines()
      return true
    }

    /// Removes the snapshot, so every widget shows its neutral state.
    AsyncFunction("clear") { () -> Void in
      if let url = Self.snapshotURL() {
        try? FileManager.default.removeItem(at: url)
      }
      WidgetCenter.shared.reloadAllTimelines()
    }
  }

  /// `widgets/snapshot.json` in `group.<bundle id>`; the extension's bundle is
  /// this one plus `.widgets`.
  static func snapshotURL() -> URL? {
    guard let bundle = Bundle.main.bundleIdentifier,
      let container = FileManager.default.containerURL(
        forSecurityApplicationGroupIdentifier: "group.\(bundle)")
    else { return nil }
    return container.appendingPathComponent("widgets/snapshot.json")
  }
}
