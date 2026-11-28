import SwiftUI

// The three MVP Modules' start-list rows (`designs/watch/Main.dc.html`,
// direction A). Each one's screens are its own issue and replace
// `ModulePlaceholder`: Groceries APP-655, Today APP-656, Loyalty cards APP-657.

struct GroceriesModule: WatchModule {
  let id = "groceries"
  var name: String { String(localized: "Groceries") }
  let tint = Theme.teal
  let iconColor = Color.white
  let icon = "cart"
  let versions = 1...1
  let snapshotPath = "groceries"
  let changes: Set<String> = ["grocery.add", "grocery.check", "grocery.uncheck"]

  func summary(_ entry: ModuleEntry) -> String {
    String(localized: "\(entry.count("open")) open")
  }

  func root(_ store: WatchStore) -> AnyView { AnyView(ModulePlaceholder(module: self)) }
}

struct TodayModule: WatchModule {
  let id = "today"
  var name: String { String(localized: "Today") }
  let tint = Theme.amber
  let iconColor = Theme.onAmber
  let icon = "calendar"
  let versions = 1...1
  let snapshotPath = "today"
  let changes: Set<String> = ["task.done"]

  func summary(_ entry: ModuleEntry) -> String {
    let events = String(localized: "\(entry.count("events")) appointments")
    let tasks = String(localized: "\(entry.count("tasks")) tasks")
    return "\(events) · \(tasks)"
  }

  func root(_ store: WatchStore) -> AnyView { AnyView(ModulePlaceholder(module: self)) }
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

  func summary(_ entry: ModuleEntry) -> String {
    String(localized: "\(entry.count("cards")) cards")
  }

  func root(_ store: WatchStore) -> AnyView { AnyView(ModulePlaceholder(module: self)) }
}
