import AppIntents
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
  static func cards() async -> [LoyaltyCard] {
    guard await SharedCopies.isPaired() else { return [] }
    return await SharedCopies.answer("cards", versions: 1...1, as: CardsAnswer.self)?.value.cards ?? []
  }

  func entities(for identifiers: [CardEntity.ID]) async throws -> [CardEntity] {
    await Self.cards().filter { identifiers.contains($0.id) }.map(CardEntity.init)
  }

  func suggestedEntities() async throws -> [CardEntity] {
    await Self.cards().map(CardEntity.init)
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
    let cards = Self.recommendedCards()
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

  /// `recommendations()` is synchronous: read the copy on this thread.
  private static func recommendedCards() -> [CardEntity] {
    let semaphore = DispatchSemaphore(value: 0)
    let box = Box()
    Task.detached {
      box.set(await CardQuery.cards().map(CardEntity.init))
      semaphore.signal()
    }
    _ = semaphore.wait(timeout: .now() + 2)
    // On a timeout the task may still write: the lock keeps the read whole.
    return box.get()
  }

  private final class Box: @unchecked Sendable {
    private let lock = NSLock()
    private var cards: [CardEntity] = []

    func set(_ next: [CardEntity]) { lock.withLock { cards = next } }
    func get() -> [CardEntity] { lock.withLock { cards } }
  }
}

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
    case .ready(.gone): CardMessage(title: "Card not found", hint: "Touch and hold the watch face.")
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
        CardLogo(card: card).frame(width: 36, height: 36)
        VStack(alignment: .leading, spacing: 0) {
          Text(card.storeName).font(.headline).lineLimit(1).widgetAccentable()
          Group {
            if let holder = card.holder, !holder.isEmpty {
              Text("\(holder) · tap for the code")
            } else {
              Text("Tap for the code")
            }
          }
          .foregroundStyle(WidgetTheme.muted)
            .lineLimit(2)
        }
        Spacer(minLength: 0)
      }
    case .accessoryCorner:
      CardLogo(card: card)
        .frame(width: 28, height: 28)
        .widgetLabel { Text(card.storeName) }
    default:
      CardLogo(card: card)
    }
  }
}

/// The card's brand colour with its initials: the watch keeps no logos. On a
/// tinted face, an outline and the initials only.
struct CardLogo: View {
  let card: LoyaltyCard
  @Environment(\.widgetRenderingMode) private var mode

  var body: some View {
    ZStack {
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
    .accessibilityLabel(Text(card.storeName))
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
    id: "sample", storeName: "Albert Heijn", catalogKey: nil, brandColor: "#00A0E2", holder: nil, number: "",
    format: "EAN_13", barcode: nil)
}
