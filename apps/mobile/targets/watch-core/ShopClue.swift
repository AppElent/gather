import Foundation

/// APP-1449 paired-watch proof. Only a branch is shared, never the wearer's position.
struct ShopClue: Codable, Equatable {
  let cardID: String
  let latitude: Double
  let longitude: Double

  static func matches(_ name: String?) -> Bool {
    name?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "albert heijn"
  }

  func card(in cards: [LoyaltyCard]) -> LoyaltyCard? {
    cards.first { $0.id == cardID && $0.catalogKey == "albert-heijn" }
  }
}

/// Lives inside the pairing's snapshot directory so a wipe removes it too.
struct ShopFile {
  private let url: URL

  init(directory: URL) {
    url = directory.appendingPathComponent("shop-clue.data")
  }

  static var shared: ShopFile? {
    AppGroup.snapshotsDirectory(bundle: Bundle.main.bundleIdentifier).map(ShopFile.init)
  }

  func read() -> ShopClue? {
    guard let data = LocalFile.read(url) else { return nil }
    return try? JSONDecoder().decode(ShopClue.self, from: data)
  }

  func save(_ clue: ShopClue) throws {
    try LocalFile.write(JSONEncoder().encode(clue), to: url)
  }

  func remove() {
    LocalFile.remove(url)
  }
}
