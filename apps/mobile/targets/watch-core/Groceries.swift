import Foundation

/// `GET /watch/v1/groceries` (`docs/contracts/watch-api.md`): the watch's
/// grocery list by aisle, and what is in the basket.
public struct GroceryAnswer: Codable, Equatable, Sendable {
  public struct List: Codable, Equatable, Sendable {
    public let id: String
    public let name: String
  }

  public struct Section: Codable, Equatable, Sendable {
    public let aisle: String
    public let items: [GroceryItem]
  }

  public let version: Int
  /// Nil when Gather keeps no grocery list itself.
  public let list: List?
  /// Every aisle in the list's order. Older answers lack it; then the
  /// sections' own order is all the watch knows.
  public let aisleOrder: [String]?
  public let sections: [Section]
  public let checked: [GroceryItem]

  public init(version: Int, list: List?, aisleOrder: [String]? = nil, sections: [Section], checked: [GroceryItem]) {
    self.version = version
    self.list = list
    self.aisleOrder = aisleOrder
    self.sections = sections
    self.checked = checked
  }
}

public struct GroceryItem: Codable, Equatable, Sendable, Identifiable {
  public let id: String
  public let title: String
  public let quantity: Double?
  /// A `GROCERY_UNITS` id (`pak`, `g`, …); the watch says it in its own words.
  public let unit: String?
  public let note: String?
  /// A `GROCERY_AISLES` id. Older answers send it on open items only.
  public let aisle: String?

  public init(
    id: String, title: String, quantity: Double? = nil, unit: String? = nil, note: String? = nil, aisle: String? = nil
  ) {
    self.id = id
    self.title = title
    self.quantity = quantity
    self.unit = unit
    self.note = note
    self.aisle = aisle
  }
}

/// What the Groceries screen draws: the last answer with the changes the
/// server has not reflected yet laid over it, so a check made offline, or one
/// on its way, shows at once and survives the app being closed.
public struct GroceryBoard: Equatable, Sendable {
  public struct Section: Equatable, Sendable {
    public let aisle: String
    public var items: [GroceryItem]
  }

  /// Open items by aisle, in the list's aisle order.
  public private(set) var sections: [Section]
  /// Checked items, the latest first.
  public private(set) var basket: [GroceryItem]
  /// Items added on the watch the server has not answered yet, as said.
  public private(set) var waiting: [String]

  public var openCount: Int { sections.reduce(0) { $0 + $1.items.count } + waiting.count }
  public var isEmpty: Bool { openCount == 0 && basket.isEmpty }

  /// `changes`: oldest first. Kinds other than the grocery ones, and checks of
  /// an item the answer does not have, change nothing.
  public init(_ answer: GroceryAnswer, changes: [Change]) {
    var sections = answer.sections.map { section in
      Section(aisle: section.aisle, items: section.items)
    }
    var basket = answer.checked
    var waiting: [String] = []
    let order = Self.order(answer)

    for change in changes {
      switch change.kind {
      case "grocery.add":
        if let text = change.fields["text"]?.string?.trimmingCharacters(in: .whitespacesAndNewlines), !text.isEmpty {
          waiting.append(text)
        }
      case "grocery.check":
        guard let id = change.fields["taskId"]?.string else { continue }
        for index in sections.indices {
          if let at = sections[index].items.firstIndex(where: { $0.id == id }) {
            basket.insert(sections[index].items.remove(at: at), at: 0)
            break
          }
        }
        sections.removeAll { $0.items.isEmpty }
      case "grocery.uncheck":
        guard let id = change.fields["taskId"]?.string,
          let at = basket.firstIndex(where: { $0.id == id })
        else { continue }
        let item = basket.remove(at: at)
        let aisle = item.aisle ?? "other"
        if let index = sections.firstIndex(where: { $0.aisle == aisle }) {
          sections[index].items.append(item)
        } else {
          let rank = order.firstIndex(of: aisle) ?? order.count
          let before = sections.firstIndex { (order.firstIndex(of: $0.aisle) ?? order.count) > rank }
          sections.insert(Section(aisle: aisle, items: [item]), at: before ?? sections.endIndex)
        }
      default:
        continue
      }
    }
    self.sections = sections
    self.basket = basket
    self.waiting = waiting
  }

  private static func order(_ answer: GroceryAnswer) -> [String] {
    if let order = answer.aisleOrder, !order.isEmpty { return order }
    return answer.sections.map(\.aisle)
  }
}
