import SwiftUI

/// What the watch shows, by the shell's phase (`designs/watch/Shell.dc.html`).
struct RootView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.scenePhase) private var scenePhase

  var body: some View {
    content
      // Launch: the next key check, also after an update (APP-1193).
      .task { BackgroundCheck.schedule(holdsKey: store.holdsKey) }
      // `initial`: a launch straight to the front refreshes too. A
      // background wake stays off screen, so only its own check runs.
      .onChange(of: scenePhase, initial: true) { _, phase in
        store.sceneChanged(to: phase)
        if phase == .active { BackgroundCheck.schedule(holdsKey: store.holdsKey) }
      }
      // A tapped widget (APP-1102): the start list opens what it names.
      // Only while paired: a link kept until a later pairing would open a
      // Module nobody asked for.
      .onOpenURL { url in store.link = store.phase == .ready ? WidgetLink(url) : nil }
  }

  @ViewBuilder private var content: some View {
    if store.phase == .ready, !store.failedWithoutCopy {
      StartList()
    } else {
      NavigationStack { screen }
    }
  }

  @ViewBuilder private var screen: some View {
      switch store.phase {
      case .notPaired:
        MessageScreen(
          icon: "iphone",
          title: String(localized: "Open Gather on your iPhone"),
          detail: String(localized: "Your watch then links to your group by itself."))
      case .pairing(let groupName):
        MessageScreen(
          icon: nil, spinning: true,
          title: groupName.map { String(localized: "Linking with \($0)") } ?? String(localized: "Linking…"),
          detail: String(localized: "One moment, your iPhone is sending the details."))
      case .revoked:
        MessageScreen(
          icon: nil,
          title: String(localized: "This watch is unlinked"),
          detail: String(localized: "Link it again in Gather on your iPhone, under Settings › Apple Watch."))
      case .ready:
        ErrorScreen()
      }
  }
}

/// A full-screen line or two, with no input: the watch has none to give.
struct MessageScreen: View {
  let icon: String?
  var spinning = false
  let title: String
  let detail: String

  var body: some View {
    VStack(spacing: 8) {
      if spinning {
        ProgressView().tint(Theme.accent)
      } else if let icon {
        Image(systemName: icon).font(.system(size: 30)).foregroundStyle(Theme.ink)
          .accessibilityHidden(true)
      }
      Text(title).font(.system(size: 15)).multilineTextAlignment(.center)
      Text(detail).font(.system(size: 12)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
    }
    .foregroundStyle(Theme.ink)
    .padding(.horizontal, 8)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .navigationTitle("Gather")
    .accessibilityElement(children: .combine)
  }
}

/// Only when there is no copy at all; with a copy the footer says offline.
struct ErrorScreen: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    ScrollView {
      VStack(spacing: 8) {
        Text("Not updated").font(.system(size: 15))
        Text("Gather could not reach your group.")
          .font(.system(size: 12)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
        Button {
          Task { await store.refresh(force: true) }
        } label: {
          Text("Try again").frame(maxWidth: .infinity, minHeight: Theme.minTarget)
        }
        .buttonStyle(.borderedProminent)
        .tint(Theme.button)
      }
      .foregroundStyle(Theme.ink)
      .padding(.horizontal, 8)
    }
    .navigationTitle("Gather")
  }
}

/// Direction A: the Group's name in the title, a row per Module. Reopens on
/// the Module used last.
struct StartList: View {
  @EnvironmentObject private var store: WatchStore
  @AppStorage("watch.lastModule") private var lastModule = ""
  /// The page Energy opens on; its widgets each name theirs (APP-1316).
  @AppStorage(EnergyPage.key) private var energyPage = EnergyPage.prices
  @State private var path: [String] = []
  @State private var restored = false

  var body: some View {
    NavigationStack(path: $path) {
      List {
        ForEach(store.modules, id: \.id) { entry in
          if let module = WatchModules.module(entry.id) {
            NavigationLink(value: entry.id) { ModuleRow(module: module, entry: entry) }
              .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
          }
        }
        OfflineFooter().listRowBackground(Color.clear)
      }
      .navigationTitle(store.groupName ?? "Gather")
      .navigationDestination(for: String.self) { id in
        if let module = WatchModules.module(id) {
          module.root(store).navigationTitle(module.name)
        } else if id.hasPrefix(Self.cardPrefix) {
          LinkedCardScreen(id: String(id.dropFirst(Self.cardPrefix.count)))
        }
      }
    }
    .onChange(of: path) { _, next in lastModule = next.first ?? "" }
    .onChange(of: store.modules.map(\.id), initial: true) { _, ids in
      // Once, as soon as the Module used last is on the list again.
      guard !ids.isEmpty else { return }
      // A widget tapped on a cold launch waited for the list.
      if let link = store.link { return follow(link) }
      guard !restored else { return }
      restored = true
      if ids.contains(lastModule) { path = [lastModule] }
    }
    .onChange(of: store.link, initial: true) { _, link in
      if let link { follow(link) }
    }
  }

  /// Opens what a tapped widget names. A Module link stays in the store until
  /// the list of Modules is known, also across an error screen.
  private func follow(_ link: WidgetLink) {
    switch link {
    case .card(let id):
      path = ["cards", Self.cardPrefix + id]
    case .module(let id):
      guard !store.modules.isEmpty else { return }
      if id == SharedSnapshot.energy { energyPage = .prices }
      open(id)
    case .energyUsage:
      guard !store.modules.isEmpty else { return }
      energyPage = .usage
      open(SharedSnapshot.energy)
    }
    store.link = nil
    restored = true
  }

  /// A Module the server no longer lists, or this build lacks, opens the list.
  private func open(_ id: String) {
    path = store.modules.contains { $0.id == id } ? [id] : []
  }

  /// A card opened from its widget: `card:<id>` on the path, after the list.
  private static let cardPrefix = "card:"
}

/// The card a widget named, from the last copy: the code shows at the till
/// without waiting for the network.
struct LinkedCardScreen: View {
  let id: String
  @EnvironmentObject private var store: WatchStore
  @State private var card: LoyaltyCard?
  @State private var looked = false

  var body: some View {
    Group {
      if let card {
        CardScreen(card: card)
      } else if looked {
        MessageScreen(
          icon: "barcode", title: String(localized: "Card not found"),
          detail: String(localized: "Pick another card for this widget."))
      } else {
        ProgressView().tint(Theme.accent)
      }
    }
    .task {
      if let module = WatchModules.module("cards"), let copy = await store.cached(module),
        let answer = try? JSONDecoder().decode(CardsAnswer.self, from: copy.data)
      {
        card = answer.cards.first { $0.id == id }
      }
      looked = true
    }
  }
}

struct ModuleRow: View {
  let module: any WatchModule
  let entry: ModuleEntry
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    HStack(spacing: 8) {
      Image(systemName: module.icon)
        .font(.system(size: 15, weight: .semibold))
        .foregroundStyle(module.iconColor)
        .frame(width: 28, height: 28)
        .background(RoundedRectangle(cornerRadius: 9).fill(module.tint))
        .accessibilityHidden(true)
      VStack(alignment: .leading, spacing: 0) {
        Text(module.name).lineLimit(1)
        // Each minute: Energy's summary is the price of the hour now.
        TimelineView(.everyMinute) { context in
          Text(module.summary(entry, store: store, now: context.date))
            .font(.system(size: 12)).foregroundStyle(Theme.muted).lineLimit(1)
        }
      }
    }
    .frame(minHeight: Theme.minTarget)
    .foregroundStyle(Theme.ink)
  }
}

/// "Offline · 3 changes waiting": under every Module that has a copy.
struct OfflineFooter: View {
  @EnvironmentObject private var store: WatchStore

  var body: some View {
    if store.isOffline || store.pendingChanges > 0 {
      HStack(spacing: 4) {
        if store.isOffline {
          Image(systemName: "wifi.slash").accessibilityHidden(true)
        }
        Text(line)
      }
      .font(.system(size: 11))
      .foregroundStyle(Theme.muted)
      .frame(maxWidth: .infinity)
    }
  }

  private var line: String {
    let waiting = store.pendingChanges
    if !store.isOffline { return String(localized: "\(waiting) changes waiting") }
    return waiting > 0 ? String(localized: "Offline · \(waiting) changes waiting") : String(localized: "Offline")
  }
}

/// Until a Module's own screens land (APP-655, APP-656, APP-657).
struct ModulePlaceholder: View {
  let module: any WatchModule

  var body: some View {
    VStack(spacing: 8) {
      Image(systemName: module.icon).font(.system(size: 26)).foregroundStyle(module.tint)
        .accessibilityHidden(true)
      Text("Not on the watch yet").font(.system(size: 14)).multilineTextAlignment(.center)
      OfflineFooter()
    }
    .foregroundStyle(Theme.ink)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
  }
}
