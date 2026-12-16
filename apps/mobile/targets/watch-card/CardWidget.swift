import CoreLocation
import RelevanceKit
import AppIntents
import ImageIO
import SwiftUI
import WidgetKit

// Loyalty card (`W1102-Kaarten`): one card per widget, picked through an
// AppIntent from the Group's cards in the watch's copy. A tap opens that
// card's code in the watch app.

struct CardEntity: AppEntity {
  static var typeDisplayRepresentation: TypeDisplayRepresentation { TypeDisplayRepresentation(name: "Card") }
  static var defaultQuery: CardQuery { CardQuery() }

  let id: String
  let storeName: String

  var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(storeName)") }

  init(_ card: LoyaltyCard) {
    id = card.id
    storeName = card.storeName
  }
}

/// The Group's cards, in its order, from the watch's copy.
struct CardQuery: EntityQuery {
  func entities(for identifiers: [CardEntity.ID]) async throws -> [CardEntity] {
    SharedCopies.cards().filter { identifiers.contains($0.id) }.map(CardEntity.init)
  }

  func suggestedEntities() async throws -> [CardEntity] {
    SharedCopies.cards().map(CardEntity.init)
  }
}

struct SelectCardIntent: WidgetConfigurationIntent {
  static var title: LocalizedStringResource { "Choose a card" }
  static var description: IntentDescription { IntentDescription("The card this widget shows.") }

  @Parameter(title: "Card")
  var card: CardEntity?

  init() {}

  init(card: CardEntity) {
    self.card = card
  }
}

struct CardEntry: TimelineEntry {
  let date: Date
  let glance: Glance<CardGlance>
}

struct CardProvider: AppIntentTimelineProvider {
  func relevance() async -> WidgetRelevance<SelectCardIntent> {
    guard let clue = ShopFile.shared?.read(), let card = clue.card(in: SharedCopies.cards()) else {
      return WidgetRelevance([])
    }
    let center = CLLocationCoordinate2D(latitude: clue.latitude, longitude: clue.longitude)
    let region = CLCircularRegion(center: center, radius: 150, identifier: "shop")
    let intent = SelectCardIntent(card: CardEntity(card))
    return WidgetRelevance([WidgetRelevanceAttribute(configuration: intent, context: .location(region))])
  }

  func placeholder(in context: Context) -> CardEntry {
    CardEntry(date: Date(), glance: .ready(.card(CardSample.card)))
  }

  func snapshot(for configuration: SelectCardIntent, in context: Context) async -> CardEntry {
    await entry(configuration)
  }

  func timeline(for configuration: SelectCardIntent, in context: Context) async -> Timeline<CardEntry> {
    Timeline(entries: [await entry(configuration)], policy: .never)
  }

  /// The watch has no editor for a widget's options: each card is offered as
  /// its own widget when the face is edited.
  func recommendations() -> [AppIntentRecommendation<SelectCardIntent>] {
    let cards = SharedCopies.cards().map(CardEntity.init)
    if cards.isEmpty {
      return [AppIntentRecommendation(intent: SelectCardIntent(), description: Text("Loyalty card"))]
    }
    return cards.map { AppIntentRecommendation(intent: SelectCardIntent(card: $0), description: Text($0.storeName)) }
  }

  private func entry(_ configuration: SelectCardIntent) async -> CardEntry {
    let paired = await SharedCopies.isPaired()
    let copy = await SharedCopies.answer("cards", versions: 1...1, as: CardsAnswer.self)
    return CardEntry(
      date: Date(), glance: .of(paired: paired, copy.map { CardGlance($0.value, chosen: configuration.card?.id) }))
  }
}

@main
struct CardWidget: Widget {
  var body: some WidgetConfiguration {
    AppIntentConfiguration(kind: "card", intent: SelectCardIntent.self, provider: CardProvider()) { entry in
      CardView(glance: entry.glance).widgetBackground()
    }
    .configurationDisplayName(Text("Loyalty card"))
    .description(Text("One card's code, a tap away."))
    .supportedFamilies([.accessoryCircular, .accessoryRectangular, .accessoryCorner])
  }
}

struct CardView: View {
  let glance: Glance<CardGlance>
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch glance {
    case .notPaired: NotPairedView()
    case .waiting: WaitingView(title: "Loyalty card")
    case .ready(.card(let card)): CardFace(card: card).widgetURL(WidgetLink.card(card.id).url)
    case .ready(.noCards): CardMessage(title: "Add cards on your iPhone", hint: nil)
    case .ready(.notChosen): CardMessage(title: "Choose a card", hint: "Touch and hold the watch face.")
    case .ready(.gone): CardMessage(title: "Card not found", hint: nil)
    }
  }
}

struct CardFace: View {
  let card: LoyaltyCard
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      HStack(spacing: 8) {
        CardLogo(card: card, family: family).frame(width: 36, height: 36)
        VStack(alignment: .leading, spacing: 0) {
          Text(card.storeName).font(.headline).lineLimit(1).widgetAccentable()
          // No holder's name on the face: the card's name and what a tap does.
          CardHint(cardName: card.cardName).foregroundStyle(WidgetTheme.muted).lineLimit(2)
            .minimumScaleFactor(0.8)
        }
        Spacer(minLength: 0)
      }
    case .accessoryCorner:
      CardLogo(card: card, family: family)
        .frame(width: 28, height: 28)
        .widgetLabel { Text(card.storeName) }
    default:
      CardLogo(card: card, family: family)
    }
  }
}

/// "Bonuskaart · tik voor de code", or what a tap does alone for a card
/// without a programme name (APP-1194).
struct CardHint: View {
  let cardName: String?

  var body: some View {
    if let cardName {
      Text("\(cardName) · tap for the code")
    } else {
      Text("Tap for the code")
    }
  }
}

/// The card's Catalog logo cropped to a circle (APP-1194), from the logos
/// the extension ships. A card without one keeps its brand colour with its
/// initials. On a tinted face, Corner and Rectangular still draw the logo,
/// desaturated and tinted by the face; Circular falls back to an outline and
/// the initials, as the design asks.
struct CardLogo: View {
  let card: LoyaltyCard
  /// The family it is drawn in, passed down by `CardFace`.
  let family: WidgetFamily
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    ZStack {
      if CardLogo.drawsLogo(mode: mode, family: family), let logo = CardLogo.image(card.catalogKey) {
        Image(decorative: logo, scale: 1)
          .resizable()
          .widgetAccentedRenderingMode(.accentedDesaturated)
          .scaledToFill()
          .clipShape(Circle())
      } else {
        if mode == .fullColor {
          Circle().fill(card.brandRGB.map { Color(red: $0.red, green: $0.green, blue: $0.blue) } ?? WidgetTheme.kitchen)
        } else {
          Circle().strokeBorder(lineWidth: 2).widgetAccentable()
        }
        Text(CardGlance.initials(card.storeName))
          .font(WidgetTheme.number(15))
          .minimumScaleFactor(0.5)
          .foregroundStyle(mode == .fullColor ? Color.white : WidgetTheme.ink)
          .padding(4)
      }
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(Text(card.storeName))
  }

  /// Whether a card with a logo shows it: always in full colour, and on a
  /// tinted face everywhere but Circular, which keeps the outline.
  static func drawsLogo(mode: WidgetRenderingMode, family: WidgetFamily) -> Bool {
    mode == .fullColor || family != .accessoryCircular
  }

  /// The logo for a `catalogKey` from this extension's bundle; nil for the
  /// monogram.
  static func image(_ catalogKey: String?) -> CGImage? {
    guard let url = RetailerLogo.url(for: catalogKey, in: .main),
      let source = CGImageSourceCreateWithURL(url as CFURL, nil)
    else { return nil }
    return CGImageSourceCreateImageAtIndex(source, 0, nil)
  }
}

struct CardMessage: View {
  let title: LocalizedStringKey
  let hint: LocalizedStringKey?
  @Environment(\.widgetFamily) private var family

  var body: some View {
    switch family {
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(.headline).widgetAccentable()
        if let hint { Text(hint).foregroundStyle(WidgetTheme.muted).lineLimit(2) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryCorner:
      Image(systemName: "barcode").font(.title3).widgetLabel { Text(title) }
    default:
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: "barcode").font(.title3)
      }
      .accessibilityLabel(Text(title))
    }
  }
}

enum CardSample {
  static let card = LoyaltyCard(
    id: "sample", storeName: "Albert Heijn", catalogKey: "albert-heijn", cardName: "Bonuskaart",
    brandColor: "#00A0E2", holder: nil, number: "",
    format: "EAN_13", barcode: nil)
}
