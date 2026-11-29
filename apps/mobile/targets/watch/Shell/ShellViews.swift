import SwiftUI

/// What the watch shows, by the shell's phase (`designs/watch/Shell.dc.html`).
struct RootView: View {
  @EnvironmentObject private var store: WatchStore
  @Environment(\.scenePhase) private var scenePhase

  var body: some View {
    content.onChange(of: scenePhase) { _, phase in
      if phase == .active { Task { await store.refresh() } }
    }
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
          Task { await store.refresh() }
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
        }
      }
    }
    .onChange(of: path) { _, next in lastModule = next.last ?? "" }
    .onChange(of: store.modules.map(\.id), initial: true) { _, ids in
      // Once, as soon as the Module used last is on the list again.
      guard !restored, !ids.isEmpty else { return }
      restored = true
      if ids.contains(lastModule) { path = [lastModule] }
    }
  }
}

struct ModuleRow: View {
  let module: any WatchModule
  let entry: ModuleEntry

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
        Text(module.summary(entry)).font(.system(size: 12)).foregroundStyle(Theme.muted).lineLimit(1)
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
