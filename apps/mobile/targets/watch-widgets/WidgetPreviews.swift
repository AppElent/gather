#if DEBUG
  import SwiftUI
  import WidgetKit

  // Every widget in every family it ships, with data, empty, out of date and
  // not paired (APP-1102). Rendered for the PR's evidence with Xcode's
  // RenderPreview; the order of the previews is the index it takes.

  // 0
  #Preview("Energy Circular", as: .accessoryCircular) {
    EnergyWidget()
  } timeline: {
    EnergyEntry(date: PreviewData.now, glance: .price(PreviewData.energy))
    EnergyEntry(date: PreviewData.now, glance: .noPrices)
    EnergyEntry(date: PreviewData.now, glance: .stale(fetchedAt: PreviewData.fetched))
    EnergyEntry(date: PreviewData.now, glance: .waiting)
    EnergyEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 1
  #Preview("Energy Rectangular", as: .accessoryRectangular) {
    EnergyWidget()
  } timeline: {
    EnergyEntry(date: PreviewData.now, glance: .price(PreviewData.energy))
    EnergyEntry(date: PreviewData.now, glance: .price(PreviewData.energyDuringBlock))
    EnergyEntry(date: PreviewData.now, glance: .noPrices)
    EnergyEntry(date: PreviewData.now, glance: .stale(fetchedAt: PreviewData.fetched))
    EnergyEntry(date: PreviewData.now, glance: .waiting)
    EnergyEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 2
  #Preview("Energy Inline", as: .accessoryInline) {
    EnergyWidget()
  } timeline: {
    EnergyEntry(date: PreviewData.now, glance: .price(PreviewData.energy))
    EnergyEntry(date: PreviewData.now, glance: .noPrices)
    EnergyEntry(date: PreviewData.now, glance: .stale(fetchedAt: PreviewData.fetched))
    EnergyEntry(date: PreviewData.now, glance: .waiting)
    EnergyEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 3
  #Preview("Energy Corner", as: .accessoryCorner) {
    EnergyWidget()
  } timeline: {
    EnergyEntry(date: PreviewData.now, glance: .price(PreviewData.energy))
    EnergyEntry(date: PreviewData.now, glance: .noPrices)
    EnergyEntry(date: PreviewData.now, glance: .stale(fetchedAt: PreviewData.fetched))
    EnergyEntry(date: PreviewData.now, glance: .waiting)
    EnergyEntry(date: PreviewData.now, glance: .notPaired)
  }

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

  // 7
  #Preview("Groceries Circular", as: .accessoryCircular) {
    GroceriesWidget()
  } timeline: {
    GroceriesEntry(date: PreviewData.now, glance: .ready(PreviewData.groceries))
    GroceriesEntry(date: PreviewData.now, glance: .ready(PreviewData.noGroceries))
    GroceriesEntry(date: PreviewData.now, glance: .waiting)
    GroceriesEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 8
  #Preview("Groceries Rectangular", as: .accessoryRectangular) {
    GroceriesWidget()
  } timeline: {
    GroceriesEntry(date: PreviewData.now, glance: .ready(PreviewData.groceries))
    GroceriesEntry(date: PreviewData.now, glance: .ready(PreviewData.noGroceries))
    GroceriesEntry(date: PreviewData.now, glance: .waiting)
    GroceriesEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 9
  #Preview("Groceries Inline", as: .accessoryInline) {
    GroceriesWidget()
  } timeline: {
    GroceriesEntry(date: PreviewData.now, glance: .ready(PreviewData.groceries))
    GroceriesEntry(date: PreviewData.now, glance: .ready(PreviewData.noGroceries))
    GroceriesEntry(date: PreviewData.now, glance: .waiting)
    GroceriesEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 10
  #Preview("Groceries Corner", as: .accessoryCorner) {
    GroceriesWidget()
  } timeline: {
    GroceriesEntry(date: PreviewData.now, glance: .ready(PreviewData.groceries))
    GroceriesEntry(date: PreviewData.now, glance: .ready(PreviewData.noGroceries))
    GroceriesEntry(date: PreviewData.now, glance: .waiting)
    GroceriesEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 11
  #Preview("Today Circular", as: .accessoryCircular) {
    TodayWidget()
  } timeline: {
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.today))
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.emptyToday))
    TodayEntry(date: PreviewData.now, glance: .waiting)
    TodayEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 12
  #Preview("Today Rectangular", as: .accessoryRectangular) {
    TodayWidget()
  } timeline: {
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.today))
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.emptyToday))
    TodayEntry(date: PreviewData.now, glance: .waiting)
    TodayEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 13
  #Preview("Today Inline", as: .accessoryInline) {
    TodayWidget()
  } timeline: {
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.today))
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.emptyToday))
    TodayEntry(date: PreviewData.now, glance: .waiting)
    TodayEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 14
  #Preview("Next event Circular", as: .accessoryCircular) {
    NextEventWidget()
  } timeline: {
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.today))
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.emptyToday))
    TodayEntry(date: PreviewData.now, glance: .waiting)
    TodayEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 15
  #Preview("Next event Rectangular", as: .accessoryRectangular) {
    NextEventWidget()
  } timeline: {
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.today))
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.emptyToday))
    TodayEntry(date: PreviewData.now, glance: .waiting)
    TodayEntry(date: PreviewData.now, glance: .notPaired)
  }

  // 16
  #Preview("Next event Inline", as: .accessoryInline) {
    NextEventWidget()
  } timeline: {
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.today))
    TodayEntry(date: PreviewData.now, glance: .ready(PreviewData.emptyToday))
    TodayEntry(date: PreviewData.now, glance: .waiting)
    TodayEntry(date: PreviewData.now, glance: .notPaired)
  }

  #Preview("Dinner Rectangular", as: .accessoryRectangular) {
    DinnerWidget()
  } timeline: {
    DinnerEntry(date: PreviewData.now, glance: .ready(PreviewData.dinner))
    DinnerEntry(date: PreviewData.now, glance: .ready(.init(title: nil, tomorrow: nil, weekday: nil, timeZone: nil)))
    DinnerEntry(date: PreviewData.now, glance: .ready(.init(title: "Tacos", tomorrow: nil, weekday: PreviewData.now, timeZone: nil)))
    DinnerEntry(date: PreviewData.now, glance: .waiting)
    DinnerEntry(date: PreviewData.now, glance: .notPaired)
  }

  #Preview("Dinner Inline", as: .accessoryInline) {
    DinnerWidget()
  } timeline: {
    DinnerEntry(date: PreviewData.now, glance: .ready(PreviewData.dinner))
    DinnerEntry(date: PreviewData.now, glance: .ready(.init(title: nil, tomorrow: nil, weekday: nil, timeZone: nil)))
    DinnerEntry(date: PreviewData.now, glance: .ready(.init(title: "Tacos", tomorrow: nil, weekday: PreviewData.now, timeZone: nil)))
    DinnerEntry(date: PreviewData.now, glance: .waiting)
    DinnerEntry(date: PreviewData.now, glance: .notPaired)
  }

  #Preview("Tasks Circular", as: .accessoryCircular, using: SelectTasksIntent()) {
    TasksWidget()
  } timelineProvider: {
    PreviewTasksProvider()
  }

  #Preview("Tasks Rectangular", as: .accessoryRectangular, using: SelectTasksIntent()) {
    TasksWidget()
  } timelineProvider: {
    PreviewTasksProvider()
  }

  #Preview("Tasks Inline", as: .accessoryInline, using: SelectTasksIntent()) {
    TasksWidget()
  } timelineProvider: {
    PreviewTasksProvider()
  }

  #Preview("Tasks Corner", as: .accessoryCorner, using: SelectTasksIntent()) {
    TasksWidget()
  } timelineProvider: {
    PreviewTasksProvider()
  }

  #Preview("Pin Rectangular", as: .accessoryRectangular, using: SelectPinIntent()) {
    PinWidget()
  } timelineProvider: {
    PreviewPinProvider()
  }

  #Preview("Usage Rectangular", as: .accessoryRectangular) {
    UsageWidget()
  } timeline: {
    UsageEntry(date: PreviewData.now, glance: .ready(.measured(PreviewData.usage)))
    UsageEntry(date: PreviewData.now, glance: .ready(.noMeter))
    UsageEntry(date: PreviewData.now, glance: .ready(.noHours(early: true)))
    UsageEntry(date: PreviewData.now, glance: .ready(.stale(PreviewData.fetched)))
    UsageEntry(date: PreviewData.now, glance: .notPaired)
  }

  #Preview("Usage Circular", as: .accessoryCircular) {
    UsageWidget()
  } timeline: {
    UsageEntry(date: PreviewData.now, glance: .ready(.measured(PreviewData.usage)))
    UsageEntry(date: PreviewData.now, glance: .ready(.noMeter))
    UsageEntry(date: PreviewData.now, glance: .ready(.noHours(early: true)))
    UsageEntry(date: PreviewData.now, glance: .ready(.stale(PreviewData.fetched)))
    UsageEntry(date: PreviewData.now, glance: .notPaired)
  }

  #Preview("Usage Inline", as: .accessoryInline) {
    UsageWidget()
  } timeline: {
    UsageEntry(date: PreviewData.now, glance: .ready(.measured(PreviewData.usage)))
    UsageEntry(date: PreviewData.now, glance: .ready(.noMeter))
    UsageEntry(date: PreviewData.now, glance: .ready(.noHours(early: true)))
    UsageEntry(date: PreviewData.now, glance: .ready(.stale(PreviewData.fetched)))
    UsageEntry(date: PreviewData.now, glance: .notPaired)
  }

  #Preview("Usage Corner", as: .accessoryCorner) {
    UsageWidget()
  } timeline: {
    UsageEntry(date: PreviewData.now, glance: .ready(.measured(PreviewData.usage)))
    UsageEntry(date: PreviewData.now, glance: .ready(.noMeter))
    UsageEntry(date: PreviewData.now, glance: .ready(.noHours(early: true)))
    UsageEntry(date: PreviewData.now, glance: .ready(.stale(PreviewData.fetched)))
    UsageEntry(date: PreviewData.now, glance: .notPaired)
  }

  struct PreviewTasksProvider: AppIntentTimelineProvider {
    private var entries: [TodayEntry] {
      let states: [Glance<TodayGlance>] = [.ready(PreviewData.list), .ready(PreviewData.finishedList), .ready(PreviewData.emptyToday), .waiting, .notPaired]
      return states.map { TodayEntry(date: PreviewData.now, glance: $0) }
    }

    func placeholder(in context: Context) -> TodayEntry { entries[0] }
    func snapshot(for configuration: SelectTasksIntent, in context: Context) async -> TodayEntry { entries[0] }
    func timeline(for configuration: SelectTasksIntent, in context: Context) async -> Timeline<TodayEntry> {
      Timeline(entries: entries, policy: .never)
    }
    func recommendations() -> [AppIntentRecommendation<SelectTasksIntent>] { [] }
  }

  struct PreviewPinProvider: AppIntentTimelineProvider {
    private var entries: [PinEntry] {
      let states: [Glance<PinGlance>] = [.ready(PreviewData.pin), .ready(.empty), .ready(.removed), .waiting, .notPaired]
      return states.map { PinEntry(date: PreviewData.now, glance: $0) }
    }

    func placeholder(in context: Context) -> PinEntry { entries[0] }
    func snapshot(for configuration: SelectPinIntent, in context: Context) async -> PinEntry { entries[0] }
    func timeline(for configuration: SelectPinIntent, in context: Context) async -> Timeline<PinEntry> {
      Timeline(entries: entries, policy: .never)
    }
    func recommendations() -> [AppIntentRecommendation<SelectPinIntent>] { [] }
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

  /// Now, with the cheapest block three hours ahead.
  enum PreviewData {
    static let now = Date()
    static let fetched = now.addingTimeInterval(-5 * 3600)

    static let pin = PinGlance.note(.init(id: "pin", title: "Oppas-info", excerpt: "Bedtijd Mila 19:30, Sam 20:00."), total: nil)
    static let dinner = DinnerGlance(title: "Pasta pesto", tomorrow: .init(date: "2026-03-30", title: "Tacos"),
      weekday: nil, timeZone: nil)
    static var finishedList: TodayGlance {
      var day = TodayDay(date: TodayDay.isoDate(now, timeZone: nil))
      day.taskLists = [.init(id: "b", name: "School", open: 0, overdue: 0, first: nil)]
      return TodayGlance(day, at: now, listID: "b")!
    }

    static var list: TodayGlance {
      var day = TodayDay(date: TodayDay.isoDate(now, timeZone: nil))
      day.taskLists = [.init(id: "a", name: "Klusjes", open: 2, overdue: 1, first: "Dakgoot schoonmaken")]
      return TodayGlance(day, at: now, listID: "a")!
    }
    static let usage = EnergyUsageDay(
      until: Calendar.current.date(bySettingHour: 11, minute: 0, second: 0, of: now),
      firstHourEnd: nil, sourceBehind: false, consumptionKwh: 6.4, importKwh: 4.1,
      ownKwh: 2.3, exportKwh: nil, cost: .cents(121), hasGas: false,
      chart: .init(bars: [], hasSolar: true), source: nil, updatedAt: nil)

    static var energy: EnergyMoment {
      let hour = Calendar.current.dateInterval(of: .hour, for: now)?.start ?? now
      let prices = [0.29, 0.27, 0.24, 0.20, 0.17, 0.16, 0.18, 0.27]
      let bars = prices.enumerated().map { index, price in
        EnergyMoment.Bar(
          start: hour.addingTimeInterval(Double(index) * 3600), price: price, cheapest: (3...5).contains(index),
          current: index == 0)
      }
      let block = DateInterval(start: hour.addingTimeInterval(3 * 3600), duration: 3 * 3600)
      return EnergyMoment(
        hourStart: hour, price: 0.29, judgement: .expensive, bars: bars, low: 0.16, high: 0.38, block: block,
        blockPrice: 0.17, inline: .cheapestAt(block.start))
    }

    /// Inside the cheapest block, running past midnight: the hour now is filled
    /// and still ticked, and tomorrow's bars start after a gap.
    static var energyDuringBlock: EnergyMoment {
      let hour = Calendar.current.dateInterval(of: .hour, for: now)?.start ?? now
      let prices = [0.18, 0.19, 0.24, 0.31, 0.29, 0.26, 0.24, 0.22]
      let bars = prices.enumerated().map { index, price in
        EnergyMoment.Bar(
          start: hour.addingTimeInterval(Double(index) * 3600), price: price, cheapest: index < 2,
          current: index == 0, newDay: index == 3)
      }
      let block = DateInterval(start: hour.addingTimeInterval(-3600), duration: 3 * 3600)
      return EnergyMoment(
        hourStart: hour, price: 0.18, judgement: .cheap, bars: bars, low: 0.16, high: 0.38, block: block,
        blockPrice: 0.18, inline: .cheapUntil(block.end))
    }

    static let card = LoyaltyCard(
      id: "c1", storeName: "Albert Heijn", catalogKey: "albert-heijn", cardName: "Bonuskaart",
      brandColor: "#00A0E2", holder: "J. Jansen", number: "2620000000001", format: "EAN_13", barcode: nil)
    /// A custom store: no logo, no card name.
    static let customCard = LoyaltyCard(
      id: "c2", storeName: "Bakker Jan", brandColor: "#8A5A2B", holder: "J. Jansen", number: "1234",
      format: "CODE_128", barcode: nil)

    static let groceries = GroceriesGlance(
      GroceryAnswer(
        version: 1, list: .init(id: "l", name: "Albert Heijn"),
        sections: [
          .init(aisle: "produce", items: ["Bananen", "Spinazie", "Melk", "Yoghurt", "Kaas"].map { GroceryItem(id: $0, title: $0) })
        ], checked: []))
    static let noGroceries = GroceriesGlance(GroceryAnswer(version: 1, list: nil, sections: [], checked: []))

    private static var date: String { TodayDay.isoDate(now, timeZone: nil) }
    private static var minute: Int { Calendar.current.component(.hour, from: now) * 60 + 60 }

    static var today: TodayGlance {
      TodayGlance(
        TodayDay(
          date: date, timeZone: TimeZone.current.identifier,
          events: [
            .init(
              id: "e1", title: "Tandarts Mila", allDay: false, startMinutes: minute, endMinutes: minute + 30,
              calendarName: "Gezin")
          ],
          tasks: [
            .init(id: "t1", title: "Vuilnis buiten zetten", listName: "Klusjes", dueDate: nil, overdue: true, repeats: true),
            .init(id: "t2", title: "Paspoort ophalen", listName: "Klusjes", dueDate: nil, overdue: false, repeats: false),
          ],
          meals: [.init(id: "m1", slot: "dinner", title: "Pasta pesto")]), at: now)!
    }

    static var emptyToday: TodayGlance {
      TodayGlance(
        TodayDay(
          date: date, timeZone: TimeZone.current.identifier,
          tomorrow: .init(id: "e9", title: "Zwemles Mila", allDay: false, startMinutes: 540)), at: now)!
    }
  }
#endif
