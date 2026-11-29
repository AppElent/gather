import Foundation

/// `GET /watch/v1/modules`: the Group's name and what each Module holds.
public struct ModuleList: Codable, Equatable, Sendable {
  public struct Group: Codable, Equatable, Sendable {
    public let name: String
  }

  public let version: Int
  public let group: Group
  public let modules: [ModuleEntry]

  public init(version: Int, group: Group, modules: [ModuleEntry]) {
    self.version = version
    self.group = group
    self.modules = modules
  }
}

/// One Module's row: its id and answer version, and the counts only that
/// Module reads (`open`, `events`, `cards`, …).
public struct ModuleEntry: Codable, Equatable, Sendable {
  public let id: String
  public let version: Int
  public let fields: [String: JSONValue]

  public init(id: String, version: Int, fields: [String: JSONValue] = [:]) {
    self.id = id
    self.version = version
    self.fields = fields
  }

  private struct Key: CodingKey {
    let stringValue: String
    init(stringValue: String) { self.stringValue = stringValue }
    var intValue: Int? { nil }
    init?(intValue: Int) { nil }
  }

  public init(from decoder: Decoder) throws {
    let container = try decoder.container(keyedBy: Key.self)
    id = try container.decode(String.self, forKey: Key(stringValue: "id"))
    version = try container.decode(Int.self, forKey: Key(stringValue: "version"))
    var fields: [String: JSONValue] = [:]
    for key in container.allKeys where key.stringValue != "id" && key.stringValue != "version" {
      fields[key.stringValue] = try container.decode(JSONValue.self, forKey: key)
    }
    self.fields = fields
  }

  public func encode(to encoder: Encoder) throws {
    var container = encoder.container(keyedBy: Key.self)
    try container.encode(id, forKey: Key(stringValue: "id"))
    try container.encode(version, forKey: Key(stringValue: "version"))
    for (key, value) in fields { try container.encode(value, forKey: Key(stringValue: key)) }
  }

  /// A count the server sent, or 0.
  public func count(_ field: String) -> Int { fields[field]?.int ?? 0 }
}

public enum ModuleCatalog {
  /// The rows the start list shows: Modules this build has, at an answer
  /// version it reads, in the phone's order and then the server's. A Module
  /// the build does not know, or a version it cannot read, is skipped rather
  /// than drawn wrong; an update of the watch app brings it back.
  public static func visible(
    _ entries: [ModuleEntry], supported: [String: ClosedRange<Int>], order: [String]
  ) -> [ModuleEntry] {
    var seen = Set<String>()
    let readable = entries.filter { entry in
      guard let versions = supported[entry.id], versions.contains(entry.version) else { return false }
      return seen.insert(entry.id).inserted
    }
    let rank = Dictionary(order.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
    return readable.enumerated()
      .sorted { a, b in
        let left = rank[a.element.id] ?? order.count + a.offset
        let right = rank[b.element.id] ?? order.count + b.offset
        return left == right ? a.offset < b.offset : left < right
      }
      .map(\.element)
  }
}
