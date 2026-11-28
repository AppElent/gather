import Foundation
import Network
import SwiftUI

/// The shell's state: the pairing, the start list, every Module's snapshot
/// and the outbox. Modules read and write through it, so offline, revoked
/// and the outbox footer work the same in each.
@MainActor
final class WatchStore: ObservableObject {
  enum Phase: Equatable {
    /// No key: first launch, or after the phone unpaired.
    case notPaired
    /// A key arrived and the first answer has not.
    case pairing(groupName: String?)
    /// The server refused the key; everything local was wiped.
    case revoked
    case ready
  }

  @Published private(set) var phase: Phase
  @Published private(set) var groupName: String?
  /// The start list's rows, Modules this build reads only.
  @Published private(set) var modules: [ModuleEntry] = []
  /// When the start list was last answered; nil when there is no copy.
  @Published private(set) var updatedAt: Date?
  @Published private(set) var isOffline = false
  /// The last refresh failed and there is no copy to show.
  @Published private(set) var failedWithoutCopy = false
  @Published private(set) var pendingChanges = 0

  private var pairing: Pairing?
  private let cache: SnapshotCache
  private let outbox: Outbox
  private let transport: HTTPTransport
  private let monitor = NWPathMonitor()
  private var refreshing = false
  private var pausedUntil: Date?

  private static let revokedFlag = "watch.revoked"
  private static let modulesSnapshot = "_modules"
  /// The `/watch/v1/modules` answer version this build reads.
  private static let modulesVersion = 1

  init(transport: HTTPTransport = URLSession(configuration: .ephemeral)) {
    let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    cache = SnapshotCache(directory: support.appendingPathComponent("snapshots", isDirectory: true))
    outbox = Outbox(file: support.appendingPathComponent("outbox.json"))
    self.transport = transport
    pairing = KeyStore.load()
    phase =
      pairing != nil ? .ready : UserDefaults.standard.bool(forKey: Self.revokedFlag) ? .revoked : .notPaired
    groupName = pairing?.groupName
    Task { await loadCopies() }
    watchNetwork()
  }

  // MARK: - Pairing

  func receive(_ message: PhoneMessage) {
    switch message {
    case .ignored:
      return
    case .unpaired:
      Task { await wipe(phase: .notPaired) }
    case .paired(let next):
      if next == pairing { return }
      let sameKey = next.key == pairing?.key
      Task {
        // A new key may stand for another Group: nothing of the old one stays.
        if !sameKey { await wipeLocal() }
        do {
          try KeyStore.save(next)
        } catch {
          NSLog("[watch] could not keep the key: \(error)")
          return
        }
        UserDefaults.standard.removeObject(forKey: Self.revokedFlag)
        pairing = next
        groupName = next.groupName ?? groupName
        if !sameKey {
          phase = .pairing(groupName: next.groupName)
          Haptics.paired()
        }
        modules = visible(modules)
        await refresh()
      }
    }
  }

  // MARK: - Refresh

  /// Sends the outbox, then reads the start list. Called on launch, when the
  /// app comes to the front, on reconnect, and by "Try again".
  func refresh() async {
    guard let pairing, !refreshing else { return }
    if let pausedUntil, pausedUntil > Date() { return }
    refreshing = true
    defer { refreshing = false }
    let client = WatchClient(pairing: pairing, transport: transport)
    if await flush(client) == .keyRevoked { return await wipe(phase: .revoked) }
    do {
      let data = try await client.get("modules")
      let list = try JSONDecoder().decode(ModuleList.self, from: data)
      guard list.version == Self.modulesVersion else { throw WatchAPIError.failed(status: 200) }
      try? await cache.save(Self.modulesSnapshot, version: list.version, data: data)
      show(list, at: Date())
      isOffline = false
      failedWithoutCopy = false
      phase = .ready
    } catch let error as WatchAPIError {
      handle(error)
    } catch {
      handle(.failed(status: 0))
    }
  }

  /// A Module's answer: from the server, cached for next time.
  func fetch(_ module: any WatchModule) async throws -> Snapshot {
    guard let pairing else { throw WatchAPIError.keyRevoked }
    do {
      let data = try await WatchClient(pairing: pairing, transport: transport).get(module.snapshotPath)
      let version = Self.answerVersion(data) ?? module.versions.lowerBound
      guard module.versions.contains(version) else { throw WatchAPIError.failed(status: 200) }
      try? await cache.save(module.id, version: version, data: data)
      isOffline = false
      return Snapshot(data: data, version: version, fetchedAt: Date())
    } catch let error as WatchAPIError {
      handle(error)
      throw error
    }
  }

  /// A Module's last copy, for offline.
  func cached(_ module: any WatchModule) async -> Snapshot? {
    for version in module.versions.reversed() {
      if let snapshot = await cache.load(module.id, version: version) { return snapshot }
    }
    return nil
  }

  // MARK: - Changes

  /// Queues a change and sends it when it can. The Module shows it at once;
  /// `onRefused` runs if the server refuses it for good, to undo it.
  func submit(
    _ kind: String, _ fields: [String: JSONValue], from module: any WatchModule,
    onRefused: @escaping @MainActor (ChangeResult) -> Void = { _ in }
  ) async {
    precondition(module.changes.contains(kind), "\(module.id) does not send \(kind)")
    do {
      let change = try await outbox.enqueue(kind: kind, fields: fields)
      refusals[change.key] = onRefused
    } catch {
      NSLog("[watch] could not queue \(kind): \(error)")
      Haptics.refused()
      return
    }
    Haptics.changed()
    pendingChanges = await outbox.count
    guard let pairing else { return }
    if await flush(WatchClient(pairing: pairing, transport: transport)) == .keyRevoked {
      await wipe(phase: .revoked)
    }
  }

  private var refusals: [String: @MainActor (ChangeResult) -> Void] = [:]

  /// Sends the outbox; returns why it stopped, if it did.
  private func flush(_ client: WatchClient) async -> WatchAPIError? {
    let outcome = await outbox.flush { changes in try await client.send(changes) }
    for result in outcome.applied { if let key = result.key { refusals[key] = nil } }
    for result in outcome.rejected {
      if let key = result.key, let undo = refusals.removeValue(forKey: key) { undo(result) }
      Haptics.refused()
    }
    pendingChanges = outcome.remaining
    if let stopped = outcome.stoppedBy, stopped != .keyRevoked { handle(stopped) }
    return outcome.stoppedBy
  }

  // MARK: - State

  private func handle(_ error: WatchAPIError) {
    switch error {
    case .keyRevoked:
      Task { await wipe(phase: .revoked) }
    case .rateLimited(let seconds):
      pausedUntil = Date().addingTimeInterval(seconds)
    case .offline, .failed:
      isOffline = error == .offline
      if updatedAt == nil {
        failedWithoutCopy = true
        if case .pairing = phase { phase = .ready }
      }
    }
  }

  /// The key is gone: delete it, every copy and the outbox.
  private func wipe(phase next: Phase) async {
    KeyStore.delete()
    pairing = nil
    await wipeLocal()
    groupName = nil
    if next == .revoked {
      UserDefaults.standard.set(true, forKey: Self.revokedFlag)
    } else {
      UserDefaults.standard.removeObject(forKey: Self.revokedFlag)
    }
    phase = next
  }

  private func wipeLocal() async {
    await cache.wipe()
    await outbox.wipe()
    refusals = [:]
    modules = []
    updatedAt = nil
    pendingChanges = 0
    failedWithoutCopy = false
    isOffline = false
  }

  private func loadCopies() async {
    pendingChanges = await outbox.count
    guard pairing != nil else { return }
    if let snapshot = await cache.load(Self.modulesSnapshot, version: Self.modulesVersion),
      let list = try? JSONDecoder().decode(ModuleList.self, from: snapshot.data)
    {
      show(list, at: snapshot.fetchedAt)
    }
    await refresh()
  }

  private func show(_ list: ModuleList, at date: Date) {
    groupName = list.group.name
    modules = visible(list.modules)
    updatedAt = date
  }

  private func visible(_ entries: [ModuleEntry]) -> [ModuleEntry] {
    ModuleCatalog.visible(entries, supported: WatchModules.supported, order: pairing?.moduleOrder ?? [])
  }

  private func watchNetwork() {
    monitor.pathUpdateHandler = { [weak self] path in
      guard path.status == .satisfied else { return }
      Task { @MainActor in
        guard let self, self.isOffline || self.pendingChanges > 0 else { return }
        await self.refresh()
      }
    }
    monitor.start(queue: DispatchQueue(label: "watch.network"))
  }

  /// The `version` of an answer.
  private static func answerVersion(_ data: Data) -> Int? {
    struct Versioned: Decodable { let version: Int }
    return (try? JSONDecoder().decode(Versioned.self, from: data))?.version
  }
}
