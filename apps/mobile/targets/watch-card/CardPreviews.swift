#if DEBUG
  import SwiftUI
  import WidgetKit

  // 4
  #Preview("Card Circular", as: .accessoryCircular, using: SelectCardIntent()) {
    CardWidget()
  } timelineProvider: {
    PreviewCardProvider()
  }

  // 5
  #Preview("Card Rectangular", as: .accessoryRectangular, using: SelectCardIntent()) {
    CardWidget()
  } timelineProvider: {
    PreviewCardProvider()
  }

  // 6
  #Preview("Card Corner", as: .accessoryCorner, using: SelectCardIntent()) {
    CardWidget()
  } timelineProvider: {
    PreviewCardProvider()
  }

  /// The card widget's states in turn: watchOS previews an AppIntent widget
  /// through a provider only.
  struct PreviewCardProvider: AppIntentTimelineProvider {
    private var entries: [CardEntry] {
      [.ready(.card(PreviewData.card)), .ready(.card(PreviewData.customCard)), .ready(.notChosen), .ready(.noCards), .notPaired].map {
        CardEntry(date: PreviewData.now, glance: $0)
      }
    }

    func placeholder(in context: Context) -> CardEntry { entries[0] }
    func snapshot(for configuration: SelectCardIntent, in context: Context) async -> CardEntry { entries[0] }
    func timeline(for configuration: SelectCardIntent, in context: Context) async -> Timeline<CardEntry> {
      Timeline(entries: entries, policy: .never)
    }
    func recommendations() -> [AppIntentRecommendation<SelectCardIntent>] { [] }
  }

  enum PreviewData {
    static let now = Date()
    static let card = LoyaltyCard(
      id: "c1", storeName: "Albert Heijn", catalogKey: "albert-heijn", cardName: "Bonuskaart",
      brandColor: "#00A0E2", holder: "J. Jansen", number: "2620000000001", format: "EAN_13", barcode: nil)
    /// A custom store: no logo, no card name.
    static let customCard = LoyaltyCard(
      id: "c2", storeName: "Bakker Jan", brandColor: "#8A5A2B", holder: "J. Jansen", number: "1234",
      format: "CODE_128", barcode: nil)
  }
#endif
