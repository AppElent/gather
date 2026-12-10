import Foundation

/// A card's Catalog logo, as the widget extension ships it (APP-1194).
///
/// `plugins/with-watch-logos.js` converts the 96 px files of
/// `packages/core/assets/retailer-logos/` to PNG (`<seedKey>-96.png`) in the
/// extension at prebuild, so the widget finds a logo by the card's
/// `catalogKey` with no network call. PNG, because ImageIO on watchOS does
/// not decode WebP. The watch app's card list reads the same files from the
/// extension it embeds (APP-1273), so they ship once. A custom store, a gone
/// Catalog entry and a retailer without a logo find none and keep the brand
/// colour.
public enum RetailerLogo {
  /// The size the watch ships: the smallest the Catalog prepares.
  public static let size = 96
  public static let fileExtension = "png"
  /// The folder the plugin writes in the extension's sources.
  public static let folder = "RetailerLogos"
  /// The widget extension in the watch app's `PlugIns`, by its target's name
  /// (`targets/watch-widgets/expo-target.config.js`).
  public static let widgetExtension = "watchwidgets.appex"

  /// The logo's file name without its extension, or nil for a key that
  /// cannot be a Catalog `seedKey` (lower-case letters, digits and hyphens).
  public static func resourceName(_ catalogKey: String?) -> String? {
    guard let catalogKey, !catalogKey.isEmpty,
      catalogKey.unicodeScalars.allSatisfy({ ("a"..."z").contains($0) || ("0"..."9").contains($0) || $0 == "-" })
    else { return nil }
    return "\(catalogKey)-\(size)"
  }

  /// The logo file in `bundle`, or nil when the card has none. Xcode copies
  /// a synchronized folder's files to the bundle's top level; the folder is
  /// looked in too, should a build keep it.
  public static func url(for catalogKey: String?, in bundle: Bundle) -> URL? {
    guard let name = resourceName(catalogKey) else { return nil }
    return bundle.url(forResource: name, withExtension: fileExtension)
      ?? bundle.url(forResource: name, withExtension: fileExtension, subdirectory: folder)
  }

  /// The logo file for the watch app: in the widget extension `app` embeds,
  /// or nil when the card has none or the extension is not there.
  public static func url(for catalogKey: String?, embeddedIn app: Bundle) -> URL? {
    guard let plugIns = app.builtInPlugInsURL,
      let widgets = Bundle(url: plugIns.appendingPathComponent(widgetExtension))
    else { return nil }
    return url(for: catalogKey, in: widgets)
  }
}
