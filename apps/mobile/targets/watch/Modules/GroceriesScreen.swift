import SwiftUI

/// The Groceries Module's screen (APP-655, `designs/watch/Groceries.dc.html`):
/// the list by aisle, a tap checks an item into "In your basket" and back, and
/// "Add" takes dictation, Scribble or the keyboard and leaves the reading of
/// amount, unit and aisle to the server.
struct GroceriesScreen: View {
  let module: any WatchModule
  @ObservedObject var store: WatchStore
  @StateObject private var model: GroceriesModel
  @Environment(\.scenePhase) private var scenePhase
  /// The screen was active once: a later active phase is coming back to it,
  /// not opening it.
  @State private var opened = false

  /// About every 15 s while the list is on screen and the wrist is up.
  static let refreshEvery: Duration = .seconds(15)

  init(module: any WatchModule, store: WatchStore) {
    self.module = module
    self.store = store
    _model = StateObject(wrappedValue: GroceriesModel(module: module, store: store))
  }

  var body: some View {
    content
      .overlay {
        if let added = model.added { AddedCard(added: added, words: model.words) }
      }
      // Restarts on every phase change, and a lowered wrist stops the loop.
      // Opening the screen fetches at once. Coming back to it does not: the
      // store's own foreground refresh fetches groceries only when the copy
      // is stale or `modules` changed (APP-1193), and `onChange` below draws
      // that answer; the loop resumes one interval later.
      .task(id: scenePhase) {
        guard scenePhase == .active else { return }
        if opened { try? await Task.sleep(for: Self.refreshEvery) }
        opened = true
        while !Task.isCancelled {
          await model.load()
          try? await Task.sleep(for: Self.refreshEvery)
        }
      }
      .onChange(of: store.fetched[module.id]) { _, answer in
        if let answer { model.show(answer) }
      }
  }

  @ViewBuilder private var content: some View {
    if let board = model.board(pending: store.pending) {
      if model.answer?.list == nil {
        GroceriesMessage(
          title: String(localized: "No grocery list yet"),
          detail: String(localized: "Make one in Gather on your iPhone."))
      } else {
        list(board)
      }
    } else if model.failed {
      GroceriesMessage(
        title: String(localized: "Not updated"),
        detail: String(localized: "Gather could not reach your group."),
        action: (String(localized: "Try again"), { Task { await model.load() } }))
    } else {
      ProgressView().tint(Theme.accent)
    }
  }

  private func list(_ board: GroceryBoard) -> some View {
    List {
      // The design has this count in the title bar; at 41 mm it squeezes the
      // back title to a fragment, so it heads the list instead.
      if board.openCount > 0 {
        Text("\(board.openCount) open")
          .font(.system(size: 12, weight: .semibold, design: .rounded).monospacedDigit())
          .foregroundStyle(Theme.muted)
          .listRowBackground(Color.clear)
      }
      if board.openCount == 0 {
        VStack(spacing: 4) {
          Text("Everything is in your basket").font(.system(size: 14)).multilineTextAlignment(.center)
          Text("Nothing left on the \(model.answer?.list?.name ?? "") list.")
            .font(.system(size: 12)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
        }
        .foregroundStyle(Theme.ink)
        .frame(maxWidth: .infinity)
        .listRowBackground(Color.clear)
      }
      if !board.waiting.isEmpty {
        Section {
          ForEach(Array(board.waiting.enumerated()), id: \.offset) { _, text in
            WaitingRow(text: text)
          }
        }
      }
      ForEach(board.sections, id: \.aisle) { section in
        Section {
          ForEach(section.items) { item in
            GroceryRow(item: item, checked: false, words: model.words) { model.check(item) }
          }
        } header: {
          AisleHeader(text: model.words.aisle(section.aisle))
        }
      }
      if !board.basket.isEmpty {
        Section {
          ForEach(board.basket) { item in
            GroceryRow(item: item, checked: true, words: model.words) { model.uncheck(item) }
          }
        } header: {
          AisleHeader(text: String(localized: "In your basket · \(board.basket.count)"))
        }
      }
      AddButton { text in model.add(text) }
        .listRowBackground(Color.clear)
      OfflineFooter().listRowBackground(Color.clear)
    }
  }
}

/// The screen's state: the last answer, and the changes taken since it was
/// asked for, so nothing jumps back while the next answer is on its way.
@MainActor
final class GroceriesModel: ObservableObject {
  let module: any WatchModule
  private let store: WatchStore
  let words = GroceryWords.forLanguage(Bundle.main.preferredLocalizations.first)

  @Published private(set) var answer: GroceryAnswer?
  /// The last load failed and there is no copy to show.
  @Published private(set) var failed = false
  /// The item just added online, shown for two seconds.
  @Published private(set) var added: AddedItem?

  /// When the shown answer was asked for.
  private var asOf = Date.distantPast
  /// Changes the server took, with when; dropped once an answer asked for
  /// after them is in.
  @Published private var taken: [(change: Change, at: Date)] = []
  private var loading = false
  /// The add whose item to show once the next answer has it.
  private var awaitingAdd: String?
  /// Adds the server took, by change key, until their `submit` returns: only
  /// an add taken right away gets the "Added" card, not one made offline.
  private var appliedAdds: [String: String] = [:]

  init(module: any WatchModule, store: WatchStore) {
    self.module = module
    self.store = store
  }

  func board(pending: [Change]) -> GroceryBoard? {
    guard let answer else { return nil }
    let recent = taken.filter { $0.at > asOf }.map(\.change)
    let keys = Set(recent.map(\.key))
    return GroceryBoard(answer, changes: recent + pending.filter { !keys.contains($0.key) })
  }

  func load() async {
    if answer == nil, let copy = await store.cached(module), let read = Self.read(copy.data) {
      show(read, asOf: copy.fetchedAt)
    }
    guard !loading else { return }
    loading = true
    defer { loading = false }
    await store.sendPending()
    let asked = Date()
    do {
      let snapshot = try await store.fetch(module)
      guard let read = Self.read(snapshot.data) else { throw WatchAPIError.failed(status: 200) }
      show(read, asOf: asked)
      failed = false
    } catch is CancellationError {
      // Left the screen or lowered the wrist mid-fetch: not a failure.
    } catch {
      if answer == nil { failed = true }
    }
  }

  /// An answer the store fetched meanwhile, such as its foreground refresh
  /// after the wrist came back up. A load of this screen's own shows its
  /// answer itself, and an older answer never replaces a newer one.
  func show(_ fetched: WatchStore.FetchedAnswer) {
    guard !loading, fetched.askedAt > asOf, let read = Self.read(fetched.snapshot.data) else { return }
    show(read, asOf: fetched.askedAt)
    failed = false
  }

  func check(_ item: GroceryItem) { send("grocery.check", ["taskId": .string(item.id)]) }
  func uncheck(_ item: GroceryItem) { send("grocery.uncheck", ["taskId": .string(item.id)]) }

  func add(_ text: String) {
    let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !text.isEmpty else { return }
    send("grocery.add", ["text": .string(text)])
  }

  private func send(_ kind: String, _ fields: [String: JSONValue]) {
    Task {
      let change = await store.submit(
        kind, fields, from: module,
        // Held by the store only until this change is answered or wiped.
        onApplied: { result in
          guard let key = result.key else { return }
          self.taken.append((Change(key: key, kind: kind, fields: fields), Date()))
          if kind == "grocery.add" { self.appliedAdds[key] = result.taskId }
        })
      if let change, let id = appliedAdds.removeValue(forKey: change.key) { awaitingAdd = id }
      // A refused change has left the outbox, so the board is the answer again.
      await load()
    }
  }

  private func show(_ next: GroceryAnswer, asOf date: Date) {
    answer = next
    asOf = date
    taken.removeAll { $0.at <= date }
    guard let id = awaitingAdd else { return }
    for section in next.sections {
      if let item = section.items.first(where: { $0.id == id }) {
        awaitingAdd = nil
        let shown = AddedItem(item: item, aisle: section.aisle)
        added = shown
        Task {
          try? await Task.sleep(for: .seconds(2))
          if self.added == shown { self.added = nil }
        }
        return
      }
    }
  }

  private static func read(_ data: Data) -> GroceryAnswer? {
    try? JSONDecoder().decode(GroceryAnswer.self, from: data)
  }
}

struct AddedItem: Equatable {
  let item: GroceryItem
  let aisle: String
}

private struct GroceryRow: View {
  let item: GroceryItem
  let checked: Bool
  let words: GroceryWords
  let toggle: () -> Void

  var body: some View {
    let amount = words.amount(item.quantity, unit: item.unit)
    Button(action: toggle) {
      HStack(spacing: 8) {
        CheckRing(on: checked)
        Text(item.title)
          .strikethrough(checked)
          .foregroundStyle(checked ? Theme.muted : Theme.ink)
          .lineLimit(1)
          .frame(maxWidth: .infinity, alignment: .leading)
        if let amount, !checked {
          Text(amount)
            .font(.system(size: 13, weight: .bold, design: .rounded).monospacedDigit())
            .foregroundStyle(Theme.muted)
            .lineLimit(1)
            .fixedSize()
        }
      }
      .font(.system(size: 15))
      .frame(minHeight: Theme.minTarget)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(label(amount))
    .accessibilityAddTraits(.isButton)
  }

  private func label(_ amount: String?) -> String {
    let name = [item.title, amount].compactMap { $0 }.joined(separator: ", ")
    return checked ? String(localized: "\(name), put back") : String(localized: "\(name), check off")
  }
}

private struct CheckRing: View {
  let on: Bool

  var body: some View {
    ZStack {
      Circle().strokeBorder(Theme.accent, lineWidth: 2)
      if on {
        Circle().fill(Theme.accent)
        Image(systemName: "checkmark").font(.system(size: 10, weight: .heavy)).foregroundStyle(.black)
      }
    }
    .frame(width: 20, height: 20)
    .accessibilityHidden(true)
  }
}

/// An add the server has not answered: as said, until it is read.
private struct WaitingRow: View {
  let text: String

  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: "clock").font(.system(size: 14)).foregroundStyle(Theme.muted)
        .frame(width: 20, height: 20)
        .accessibilityHidden(true)
      Text(text).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
    }
    .font(.system(size: 15))
    .foregroundStyle(Theme.ink)
    .frame(minHeight: Theme.minTarget)
    .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(String(localized: "\(text), waiting to be added"))
  }
}

private struct AisleHeader: View {
  let text: String

  var body: some View {
    Text(text)
      .font(.system(size: 11, weight: .semibold))
      .tracking(0.4)
      .foregroundStyle(Theme.muted)
      .textCase(nil)
      .lineLimit(1)
  }
}

/// System input: dictation, Scribble or the keyboard. No confirm step; the
/// server reads amount, unit and aisle as the phone does.
private struct AddButton: View {
  let add: (String) -> Void

  var body: some View {
    TextFieldLink(prompt: Text("What do you need?")) {
      Label("Add", systemImage: "plus")
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(.white)
        .frame(maxWidth: .infinity, minHeight: Theme.minTarget)
        .background(Capsule().fill(Theme.teal))
    } onSubmit: { text in
      add(text)
    }
    .buttonStyle(.plain)
  }
}

/// "Added": the item as the server read it, for two seconds.
private struct AddedCard: View {
  let added: AddedItem
  let words: GroceryWords

  var body: some View {
    VStack(alignment: .leading, spacing: 6) {
      Text("Added").font(.system(size: 14, weight: .semibold))
      AisleHeader(text: words.aisle(added.aisle))
      HStack {
        Text(added.item.title).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
        if let amount = words.amount(added.item.quantity, unit: added.item.unit) {
          Text(amount).font(.system(size: 13, weight: .bold, design: .rounded)).foregroundStyle(Theme.muted)
        }
      }
      .font(.system(size: 15))
      .padding(.horizontal, 10)
      .frame(minHeight: Theme.minTarget)
      .background(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
    }
    .foregroundStyle(Theme.ink)
    .padding(10)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(Color.black.opacity(0.92))
    .accessibilityElement(children: .combine)
    .transition(.opacity)
  }
}

private struct GroceriesMessage: View {
  let title: String
  let detail: String
  var action: (String, () -> Void)?

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        Text(title).font(.system(size: 15)).multilineTextAlignment(.center)
        Text(detail).font(.system(size: 12)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
        if let action {
          Button(action: action.1) {
            Text(action.0).frame(maxWidth: .infinity, minHeight: Theme.minTarget)
          }
          .buttonStyle(.borderedProminent)
          .tint(Theme.button)
        }
        OfflineFooter()
      }
      .foregroundStyle(Theme.ink)
      .padding(.horizontal, 8)
    }
  }
}
