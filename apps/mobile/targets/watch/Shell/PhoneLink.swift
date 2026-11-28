import Foundation
import WatchConnectivity

/// The watch's end of WatchConnectivity: it only listens. The iPhone sends
/// the pairing as its application context (`modules/watch-connectivity`),
/// which the system delivers even when this app was not running.
final class PhoneLink: NSObject, WCSessionDelegate {
  private let receive: @MainActor (PhoneMessage) -> Void

  init(receive: @escaping @MainActor (PhoneMessage) -> Void) {
    self.receive = receive
    super.init()
  }

  func activate() {
    guard WCSession.isSupported() else { return }
    WCSession.default.delegate = self
    WCSession.default.activate()
  }

  private func deliver(_ context: [String: Any]) {
    guard !context.isEmpty else { return }
    let message = PhoneContext.read(context)
    Task { @MainActor in self.receive(message) }
  }

  func session(_ session: WCSession, activationDidCompleteWith state: WCSessionActivationState, error: Error?) {
    if let error { NSLog("[watch] activation failed: \(error.localizedDescription)") }
    // A context that arrived while the app was closed.
    if state == .activated { deliver(session.receivedApplicationContext) }
  }

  func session(_ session: WCSession, didReceiveApplicationContext applicationContext: [String: Any]) {
    deliver(applicationContext)
  }
}
