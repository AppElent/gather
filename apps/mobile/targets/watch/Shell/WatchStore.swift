import CryptoKit
import Foundation
import Network
import SwiftUI
import WidgetKit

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
  /// What waits in the outbox, oldest first, so a Module draws its changes
  /// made offline over its last copy, also after the app was closed.
  @Published private(set) var pending: [Change] = []
  /// A tapped widget's link, until the start list opened it.
  @Published var link: WidgetLink?
  /// The electricity prices' copy the widget reads too: the Energy screen and
  /// its start-list summary draw it (APP-1192).
  @Published private(set) var energy: EnergyCopy?
  /// Each Module's last answer from the server and when it was asked for,
  /// so an open Module screen draws one the store's own refresh fetched
  /// instead of fetching it again on coming back to the front (APP-1193).
  @Published private(set) var fetched: [String: FetchedAnswer] = [:]

  struct FetchedAnswer: Equatable {
    let snapshot: Snapshot
    let askedAt: Date
  }

  let shop = ShopSearch()
  private var pairing: Pairing?
  private let cache: SnapshotCache
  // Its protected file cannot be read before the first unlock.
  private let outboxFile: URL
  private lazy var outbox = Outbox(file: outboxFile)
  private let transport: HTTPTransport
  private let monitor = NWPathMonitor()
  /// The refresh that runs now, so a background wake can wait for it.
  private var running: Task<Void, Never>?
  /// A refresh asked for while one ran: it runs once more after it.
  private var refreshAgain = false
  /// That later refresh fetches every answer ("Try again" asked meanwhile).
  private var forceAgain = false
  /// The Keychain was locked when the app started (a background wake before
  /// the first unlock): the key may be there, so nothing was wiped, and the
  /// next refresh reads it again.
  private var keyLocked: Bool
  /// Moves on every new key and every wipe. Work that started under another
  /// pairing drops its answer instead of caching, showing or wiping with it.
  private var epoch = 0
  private var pausedUntil: Date?
  /// The last pairing change, so a background wake can wait for it.
  private var pairingWork: Task<Void, Never>?
  /// Reading the copies on launch. Launch only reads: the network waits for
  /// the scene to become active, or a background check (APP-1193).
  private var hydration: Task<Void, Never>?
  /// The scene is on screen. Only then may a refresh flush the outbox or
  /// fetch under the foreground rule; a background wake never does.
  private var isActive = false
  /// A pairing the phone handed over while the Keychain was locked (a wake
  /// before the first unlock): handled once the stored key can be read, so
  /// the same key is never taken for a new one and wipes nothing.
  private var deferredPairing: Pairing?
  /// Every row of the last `modules` answer, kept with each answer fetched
  /// under it (`Snapshot.listedAs`).
  private var listing: [String: ModuleEntry] = [:]

  /// A hash of the key the server refused. The phone's last context still
  /// holds that key and WatchConnectivity hands it over on every launch, so
  /// the watch must not pair with it again.
  private static let revokedKey = "watch.revokedKey"
  private static let modulesSnapshot = SharedSnapshot.modules
  /// The `/watch/v1/modules` answer version this build reads.
  private static let modulesVersion = SharedSnapshot.modulesVersion

  init(transport: HTTPTransport = URLSession(configuration: .ephemeral)) {
    let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    let legacy = support.appendingPathComponent("snapshots", isDirectory: true)
    // The copies live in the App Group, where the widgets read them (APP-1102).
    // A build without the group keeps them in its own folder; widgets then
    // show "not paired".
    var paired = KeyStore.load()
    // A previous process may have stopped between marking and deleting the key.
    if let key = paired?.key, Self.hash(key) == UserDefaults.standard.string(forKey: Self.revokedKey) {
      KeyStore.delete()
      paired = nil
    }
    let unpaired = paired == nil && KeyStore.isAbsent()
    keyLocked = paired == nil && !unpaired
    if let shared = AppGroup.snapshotsDirectory(bundle: Bundle.main.bundleIdentifier) {
      cache = SnapshotCache(directory: shared)
      // One-shot (docs/migrations/README.md, `watch legacy snapshots`): copies
      // from before APP-1102 move to the group, so a card still opens offline
      // after the update, and the old folder goes so nothing outlives a wipe.
      // A move that fails keeps the old folder, and the next launch tries again.
      // A locked Keychain is neither: the folder waits for the next launch.
      if unpaired || (paired != nil && Self.move(legacy, into: shared)) {
        try? FileManager.default.removeItem(at: legacy)
      }
    } else {
      cache = SnapshotCache(directory: legacy)
    }
    outboxFile = support.appendingPathComponent("outbox.json")
    self.transport = transport
    pairing = paired
    phase =
      pairing != nil ? .ready : UserDefaults.standard.string(forKey: Self.revokedKey) != nil ? .revoked : .notPaired
    groupName = pairing?.groupName
    if unpaired {
      // No key, yet copies may remain (an older build stopped mid-wipe):
      // nothing of a Group outlives its key. A pairing waits for it.
      pairingWork = Task {
        await cache.wipe()
        await outbox.wipe()
        reloadWidgets()
      }
    }
    if paired != nil { hydration = Task { await loadCopies() } }
    watchNetwork()
  }

  /// Waits for the last pairing change, such as an unpair's wipe: a
  /// background wake must not end before the widgets lost the Group's data.
  func settle() async {
    await pairingWork?.value
  }

  /// Runs `work` once every earlier pairing change finished, so `settle`
  /// waits for all of them: a wipe never ends behind a later no-op.
  private func after(_ work: @escaping @MainActor () async -> Void) {
    let previous = pairingWork
    pairingWork = Task {
      await previous?.value
      await work()
    }
  }

  /// The legacy copies into the shared folder, keeping any already there.
  /// False when one could not move: the old folder must then stay.
  private static func move(_ legacy: URL, into shared: URL) -> Bool {
    let files = FileManager.default
    guard files.fileExists(atPath: legacy.path) else { return true }
    guard let names = try? files.contentsOfDirectory(atPath: legacy.path) else { return false }
    do {
      try files.createDirectory(at: shared, withIntermediateDirectories: true)
      for name in names where !files.fileExists(atPath: shared.appendingPathComponent(name).path) {
        try files.moveItem(at: legacy.appendingPathComponent(name), to: shared.appendingPathComponent(name))
      }
      return true
    } catch {
      NSLog("[watch] could not move the old copies: \(error)")
      return false
    }
  }

  // MARK: - Pairing

  func receive(_ message: PhoneMessage) {
    switch message {
    case .ignored:
      return
    case .unpaired:
      deferredPairing = nil
      let asked = epoch
      after { await self.wipe(phase: .notPaired, asked: asked) }
    case .paired(let next):
      readLockedKey()
      // WatchConnectivity replays the phone's last context on every launch,
      // also before the first unlock: with the key unreadable, even the same
      // key would look new and wipe. It waits until the key can be read.
      if keyLocked {
        deferredPairing = next
        return
      }
      deferredPairing = nil
      if next == pairing { return }
      if Self.hash(next.key) == UserDefaults.standard.string(forKey: Self.revokedKey) { return }
      let sameKey = next.key == pairing?.key
      if !sameKey {
        epoch += 1
        // No refresh may start with the old key from here: its 401 would
        // land under the new epoch and wipe the new pairing.
        pairing = nil
      }
      let mine = epoch
      after { [self] in
        // A new key may stand for another Group: nothing of the old one stays.
        if !sameKey { await wipeLocal() }
        guard epoch == mine else { return }
        do {
          try KeyStore.save(next)
        } catch {
          NSLog("[watch] could not keep the key: \(error)")
          return
        }
        UserDefaults.standard.removeObject(forKey: Self.revokedKey)
        keyLocked = false
        pairing = next
        groupName = next.groupName ?? groupName
        if !sameKey {
          phase = .pairing(groupName: next.groupName)
          Haptics.paired()
        }
        modules = visible(modules)
        BackgroundCheck.schedule(holdsKey: true)
        // Outside the chain: a background wake waits for the key, not the network.
        // A new key starts without copies; the same key again keeps fresh ones.
        // Off screen it runs as a background check: no outbox, stale answers only.
        Task { await refresh(isActive ? .foreground : .background, force: false) }
      }
    }
  }

  // MARK: - Refresh

  /// Sends the outbox, reads the start list, then the widgets' answers that
  /// are stale or changed (`RefreshPlan`, APP-1193). Called when the scene
  /// becomes active, on reconnect while it is, and by "Try again" (`force`:
  /// every answer again).
  func refresh(force: Bool = false) async {
    await refresh(.foreground, force: force)
  }

  /// The scene's phase, from `RootView`. Becoming active refreshes; a
  /// background wake never comes here, so it never flushes the outbox.
  func sceneChanged(to phase: ScenePhase) {
    isActive = phase == .active
    guard isActive else { return }
    Task { await refresh() }
  }

  /// A background app refresh (APP-1193): reads the start list, which also
  /// checks the key, and the widgets' stale answers. A 401 or 403 wipes as
  /// on the front, and the wake ends only once the widgets lost the data.
  func checkInBackground() async {
    await settle()
    // A slow network can exhaust the wake. Reserve the next one first.
    BackgroundCheck.schedule(holdsKey: holdsKey, replacing: true)
    await refresh(.background, force: false)
    await settle()
    NSLog("[watch] key check ran: \(pairing == nil ? "no key" : "paired")")
    BackgroundCheck.schedule(holdsKey: holdsKey)
  }

  /// Whether a background check has a key to check: a locked Keychain may
  /// hold one. Unpaired or revoked, there is none.
  var holdsKey: Bool {
    pairing != nil || (keyLocked && !KeyStore.isAbsent())
  }

  private func refresh(_ run: RefreshRun, force: Bool) async {
    readLockedKey()
    // The copies on screen first, so an older copy never replaces this answer.
    await hydration?.value
    if let running {
      if run == .foreground {
        refreshAgain = true
        forceAgain = forceAgain || force
      }
      return await running.value
    }
    if let deferred = deferredPairing, !keyLocked {
      deferredPairing = nil
      receive(.paired(deferred))
    }
    guard let pairing else { return }
    if let pausedUntil, pausedUntil > Date() { return }
    let started = epoch
    let task = Task {
      guard self.epoch == started else { return }
      await self.refresh(pairing, run: run, force: force)
    }
    running = task
    await task.value
    running = nil
    if refreshAgain {
      let force = forceAgain
      refreshAgain = false
      forceAgain = false
      await refresh(.foreground, force: force)
    }
  }

  /// The key a locked Keychain hid at launch, once it is readable. Only while
  /// no pairing change happened since: a later key or wipe owns the state.
  private func readLockedKey() {
    guard keyLocked, pairing == nil, epoch == 0, pairingWork == nil else { return }
    guard let stored = KeyStore.load() else {
      if KeyStore.isAbsent() { keyLocked = false }
      return
    }
    keyLocked = false
    if Self.hash(stored.key) == UserDefaults.standard.string(forKey: Self.revokedKey) {
      // The previous process marked the key before it could finish wiping.
      let asked = epoch
      after { await self.wipe(phase: .revoked, asked: asked) }
      return
    }
    pairing = stored
    groupName = stored.groupName
    phase = .ready
    hydration = Task { await loadCopies() }
  }

  private func refresh(_ pairing: Pairing, run: RefreshRun, force: Bool) async {
    let started = epoch
    let client = WatchClient(pairing: pairing, transport: transport)
    // The background reads `modules` first and nothing else it need not.
    if run == .foreground, let error = await flush(client) {
      if error == .keyRevoked { return await settle() }
      if case .rateLimited = error { return }
    }
    guard epoch == started else { return }
    do {
      let data = try await client.get("modules")
      guard epoch == started else { return }
      let list = try JSONDecoder().decode(ModuleList.self, from: data)
      guard list.version == Self.modulesVersion else { throw WatchAPIError.failed(status: 200) }
      try? await cache.save(Self.modulesSnapshot, version: list.version, data: data)
      guard epoch == started else { return }
      show(list, at: Date())
      isOffline = false
      failedWithoutCopy = false
      phase = .ready
      await refreshWidgets(list, run: run, force: force, started: started)
    } catch let error as WatchAPIError {
      if epoch == started {
        handle(error)
        // Awaited, so a background wake ends only after the wipe.
        if RefreshPlan.action(for: error) == .wipe { await settle() }
      }
    } catch {
      if epoch == started { handle(.failed(status: 0)) }
    }
  }

  /// A Module's answer: from the server, cached for next time.
  func fetch(_ module: any WatchModule) async throws -> Snapshot {
    let snapshot = try await fetch(module.id, path: module.snapshotPath, versions: module.versions)
    reloadWidgets()
    return snapshot
  }

  /// A Module's fetch while it runs, under the epoch it started in. A second
  /// ask for the same Module joins it instead of racing it: two answers that
  /// land out of order would let the older one overwrite the newer copy, such
  /// as the Energy screen's fetch beside the sync's (APP-1192).
  private var inFlight: [String: (epoch: Int, task: Task<Snapshot, Error>)] = [:]

  private func fetch(_ id: String, path: String, versions: ClosedRange<Int>) async throws -> Snapshot {
    if let running = inFlight[id], running.epoch == epoch { return try await running.task.value }
    let started = epoch
    let task = Task {
      guard self.epoch == started else { throw CancellationError() }
      return try await self.load(id, path: path, versions: versions)
    }
    inFlight[id] = (epoch, task)
    defer { if inFlight[id]?.task == task { inFlight[id] = nil } }
    return try await task.value
  }

  private func load(_ id: String, path: String, versions: ClosedRange<Int>) async throws -> Snapshot {
    guard let pairing else { throw WatchAPIError.keyRevoked }
    let started = epoch
    // The row this answer is asked under, taken before the call: a `modules`
    // answer that lands meanwhile may list newer counts than this answer
    // holds, and a later refresh must still see that change (APP-1193).
    let listedAs = listing[id]
    let asked = Date()
    do {
      let data = try await WatchClient(pairing: pairing, transport: transport).get(path)
      guard epoch == started else { throw CancellationError() }
      let version = Self.answerVersion(data) ?? versions.lowerBound
      guard versions.contains(version) else { throw WatchAPIError.failed(status: 200) }
      try? await cache.save(id, version: version, data: data, listedAs: listedAs)
      guard epoch == started else { throw CancellationError() }
      if id == "cards", let chosen = shop.cardID,
        let answer = try? JSONDecoder().decode(CardsAnswer.self, from: data),
        !answer.cards.contains(where: { $0.id == chosen && $0.catalogKey == "albert-heijn" })
      {
        shop.clear()
      }
      isOffline = false
      let snapshot = Snapshot(data: data, version: version, fetchedAt: Date(), listedAs: listedAs)
      fetched[id] = FetchedAnswer(snapshot: snapshot, askedAt: asked)
      if id == SharedSnapshot.energy { energy = Self.energyCopy(snapshot) ?? energy }
      return snapshot
    } catch let error as WatchAPIError {
      if epoch == started { handle(error) }
      throw error
    }
  }

  // MARK: - Widgets

  /// After the start list, the answers the widgets read (APP-1102): each
  /// listed Module's and the electricity prices, those `RefreshPlan` finds
  /// stale or changed (APP-1193). The widgets never call the server; they
  /// draw these copies. A failed answer keeps its copy; a refused key wipes.
  private func refreshWidgets(_ list: ModuleList, run: RefreshRun, force: Bool, started: Int) async {
    var copies: [String: Snapshot] = [:]
    for id in RefreshPlan.widgetAnswers {
      if let module = WatchModules.module(id), let copy = await cached(module) { copies[id] = copy }
    }
    let wanted = RefreshPlan.fetches(run, list: list, copies: copies, now: Date(), force: force)
    for id in wanted {
      guard epoch == started, let answer = WatchModules.module(id) else { return }
      do {
        _ = try await fetch(id, path: answer.snapshotPath, versions: answer.versions)
      } catch let error as WatchAPIError {
        switch RefreshPlan.action(for: error) {
        case .wipe: return await settle()
        case .pause: return reloadWidgets()
        case .keep: continue
        }
      } catch {
        continue
      }
    }
    if epoch == started { reloadWidgets() }
  }

  /// Redraws every widget from the shared copies, and the card picker's
  /// suggestions, which list the Group's cards. watchOS also asks again when
  /// the electricity widget belongs in the Smart Stack (APP-1450).
  private func reloadWidgets() {
    WidgetCenter.shared.reloadAllTimelines()
    WidgetCenter.shared.invalidateConfigurationRecommendations()
    WidgetCenter.shared.invalidateRelevance(ofKind: "card")
    WidgetCenter.shared.invalidateRelevance(ofKind: EnergyGlance.widgetKind)
  }

  /// A Module's last copy, for offline.
  func cached(_ module: any WatchModule) async -> Snapshot? {
    for version in module.versions.reversed() {
      if let snapshot = await cache.load(module.id, version: version) { return snapshot }
    }
    return nil
  }

  // MARK: - Changes

  /// Queues a change and sends it when it can. The Module shows it at once
  /// and gets the queued change back, or nil when it could not be kept;
  /// `onRefused` runs if the server refuses it for good, to undo it, and
  /// `onApplied` when the server took it.
  @discardableResult
  func submit(
    _ kind: String, _ fields: [String: JSONValue], from module: any WatchModule,
    onApplied: @escaping @MainActor (ChangeResult) -> Void = { _ in },
    onRefused: @escaping @MainActor (ChangeResult) -> Void = { _ in }
  ) async -> Change? {
    precondition(module.changes.contains(kind), "\(module.id) does not send \(kind)")
    let change: Change
    do {
      change = try await outbox.enqueue(kind: kind, fields: fields)
      refusals[change.key] = onRefused
      applied[change.key] = onApplied
    } catch {
      NSLog("[watch] could not queue \(kind): \(error)")
      Haptics.refused()
      return nil
    }
    Haptics.changed()
    await countPending()
    guard let pairing else { return change }
    if await flush(WatchClient(pairing: pairing, transport: transport)) == .keyRevoked {
      await settle()
    }
    return change
  }

  /// Sends what waits in the outbox, if anything: a Module's own refresh
  /// calls it, so changes go out once the server answers again, also when
  /// the network path never changed.
  func sendPending() async {
    guard pendingChanges > 0, let pairing else { return }
    if let pausedUntil, pausedUntil > Date() { return }
    if await flush(WatchClient(pairing: pairing, transport: transport)) == .keyRevoked {
      await settle()
    }
  }

  /// The changes of a kind still waiting in the outbox, so a Module keeps
  /// showing them after a restart while offline.
  func waiting(_ kind: String) async -> [Change] {
    await outbox.pending.filter { $0.kind == kind }
  }

  private var refusals: [String: @MainActor (ChangeResult) -> Void] = [:]
  private var applied: [String: @MainActor (ChangeResult) -> Void] = [:]

  private func countPending() async {
    pending = await outbox.pending
    pendingChanges = pending.count
  }

  /// Sends the outbox; returns why it stopped, if it did. Nil when the
  /// pairing changed meanwhile: that answer was for another key.
  private func flush(_ client: WatchClient) async -> WatchAPIError? {
    let started = epoch
    let outcome = await outbox.flush { changes in try await client.send(changes) }
    guard epoch == started else { return nil }
    for result in outcome.applied {
      guard let key = result.key else { continue }
      refusals[key] = nil
      applied.removeValue(forKey: key)?(result)
    }
    for result in outcome.rejected {
      if let key = result.key {
        applied[key] = nil
        refusals.removeValue(forKey: key)?(result)
      }
      Haptics.refused()
    }
    await countPending()
    guard epoch == started else { return nil }
    if let stopped = outcome.stoppedBy { handle(stopped) }
    return outcome.stoppedBy
  }

  // MARK: - State

  private func handle(_ error: WatchAPIError) {
    switch RefreshPlan.action(for: error) {
    case .wipe:
      let asked = epoch
      // In the pairing chain, so `settle` waits for it: a background wake
      // ends only once the widgets show "not paired".
      after { await self.wipe(phase: .revoked, asked: asked) }
    case .pause(let seconds):
      pausedUntil = Date().addingTimeInterval(seconds)
    case .keep:
      isOffline = error == .offline
      if updatedAt == nil {
        failedWithoutCopy = true
        if case .pairing = phase { phase = .ready }
      }
    }
  }

  /// The key is gone: delete it, every copy and the outbox.
  /// `asked`: the epoch when the wipe was asked for; a key that arrived
  /// since then is newer than the reason for the wipe, so it stays.
  private func wipe(phase next: Phase, asked: Int) async {
    guard asked == epoch else { return }
    let key = pairing?.key
    epoch += 1
    let mine = epoch
    // Before any await: no refresh may start with this key under the new
    // epoch, or its answer would bring the copies back.
    pairing = nil
    keyLocked = false
    // Reject a replay from the phone even while the files are being removed.
    if next == .revoked, let key {
      UserDefaults.standard.set(Self.hash(key), forKey: Self.revokedKey)
    } else if next != .revoked {
      UserDefaults.standard.removeObject(forKey: Self.revokedKey)
    }
    // The widgets' copies go before the stored key: a wipe cut short then
    // leaves a key without copies, never copies without a key.
    await wipeLocal()
    KeyStore.delete()
    // A new key arrived while wiping: it owns the screen now.
    guard epoch == mine else { return }
    link = nil
    groupName = nil
    phase = next
  }

  private func wipeLocal() async {
    shop.clear()
    await cache.wipe()
    // Every widget now shows "not paired": the shared copies are gone.
    reloadWidgets()
    await outbox.wipe()
    refusals = [:]
    applied = [:]
    listing = [:]
    fetched = [:]
    modules = []
    energy = nil
    updatedAt = nil
    pendingChanges = 0
    pending = []
    failedWithoutCopy = false
    isOffline = false
  }

  private func loadCopies() async {
    await countPending()
    guard pairing != nil else { return }
    shop.restore()
    let started = epoch
    if let snapshot = await cache.load(Self.modulesSnapshot, version: Self.modulesVersion),
      let list = try? JSONDecoder().decode(ModuleList.self, from: snapshot.data)
    {
      guard epoch == started else { return }
      show(list, at: snapshot.fetchedAt)
    }
    for version in SharedSnapshot.energyVersions.reversed() {
      guard let snapshot = await cache.load(SharedSnapshot.energy, version: version) else { continue }
      guard epoch == started else { return }
      energy = Self.energyCopy(snapshot)
      break
    }
  }

  private func show(_ list: ModuleList, at date: Date) {
    groupName = list.group.name
    listing = Dictionary(list.modules.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
    modules = visible(list.modules)
    updatedAt = date
    // A refresh on launch can fail before the copy is read; with a copy the
    // footer says offline instead of the error screen (APP-656).
    failedWithoutCopy = false
  }

  private func visible(_ entries: [ModuleEntry]) -> [ModuleEntry] {
    ModuleCatalog.visible(entries, supported: WatchModules.supported, order: pairing?.moduleOrder ?? [])
  }

  private func watchNetwork() {
    monitor.pathUpdateHandler = { [weak self] path in
      guard path.status == .satisfied else { return }
      Task { @MainActor in
        // Only on screen: a reconnect during a background wake must not
        // flush the outbox or fetch under the foreground rule.
        guard let self, self.isActive, self.isOffline || self.pendingChanges > 0 else { return }
        await self.refresh()
      }
    }
    monitor.start(queue: DispatchQueue(label: "watch.network"))
  }

  private static func hash(_ key: String) -> String {
    SHA256.hash(data: Data(key.utf8)).map { String(format: "%02x", $0) }.joined()
  }

  private static func energyCopy(_ snapshot: Snapshot) -> EnergyCopy? {
    guard let answer = try? JSONDecoder().decode(EnergyAnswer.self, from: snapshot.data) else { return nil }
    return EnergyCopy(answer: answer, fetchedAt: snapshot.fetchedAt)
  }

  /// The `version` of an answer.
  private static func answerVersion(_ data: Data) -> Int? {
    struct Versioned: Decodable { let version: Int }
    return (try? JSONDecoder().decode(Versioned.self, from: data))?.version
  }
}
