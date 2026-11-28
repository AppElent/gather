// The phone half of the watch handoff (APP-654): hands the pairing to the
// Gather watch app as WatchConnectivity's application context, which the
// system delivers later, whether or not either app is running. A local
// module, not a community package: it carries an auth secret, and this is
// one call plus the session's state.

import ExpoModulesCore
import WatchConnectivity

public class WatchConnectivityModule: Module {
  private lazy var relay = ContextRelay { [weak self] state in
    self?.sendEvent("onStateChange", state)
  }

  public func definition() -> ModuleDefinition {
    Name("GatherWatchConnectivity")

    Events("onStateChange")

    OnCreate { self.relay.activate() }

    /// Sets the context the watch should have. Resolves `"sent"`, or
    /// `"queued"` while the session is not active, no watch is paired or the
    /// watch app is not installed yet; a queued context goes out by itself
    /// when that changes. Rejects on any other WatchConnectivity error, and
    /// keeps the context to try again.
    AsyncFunction("updateContext") { (context: [String: Any]) -> String in
      try self.relay.update(context)
    }

    Function("getState") { () -> [String: Any] in
      self.relay.state()
    }
  }
}

final class ContextRelay: NSObject, WCSessionDelegate {
  private let lock = NSLock()
  /// The context the watch should have, kept so a new watch, or the watch app
  /// installed later, gets it too.
  private var current: [String: Any]?
  /// `current` has not reached the session yet.
  private var needsSend = false
  private var lastError: String?
  private let onState: ([String: Any]) -> Void

  init(onState: @escaping ([String: Any]) -> Void) {
    self.onState = onState
    super.init()
  }

  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  func update(_ context: [String: Any]) throws -> String {
    guard WCSession.isSupported() else {
      throw Exception(name: "WatchUnsupported", description: "WatchConnectivity is not supported on this device")
    }
    lock.lock()
    current = context
    needsSend = true
    lock.unlock()
    let result = try send()
    emit()
    return result
  }

  /// Hands `current` to the session if it can now; "queued" when it cannot yet.
  @discardableResult
  private func send() throws -> String {
    let session = WCSession.default
    lock.lock()
    defer { lock.unlock() }
    guard needsSend, var context = current else { return "sent" }
    guard session.activationState == .activated, session.isPaired, session.isWatchAppInstalled else {
      return "queued"
    }
    // The system drops a context equal to the last one; a resend for a new
    // watch must not be.
    context["sentAt"] = Date().timeIntervalSince1970
    do {
      try session.updateApplicationContext(context)
      needsSend = false
      lastError = nil
      return "sent"
    } catch let error as WCError where Self.waits(error.code) {
      return "queued"
    } catch {
      lastError = error.localizedDescription
      throw Exception(name: "WatchContextFailed", description: error.localizedDescription)
    }
  }

  /// Errors that only mean "not yet": the context goes out when they clear.
  private static func waits(_ code: WCError.Code) -> Bool {
    [.sessionNotActivated, .deviceNotPaired, .watchAppNotInstalled, .sessionInactive].contains(code)
  }

  private func retry() {
    do {
      try send()
    } catch {
      NSLog("[watch-connectivity] resend failed: \(error.localizedDescription)")
    }
    emit()
  }

  func state() -> [String: Any] {
    guard WCSession.isSupported() else { return ["supported": false] }
    let session = WCSession.default
    lock.lock()
    defer { lock.unlock() }
    var state: [String: Any] = [
      "supported": true,
      "activated": session.activationState == .activated,
      "paired": session.isPaired,
      "watchAppInstalled": session.isWatchAppInstalled,
      "pending": needsSend && current != nil,
    ]
    if let lastError { state["lastError"] = lastError }
    return state
  }

  private func emit() { onState(state()) }

  // MARK: - WCSessionDelegate

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    if let error {
      lock.lock()
      lastError = error.localizedDescription
      lock.unlock()
    }
    retry()
  }

  /// Paired, unpaired, or the watch app installed or removed.
  func sessionWatchStateDidChange(_ session: WCSession) {
    lock.lock()
    // A reinstalled watch app starts with no context: send it again.
    if session.isWatchAppInstalled, current != nil { needsSend = true }
    lock.unlock()
    retry()
  }

  func sessionDidBecomeInactive(_ session: WCSession) {}

  func sessionDidDeactivate(_ session: WCSession) {
    // The person switched watches: the new one needs the context too.
    lock.lock()
    if current != nil { needsSend = true }
    lock.unlock()
    WCSession.default.activate()
  }
}
