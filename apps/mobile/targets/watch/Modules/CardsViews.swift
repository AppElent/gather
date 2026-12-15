import SwiftUI

// Loyalty cards on the watch (APP-657, `designs/watch/Cards.dc.html`): the
// Group's cards in its order, and one card's code on a white field for the
// till. Read only: adding and changing cards stays on the phone.

/// The card list. Draws the last copy at once, then the server's answer; with
/// no signal the copy stays, so a card still shows at the till.
struct CardsScreen: View {
  let module: any WatchModule
  @EnvironmentObject private var store: WatchStore
  @State private var answer: CardsAnswer?
  @State private var failed = false

  var body: some View {
    content
      .foregroundStyle(Theme.ink)
      .task { await load() }
      // The shell refreshed (back online, back to the front): so do the cards.
      .onChange(of: store.updatedAt) { Task { await load() } }
  }

  @ViewBuilder private var content: some View {
    if let answer {
      if answer.cards.isEmpty {
        VStack(spacing: 8) {
          Text("No cards yet").font(.system(size: 14))
          Text("Add them in Gather on your iPhone.")
            .font(.system(size: 12)).foregroundStyle(Theme.muted)
          OfflineFooter()
        }
        .multilineTextAlignment(.center)
        .padding(.horizontal, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      } else {
        List {
          ForEach(answer.cards) { card in
            NavigationLink {
              CardScreen(card: card)
            } label: {
              CardRow(card: card, shop: store.shop)
            }
            .listRowBackground(RoundedRectangle(cornerRadius: 14).fill(Theme.row))
          }
          if let card = answer.cards.first(where: { $0.catalogKey == "albert-heijn" }) {
            ShopToggle(shop: store.shop, card: card)
          }
          OfflineFooter().listRowBackground(Color.clear)
        }
      }
    } else if failed {
      VStack(spacing: 8) {
        Text("Not updated").font(.system(size: 15))
        Text("Gather could not reach your group.")
          .font(.system(size: 12)).foregroundStyle(Theme.muted).multilineTextAlignment(.center)
        Button {
          Task { await load() }
        } label: {
          Text("Try again").frame(maxWidth: .infinity, minHeight: Theme.minTarget)
        }
        .buttonStyle(.borderedProminent)
        .tint(Theme.button)
      }
      .padding(.horizontal, 8)
    } else {
      ProgressView().tint(Theme.accent)
    }
  }

  private func load() async {
    failed = false
    if answer == nil, let copy = await store.cached(module) { answer = Self.read(copy) }
    if let fresh = try? await store.fetch(module), let read = Self.read(fresh) {
      answer = read
    } else if answer == nil {
      failed = true
    }
  }

  private static func read(_ snapshot: Snapshot) -> CardsAnswer? {
    try? JSONDecoder().decode(CardsAnswer.self, from: snapshot.data)
  }
}

/// A row: the card's logo tile, the store, the holder.
struct CardRow: View {
  let card: LoyaltyCard
  @ObservedObject var shop: ShopSearch

  var body: some View {
    HStack(spacing: 8) {
      CardTile(card: card)
      VStack(alignment: .leading, spacing: 0) {
        Text(card.storeName).lineLimit(1)
        if shop.state == .found && shop.cardID == card.id {
          Text("Shop nearby").font(.footnote).foregroundStyle(Theme.muted)
        }
        if let holder = card.holder, !holder.isEmpty {
          Text(holder).font(.system(size: 12)).foregroundStyle(Theme.muted).lineLimit(1)
        }
      }
    }
    .frame(minHeight: Theme.minTarget)
  }
}

/// The card's Catalog logo (APP-1273), from the widget extension this app
/// embeds. A card without one keeps its brand colour. Decorative: the row
/// reads the store's name.
struct CardTile: View {
  let card: LoyaltyCard

  var body: some View {
    tile
      .frame(width: 28, height: 28)
      .clipShape(RoundedRectangle(cornerRadius: 9))
      .accessibilityHidden(true)
  }

  @ViewBuilder private var tile: some View {
    if let url = RetailerLogo.url(for: card.catalogKey, embeddedIn: .main),
      let logo = UIImage(contentsOfFile: url.path)
    {
      Image(uiImage: logo).resizable().scaledToFill()
    } else {
      card.brandRGB.map { Color(red: $0.red, green: $0.green, blue: $0.blue) } ?? Theme.teal
    }
  }
}

/// One card at the till: black on white, the code in whole pixels with its
/// quiet zone, the number below it. Without a code, the number alone, large.
struct CardScreen: View {
  let card: LoyaltyCard
  @Environment(\.displayScale) private var scale

  var body: some View {
    GeometryReader { space in
      if let placed = place(in: space.size) {
        ZStack {
          BarcodeCanvas(layout: placed.layout, origin: placed.origin, scale: scale)
            .accessibilityLabel(Text("Code of the \(card.storeName) card"))
          Text(card.spokenNumber)
            .font(.system(size: 13, design: .monospaced))
            .minimumScaleFactor(0.6)
            .lineLimit(1)
            .position(x: space.size.width / 2, y: placed.bottom + 12)
        }
      } else {
        VStack(spacing: 8) {
          Text(card.spokenNumber)
            .font(.system(size: 20, design: .monospaced))
            .multilineTextAlignment(.center)
            .minimumScaleFactor(0.5)
          Text("Have this number typed in at the till.")
            .font(.system(size: 11))
            .foregroundStyle(Color(white: 0.37))
            .multilineTextAlignment(.center)
            .padding(.horizontal, 12)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
      }
    }
    // The corners below are white too: the code may use them.
    .ignoresSafeArea(edges: .bottom)
    .foregroundStyle(Color.black)
    .background(Color.white.ignoresSafeArea())
    // The store names the screen, so the code below keeps the room.
    .navigationTitle(card.storeName)
    // Always-on: watchOS has no brightness API, and while the wrist is down
    // it lowers the display itself. The card keeps drawing at full contrast
    // instead of switching to a dimmed look, so it still scans.
    .environment(\.isLuminanceReduced, false)
  }

  private struct Placed {
    let layout: BarcodeLayout
    /// The code's top left in the canvas's pixels: whole, so every edge is,
    /// as long as the canvas starts on a whole point (safe-area insets are).
    let origin: (x: Int, y: Int)
    /// The code's bottom, in points, for the number under it.
    let bottom: CGFloat
  }

  /// A linear code as wide as the screen and two fifths as tall, a matrix
  /// code as large as the room above the number leaves.
  private func place(in size: CGSize) -> Placed? {
    guard let barcode = card.barcode else { return nil }
    let width = Int(size.width * scale)
    let height = Int(size.height * scale)
    let room = Int(max(0, size.height - 2 * numberRoom) * scale)
    let barHeight = barcode.isMatrix ? nil : Int(Double(height) * 0.4)
    guard let layout = BarcodeLayout.fit(barcode, maxWidth: width, maxHeight: room, barHeight: barHeight)
    else { return nil }
    let x = (width - layout.width) / 2
    let y = (height - layout.height) / 2
    return Placed(layout: layout, origin: (x, y), bottom: CGFloat(y + layout.height) / scale)
  }

  /// The line under the code, in points.
  private let numberRoom: CGFloat = 24
}

/// Draws a layout's rectangles at whole device pixels, so no edge is
/// smoothed. Fills the screen; `origin` places the code in it.
struct BarcodeCanvas: View {
  let layout: BarcodeLayout
  let origin: (x: Int, y: Int)
  let scale: CGFloat

  var body: some View {
    Canvas(rendersAsynchronously: false) { context, _ in
      var dark = Path()
      for rect in layout.rects {
        dark.addRect(
          CGRect(
            x: CGFloat(origin.x + rect.x) / scale, y: CGFloat(origin.y + rect.y) / scale,
            width: CGFloat(rect.width) / scale, height: CGFloat(rect.height) / scale))
      }
      context.fill(dark, with: .color(.black))
    }
  }
}
