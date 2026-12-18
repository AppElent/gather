import Foundation

/// The widgets' words, in Gather's own language (`HomeSnapshot.locale`), which
/// may differ from the phone's. The widget gallery's names and descriptions
/// are the system's (`Localizable.xcstrings`); everything a placed widget
/// says comes from here, so it never mixes two languages.
struct HomeWords: Equatable {
  let dutch: Bool

  init(locale: String?) {
    dutch = locale == "nl"
  }

  var locale: Locale { Locale(identifier: dutch ? "nl_NL" : "en_GB") }

  var tonight: String { dutch ? "Vanavond" : "Tonight" }
  var groceries: String { dutch ? "Boodschappen" : "Groceries" }
  var today: String { dutch ? "Vandaag" : "Today" }
  var tomorrow: String { dutch ? "Morgen" : "Tomorrow" }
  var nothingPlanned: String { dutch ? "Nog niets gepland" : "Nothing planned yet" }
  var allInBasket: String { dutch ? "Alles in je mandje" : "All in your basket" }
  var toGet: String { dutch ? "te halen" : "to get" }
  var nothingLeft: String { dutch ? "Niets meer vandaag" : "Nothing left today" }
  var overdue: String { dutch ? "Te laat" : "Overdue" }
  var allDay: String { dutch ? "Hele dag" : "All day" }
  /// The neutral state, which never says "0 items".
  var openGather: String { "Open Gather" }
  var openGatherBody: String { dutch ? "Dan staat je dag hier weer." : "Your day will be back here." }

  func more(_ count: Int) -> String { dutch ? "en \(count) meer" : "and \(count) more" }

  /// "2 taken, 1 te laat"; the overdue part separately, for its colour.
  func tasks(_ count: Int) -> String {
    dutch ? (count == 1 ? "1 taak" : "\(count) taken") : (count == 1 ? "1 task" : "\(count) tasks")
  }

  func overdueCount(_ count: Int) -> String { dutch ? "\(count) te laat" : "\(count) overdue" }

  func clock(_ minutes: Int) -> String { String(format: "%02d:%02d", minutes / 60, minutes % 60) }

  /// "Bijgewerkt 17:42", "Bijgewerkt gisteren 22:10", "Bijgewerkt 14 dec 22:10".
  func updated(_ at: Date, now: Date, calendar: Calendar) -> String {
    let time = format(at, "HH:mm", calendar: calendar)
    let label = dutch ? "Bijgewerkt" : "Updated"
    if calendar.isDate(at, inSameDayAs: now) { return "\(label) \(time)" }
    if let yesterday = calendar.date(byAdding: .day, value: -1, to: now),
      calendar.isDate(at, inSameDayAs: yesterday)
    {
      return "\(label) \(dutch ? "gisteren" : "yesterday") \(time)"
    }
    return "\(label) \(format(at, "d MMM", calendar: calendar)) \(time)"
  }

  /// "wo 16 dec", "Wed 16 Dec".
  func weekday(_ date: Date, calendar: Calendar) -> String {
    format(date, "EEE d MMM", calendar: calendar)
  }

  private func format(_ date: Date, _ pattern: String, calendar: Calendar) -> String {
    let formatter = DateFormatter()
    formatter.locale = locale
    formatter.calendar = calendar
    formatter.timeZone = calendar.timeZone
    formatter.dateFormat = pattern
    // Dutch abbreviations end in a full stop ("wo.", "dec."); the widget drops it.
    return formatter.string(from: date).replacingOccurrences(of: ".", with: "")
  }
}
