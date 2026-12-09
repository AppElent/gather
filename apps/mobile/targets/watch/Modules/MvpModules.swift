import SwiftUI

// The three MVP Modules' start-list rows (`designs/watch/Main.dc.html`,
// direction A). Each one's screens are its own issue: Groceries APP-655
// (`GroceriesScreen`), Loyalty cards APP-657 (`CardsScreen`). Today is
// `TodayModule.swift` (APP-656).

struct GroceriesModule: WatchModule {
  let id = "groceries"
  var name: String { String(localized: "Groceries") }
  let tint = Theme.teal
  let iconColor = Color.white
  let icon = "cart"
  let versions = 1...1
  let snapshotPath = "groceries"
  let changes: Set<String> = ["grocery.add", "grocery.check", "grocery.uncheck"]

  func summary(_ entry: ModuleEntry, store: WatchStore, now: Date) -> String {
    String(localized: "\(entry.count("open")) open")
  }

  func root(_ store: WatchStore) -> AnyView { AnyView(GroceriesScreen(module: self, store: store)) }
}

struct CardsModule: WatchModule {
  let id = "cards"
  var name: String { String(localized: "Cards") }
  let tint = Theme.teal
  let iconColor = Color.white
  let icon = "barcode"
  let versions = 1...1
  let snapshotPath = "cards"
  let changes: Set<String> = []

  func summary(_ entry: ModuleEntry, store: WatchStore, now: Date) -> String {
    String(localized: "\(entry.count("cards")) cards")
  }

  func root(_ store: WatchStore) -> AnyView { AnyView(CardsScreen(module: self)) }
}
