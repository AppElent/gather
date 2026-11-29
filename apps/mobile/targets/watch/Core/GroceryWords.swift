import Foundation

/// The words the grocery answer sends as ids: aisles and units. A copy of
/// `tasks.grocery.aisles` and `tasks.grocery.units` in
/// `packages/core/src/messages/{en,nl}/tasks.ts`, held to them by
/// `apps/mobile/src/features/watch/grocery-words.test.ts`.
public struct GroceryWords: Sendable {
  public let language: String
  let aisles: [String: String]
  let units: [String: (one: String, other: String)]

  /// Dutch for `nl`, else English, as the watch's catalogue does.
  public static func forLanguage(_ code: String?) -> GroceryWords {
    code?.lowercased().hasPrefix("nl") == true ? .nl : .en
  }

  public func aisle(_ id: String) -> String {
    aisles[id] ?? aisles["other"] ?? id
  }

  /// The amount as the phone's list shows it, after the name: "2 pak",
  /// "500 g", "1,5 l", "3". Nil for no amount, or one of something without a
  /// unit (`formatGroceryAmount` in `@gather/core/groceries`).
  public func amount(_ quantity: Double?, unit: String?) -> String? {
    if quantity == nil && unit == nil { return nil }
    let value = quantity ?? 1
    let known = unit.flatMap { units[$0] }
    let counted = known == nil || unit == "stuks"
    if counted && value == 1 { return nil }
    let number = Self.number(value, language: language)
    guard !counted, let known else { return number }
    return "\(number) \(value == 1 ? known.one : known.other)"
  }

  private static func number(_ value: Double, language: String) -> String {
    let formatter = NumberFormatter()
    formatter.locale = Locale(identifier: language)
    formatter.numberStyle = .decimal
    formatter.usesGroupingSeparator = false
    formatter.maximumFractionDigits = 2
    formatter.minimumFractionDigits = 0
    return formatter.string(from: NSNumber(value: value)) ?? String(value)
  }

  public static let en = GroceryWords(
    language: "en",
    aisles: [
      "produce": "Fruit and vegetables",
      "bakery": "Bread and bakery",
      "dairy": "Dairy and eggs",
      "cheese_deli": "Cheese and deli",
      "meat_fish": "Meat and fish",
      "pasta_world": "Pasta, rice and world food",
      "tins_sauces": "Tins and sauces",
      "breakfast": "Breakfast and spreads",
      "snacks": "Biscuits, sweets and crisps",
      "frozen": "Frozen",
      "drinks": "Drinks",
      "care_baby": "Toiletries and baby",
      "household": "Household",
      "other": "Other",
    ],
    units: [
      "stuks": ("piece", "pieces"),
      "pak": ("pack", "packs"),
      "fles": ("bottle", "bottles"),
      "pot": ("jar", "jars"),
      "zak": ("bag", "bags"),
      "tros": ("bunch", "bunches"),
      "bos": ("bunch", "bunches"),
      "blik": ("tin", "tins"),
      "doos": ("box", "boxes"),
      "bak": ("tub", "tubs"),
      "krat": ("crate", "crates"),
      "rol": ("roll", "rolls"),
      "net": ("net", "nets"),
      "krop": ("head", "heads"),
      "stronk": ("head", "heads"),
      "tube": ("tube", "tubes"),
      "reep": ("bar", "bars"),
      "plak": ("slice", "slices"),
      "bol": ("bulb", "bulbs"),
      "teentje": ("clove", "cloves"),
      "el": ("tbsp", "tbsp"),
      "tl": ("tsp", "tsp"),
      "snuf": ("pinch", "pinches"),
      "g": ("g", "g"),
      "kg": ("kg", "kg"),
      "ml": ("ml", "ml"),
      "cl": ("cl", "cl"),
      "dl": ("dl", "dl"),
      "l": ("l", "l"),
    ])

  public static let nl = GroceryWords(
    language: "nl",
    aisles: [
      "produce": "Groente en fruit",
      "bakery": "Brood en bakkerij",
      "dairy": "Zuivel en eieren",
      "cheese_deli": "Kaas en vleeswaren",
      "meat_fish": "Vlees en vis",
      "pasta_world": "Pasta, rijst en wereldkeuken",
      "tins_sauces": "Conserven en sauzen",
      "breakfast": "Ontbijt en beleg",
      "snacks": "Koek, snoep en chips",
      "frozen": "Diepvries",
      "drinks": "Dranken",
      "care_baby": "Drogisterij en baby",
      "household": "Huishouden",
      "other": "Overig",
    ],
    units: [
      "stuks": ("stuk", "stuks"),
      "pak": ("pak", "pak"),
      "fles": ("fles", "flessen"),
      "pot": ("pot", "potten"),
      "zak": ("zak", "zakken"),
      "tros": ("tros", "trossen"),
      "bos": ("bos", "bos"),
      "blik": ("blik", "blikken"),
      "doos": ("doos", "dozen"),
      "bak": ("bakje", "bakjes"),
      "krat": ("krat", "kratten"),
      "rol": ("rol", "rollen"),
      "net": ("net", "netten"),
      "krop": ("krop", "kroppen"),
      "stronk": ("stronk", "stronken"),
      "tube": ("tube", "tubes"),
      "reep": ("reep", "repen"),
      "plak": ("plak", "plakken"),
      "bol": ("bol", "bollen"),
      "teentje": ("teentje", "teentjes"),
      "el": ("el", "el"),
      "tl": ("tl", "tl"),
      "snuf": ("snufje", "snufjes"),
      "g": ("g", "g"),
      "kg": ("kg", "kg"),
      "ml": ("ml", "ml"),
      "cl": ("cl", "cl"),
      "dl": ("dl", "dl"),
      "l": ("l", "l"),
    ])
}
