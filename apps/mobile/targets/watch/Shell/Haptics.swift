import WatchKit

/// The wrist taps every Module shares, so a check-off feels the same in all.
enum Haptics {
  /// A change was made on the watch (and waits in the outbox if offline).
  static func changed() { WKInterfaceDevice.current().play(.click) }
  /// The server refused a change for good; the Module has undone it.
  static func refused() { WKInterfaceDevice.current().play(.failure) }
  /// The watch was paired.
  static func paired() { WKInterfaceDevice.current().play(.success) }
}
