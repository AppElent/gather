import Foundation
import XCTest

@testable import GatherWatchCore

/// The widgets' timelines (APP-1102, `designs/watch/widgets_final.md`): what
/// each shows at a moment, and when it changes without the network.
final class WidgetTimelineTests: XCTestCase {
  // MARK: Electricity price

  /// 23 Nov 2026 00:00 in Amsterdam (UTC+1), in milliseconds.
  private let midnight = 1_795_388_400_000.0
  private let hourMs = 3_600_000.0

  private func at(_ hour: Double) -> Date { Date(timeIntervalSince1970: (midnight + hour * hourMs) / 1000) }

  /// Cheap 13:00–16:00, dear 18:00–20:00; tomorrow cheapest 03:00–06:00.
  private func answer(tomorrow: Bool = true) throws -> EnergyAnswer {
    func day(_ name: String, offset: Double, price: (Int) -> Double, cheapest: (Double, Double)) -> String {
      let hours = (0..<24).map { hour -> String in
        let value = price(hour)
        let judgement = value < 0.18 ? "cheap" : value > 0.22 ? "expensive" : "average"
        return #"{"start":\#(midnight + (offset + Double(hour)) * hourMs),"price":\#(value),"judgement":"\#(judgement)"}"#
      }
      let block = #"{"start":\#(midnight + (offset + cheapest.0) * hourMs),"end":\#(midnight + (offset + cheapest.1) * hourMs)}"#
      return #"{"day":"\#(name)","average":0.2,"cheapest":\#(block),"hours":[\#(hours.joined(separator: ","))]}"#
    }
    let today = day(
      "2026-11-23", offset: 0, price: { $0 >= 13 && $0 < 16 ? 0.1 : $0 >= 18 && $0 < 20 ? 0.4 : 0.2 },
      cheapest: (13, 16))
    let next = day("2026-11-24", offset: 24, price: { $0 >= 3 && $0 < 6 ? 0.05 : 0.25 }, cheapest: (3, 6))
    let json = #"{"version":1,"address":true,"basis":"allIn","today":\#(today),"tomorrow":\#(tomorrow ? next : "null")}"#
    return try JSONDecoder().decode(EnergyAnswer.self, from: Data(json.utf8))
  }

  private func moment(_ glance: EnergyGlance, file: StaticString = #filePath, line: UInt = #line) -> EnergyMoment? {
    guard case .price(let moment) = glance else {
      XCTFail("expected a price, got \(glance)", file: file, line: line)
      return nil
    }
    return moment
  }

  func testBeforeTheCheapestBlock() throws {
    let glance = EnergyGlance.at(at(10.5), answer: try answer(), fetchedAt: at(8), paired: true)
    let now = try XCTUnwrap(moment(glance))
    XCTAssertEqual(now.hourStart, at(10))
    XCTAssertEqual(now.cents, 20)
    XCTAssertEqual(now.judgement, .average)
    XCTAssertEqual(now.inline, .cheapestAt(at(13)))
    XCTAssertEqual(now.block, DateInterval(start: at(13), end: at(16)))
    XCTAssertEqual(now.low, 0.1)
    XCTAssertEqual(now.high, 0.4)
    // Eight bars from now: 10–17, the block's three filled, the first outlined.
    XCTAssertEqual(now.bars.map(\.start), (10..<18).map { at(Double($0)) })
    XCTAssertEqual(now.bars.map(\.cheapest), [false, false, false, true, true, true, false, false])
    XCTAssertEqual(now.bars.map(\.current), [true] + Array(repeating: false, count: 7))
  }

  func testDuringTheCheapestBlock() throws {
    let during = try XCTUnwrap(moment(EnergyGlance.at(at(14), answer: try answer(), fetchedAt: nil, paired: true)))
    XCTAssertEqual(during.inline, .cheapUntil(at(16)))
    XCTAssertEqual(during.judgement, .cheap)
  }

  func testAfterTodaysBlockItNamesTomorrows() throws {
    let evening = try XCTUnwrap(moment(EnergyGlance.at(at(18), answer: try answer(), fetchedAt: nil, paired: true)))
    XCTAssertEqual(evening.judgement, .expensive)
    XCTAssertEqual(evening.inline, .cheapestAt(at(27)))
    XCTAssertEqual(evening.block, DateInterval(start: at(27), end: at(30)))
    // Bars run on into tomorrow, and its block is filled too.
    XCTAssertEqual(evening.bars.count, 8)

    let unknown = try XCTUnwrap(
      moment(EnergyGlance.at(at(18), answer: try answer(tomorrow: false), fetchedAt: nil, paired: true)))
    XCTAssertEqual(unknown.inline, .none)
    XCTAssertNil(unknown.block)
    XCTAssertNil(unknown.blockCents)
    XCTAssertEqual(unknown.bars.count, 6)
  }

  /// APP-1315: the number "Nu" shows is the first bar's price, and that bar is
  /// the hour now, on either side of each hour and of midnight.
  func testThePriceNowIsTheFirstBar() throws {
    let times = [0, 0.01, 0.99, 1, 10.5, 12.999, 13, 15.99, 16, 23, 23.999, 24, 24.001, 30.5, 47.99]
    for time in times {
      let now = try XCTUnwrap(moment(EnergyGlance.at(at(time), answer: try answer(), fetchedAt: nil, paired: true)))
      let first = try XCTUnwrap(now.bars.first, "at \(time)")
      XCTAssertEqual(first.price, now.price, "at \(time)")
      XCTAssertEqual(first.start, now.hourStart, "at \(time)")
      XCTAssertEqual(first.start, at(time.rounded(.down)), "at \(time)")
      XCTAssertEqual(now.bars.map(\.current), [true] + Array(repeating: false, count: now.bars.count - 1), "at \(time)")
    }
    let late = try XCTUnwrap(moment(EnergyGlance.at(at(23.999), answer: try answer(), fetchedAt: nil, paired: true)))
    let past = try XCTUnwrap(moment(EnergyGlance.at(at(24), answer: try answer(), fetchedAt: nil, paired: true)))
    XCTAssertEqual(late.cents, 20)
    XCTAssertEqual(past.cents, 25)
  }

  /// APP-1315: inside the cheapest block the hour now is filled and still the
  /// current bar, so the widget keeps marking it.
  func testTheHourNowStaysMarkedInsideTheBlock() throws {
    let during = try XCTUnwrap(moment(EnergyGlance.at(at(14), answer: try answer(), fetchedAt: nil, paired: true)))
    XCTAssertEqual(during.bars.map(\.cheapest), [true, true, false, false, false, false, false, false])
    XCTAssertEqual(during.bars.map(\.current), [true] + Array(repeating: false, count: 7))
  }

  /// APP-1445: the bars scale from zero to the dearest of the eight shown, also
  /// when they run into tomorrow. APP-1315: the first of tomorrow's hours starts a new day.
  func testBarsScaleOverTheHoursShownAcrossMidnight() throws {
    let evening = try XCTUnwrap(moment(EnergyGlance.at(at(20), answer: try answer(), fetchedAt: nil, paired: true)))
    XCTAssertEqual(evening.bars.map(\.price), [0.2, 0.2, 0.2, 0.2, 0.25, 0.25, 0.25, 0.05])
    assertHeights(evening, [19.2, 19.2, 19.2, 19.2, 24, 24, 24, 4.8])
    // The gauge still spans today.
    XCTAssertEqual(evening.low, 0.1)
    XCTAssertEqual(evening.high, 0.4)
    XCTAssertEqual(evening.bars.map(\.newDay), [false, false, false, false, true, false, false, false])

    let morning = try XCTUnwrap(moment(EnergyGlance.at(at(10.5), answer: try answer(), fetchedAt: nil, paired: true)))
    assertHeights(morning, [24, 24, 24, 12, 12, 12, 24, 24])
    XCTAssertEqual(morning.bars.map(\.newDay), Array(repeating: false, count: 8))
    // Tomorrow's first hour as the hour now is no gap: nothing is before it.
    let midnight = try XCTUnwrap(moment(EnergyGlance.at(at(24), answer: try answer(), fetchedAt: nil, paired: true)))
    XCTAssertEqual(midnight.bars.map(\.newDay), Array(repeating: false, count: 8))
  }

  /// The widget's bar heights on its 24 pt chart.
  private func assertHeights(
    _ moment: EnergyMoment, _ expected: [Double], file: StaticString = #filePath, line: UInt = #line
  ) {
    let heights = moment.bars.map { moment.barHeight($0, in: 24) }
    XCTAssertEqual(heights.count, expected.count, file: file, line: line)
    for (height, value) in zip(heights, expected) {
      XCTAssertEqual(height, value, accuracy: 0.0001, file: file, line: line)
    }
  }

  private func moment(prices: [Double]) -> EnergyMoment {
    let bars = prices.enumerated().map { index, price in
      EnergyMoment.Bar(start: at(Double(index)), price: price, cheapest: false, current: index == 0)
    }
    return EnergyMoment(
      hourStart: at(0), price: prices[0], judgement: .average, bars: bars, low: prices.min()!, high: prices.max()!,
      block: nil, inline: .none)
  }

  /// APP-1445: 30.6 against 39.2 ct is 22% cheaper, and looks it.
  func testANearlyFlatDayLooksNearlyFlat() {
    let flat = moment(prices: [0.392, 0.306, 0.35, 0.35, 0.35, 0.35, 0.35, 0.196])
    XCTAssertEqual(flat.barHeight(flat.bars[1], in: 24) / flat.barHeight(flat.bars[0], in: 24), 0.78, accuracy: 0.005)
    XCTAssertEqual(flat.barHeight(flat.bars[7], in: 24), 12, accuracy: 0.0001)
    assertHeights(moment(prices: Array(repeating: 0.3, count: 8)), Array(repeating: 24, count: 8))
  }

  /// APP-1445: a price at or below zero keeps the smallest bar and leaves the
  /// others on their scale from zero.
  func testPricesAtOrBelowZeroKeepTheSmallestBar() {
    assertHeights(moment(prices: [0.2, 0.1, 0, -0.04, -0.4, 0.001, 0.1, 0.2]), [24, 12, 2, 2, 2, 2, 12, 24])
    assertHeights(moment(prices: [-0.1, -0.05, 0, -0.2, -0.1, -0.1, -0.1, -0.1]), Array(repeating: 2, count: 8))
  }

  /// APP-1315: the block's price is the rounded mean of its hours: today's
  /// block before and during it, tomorrow's once today's is over.
  func testTheBlocksPrice() throws {
    let before = try XCTUnwrap(moment(EnergyGlance.at(at(10.5), answer: try answer(), fetchedAt: nil, paired: true)))
    let during = try XCTUnwrap(moment(EnergyGlance.at(at(15), answer: try answer(), fetchedAt: nil, paired: true)))
    let evening = try XCTUnwrap(moment(EnergyGlance.at(at(18), answer: try answer(), fetchedAt: nil, paired: true)))
    XCTAssertEqual(before.blockCents, 10)
    XCTAssertEqual(during.blockCents, 10)
    XCTAssertEqual(during.inline, .cheapUntil(at(16)))
    XCTAssertEqual(evening.blockCents, 5)
  }

  func testEmptyStaleAndNotPaired() throws {
    let fetched = at(8)
    XCTAssertEqual(EnergyGlance.at(at(10), answer: try answer(), fetchedAt: fetched, paired: false), .notPaired)
    XCTAssertEqual(EnergyGlance.at(at(10), answer: nil, fetchedAt: nil, paired: true), .waiting)
    XCTAssertEqual(
      EnergyGlance.at(at(10), answer: EnergyAnswer(address: false, today: nil, tomorrow: nil), fetchedAt: fetched, paired: true),
      .noPrices)
    XCTAssertEqual(
      EnergyGlance.at(at(10), answer: EnergyAnswer(address: true, today: nil, tomorrow: nil), fetchedAt: fetched, paired: true),
      .noPrices)
    // Past the last hour the copy holds: stale, with when it was fetched.
    XCTAssertEqual(
      EnergyGlance.at(at(24.5), answer: try answer(tomorrow: false), fetchedAt: fetched, paired: true),
      .stale(fetchedAt: fetched))
  }

  func testTheTimelineHasAnEntryPerHourAndGoesStaleAtTheEnd() throws {
    let dates = EnergyGlance.timeline(from: at(10.5), answer: try answer())
    XCTAssertEqual(dates.first, at(10.5))
    XCTAssertEqual(dates[1], at(11))
    XCTAssertEqual(dates.last, at(48))
    XCTAssertEqual(dates.count, 1 + 37 + 1)
    XCTAssertEqual(EnergyGlance.timeline(from: at(10.5), answer: nil), [at(10.5)])
  }

  /// APP-1450: the Smart Stack's clues run from an hour before each block to its end.
  func testTheSmartStackCluesCoverEachBlockAndTheHourBefore() throws {
    let today = DateInterval(start: at(12), end: at(16))
    let tomorrow = DateInterval(start: at(26), end: at(30))
    func clues(_ hour: Double, _ answer: EnergyAnswer) -> [DateInterval] {
      EnergyGlance.relevantIntervals(from: at(hour), answer: answer, paired: true)
    }
    XCTAssertEqual(clues(10.5, try answer()), [today, tomorrow])
    // Under way it keeps its whole interval; at its end it goes.
    XCTAssertEqual(clues(15.99, try answer()), [today, tomorrow])
    XCTAssertEqual(clues(16, try answer()), [tomorrow])
    XCTAssertEqual(clues(30, try answer()), [])
    // Only today known.
    XCTAssertEqual(clues(10.5, try answer(tomorrow: false)), [today])
    XCTAssertEqual(clues(16, try answer(tomorrow: false)), [])
  }

  func testNoSmartStackClues() throws {
    func clues(_ answer: EnergyAnswer?, paired: Bool = true) -> [DateInterval] {
      EnergyGlance.relevantIntervals(from: at(10), answer: answer, paired: paired)
    }
    let known = try answer()
    XCTAssertEqual(clues(known, paired: false), [])
    XCTAssertEqual(clues(nil), [])
    XCTAssertEqual(clues(EnergyAnswer(address: false, today: known.today, tomorrow: known.tomorrow)), [])
    XCTAssertEqual(clues(EnergyAnswer(address: true, today: nil, tomorrow: nil)), [])
    // Prices, but no cheapest block.
    let flat = EnergyAnswer.Day(day: "2026-11-23", average: 0.2, cheapest: nil, hours: known.today?.hours ?? [])
    XCTAssertEqual(clues(EnergyAnswer(address: true, today: flat, tomorrow: nil)), [])
  }

  // MARK: Today, next appointment, dinner, tasks

  private func day(date: String = "2026-11-23") throws -> TodayDay {
    let json = """
      {
        "version": 1, "date": "\(date)", "timeZone": "Europe/Amsterdam",
        "events": [
          { "id": "e1", "title": "Koningsdag", "allDay": true },
          { "id": "e2", "title": "Tandarts Mila", "allDay": false, "startMinutes": 870, "endMinutes": 900,
            "calendarName": "Gezin" },
          { "id": "e3", "title": "Ouderavond", "allDay": false, "startMinutes": 1170, "endMinutes": 1260 }
        ],
        "tasks": [
          { "id": "t1", "title": "Vuilnis buiten zetten", "listName": "Klusjes", "dueDate": "2026-11-22",
            "overdue": true, "repeats": true },
          { "id": "t2", "title": "Paspoort", "listName": "Klusjes", "dueDate": "2026-11-23",
            "overdue": false, "repeats": false }
        ],
        "meals": [
          { "id": "m0", "slot": "lunch", "title": "Soep" },
          { "id": "m1", "slot": "dinner", "title": "Pasta pesto" }
        ],
        "tomorrow": { "id": "e4", "title": "Zwemles Mila", "allDay": false, "startMinutes": 540 }
      }
      """
    return try JSONDecoder().decode(TodayDay.self, from: Data(json.utf8))
  }

  func testTodayCountsWhatIsLeft() throws {
    let morning = try XCTUnwrap(TodayGlance(try day(), at: at(9)))
    XCTAssertEqual(morning.eventsLeft, 2)
    XCTAssertEqual(morning.tasks, 2)
    XCTAssertEqual(morning.overdue, 1)
    XCTAssertEqual(morning.left, 4)
    XCTAssertEqual(morning.firstTask, "Vuilnis buiten zetten")
    XCTAssertEqual(morning.dinner, "Pasta pesto")
    XCTAssertEqual(morning.next, .timed(title: "Tandarts Mila", startMinutes: 870, endMinutes: 900, calendar: "Gezin"))

    // Under way still counts; once over, the next one is up.
    let during = try XCTUnwrap(TodayGlance(try day(), at: at(14.75)))
    XCTAssertEqual(during.eventsLeft, 2)
    let after = try XCTUnwrap(TodayGlance(try day(), at: at(15)))
    XCTAssertEqual(after.eventsLeft, 1)
    XCTAssertEqual(after.next, .timed(title: "Ouderavond", startMinutes: 1170, endMinutes: 1260, calendar: nil))

    // After the last: the all-day one.
    let late = try XCTUnwrap(TodayGlance(try day(), at: at(21.5)))
    XCTAssertEqual(late.next, .allDay(title: "Koningsdag", calendar: nil))
  }

  func testTomorrowsFirstWhenTodayHasNone() throws {
    let empty = TodayDay(
      date: "2026-11-23", timeZone: "Europe/Amsterdam",
      tomorrow: TodayDay.Event(id: "e4", title: "Zwemles Mila", allDay: false, startMinutes: 540))
    let glance = try XCTUnwrap(TodayGlance(empty, at: at(9)))
    XCTAssertEqual(glance.left, 0)
    XCTAssertNil(glance.dinner)
    XCTAssertEqual(glance.next, .tomorrow(title: "Zwemles Mila", startMinutes: 540, allDay: false))
  }

  func testACopyOfAnotherDayIsNotShown() throws {
    XCTAssertNil(TodayGlance(try day(date: "2026-11-22"), at: at(9)))
    XCTAssertEqual(TodayGlance.timeline(from: at(9), day: try day(date: "2026-11-22")), [at(9)])
  }

  func testTheTodayTimelineChangesAtEachStartEndAndMidnight() throws {
    let dates = TodayGlance.timeline(from: at(14.75), day: try day())
    // Then 09:00 tomorrow: tomorrow's first appointment has no end.
    XCTAssertEqual(dates, [at(14.75), at(15), at(19.5), at(21), at(24), at(33)])
  }

  func testTheNextWidgetKeepsTomorrowsFirstAfterMidnight() throws {
    let copy = try day()
    // Before midnight it is "tomorrow", after it today's own, until it starts.
    XCTAssertNil(TodayGlance.nextAfterMidnight(copy, at: at(23)))
    XCTAssertEqual(
      TodayGlance.nextAfterMidnight(copy, at: at(24)),
      .timed(title: "Zwemles Mila", startMinutes: 540, endMinutes: nil, calendar: nil))
    XCTAssertNil(TodayGlance.nextAfterMidnight(copy, at: at(33)))
    XCTAssertNil(TodayGlance(copy, at: at(24)))
    // From after midnight, the timeline still moves at 09:00.
    XCTAssertEqual(TodayGlance.timeline(from: at(25), day: copy), [at(25), at(33)])

    let allDay = TodayDay(
      date: "2026-11-23", timeZone: "Europe/Amsterdam",
      tomorrow: TodayDay.Event(id: "e5", title: "Sinterklaas", allDay: true))
    XCTAssertEqual(TodayGlance.nextAfterMidnight(allDay, at: at(30)), .allDay(title: "Sinterklaas", calendar: nil))
    XCTAssertNil(TodayGlance.nextAfterMidnight(allDay, at: at(48)))
  }

  func testTodayEntriesCarryTheFirstAppointmentForTheNextWidget() throws {
    let entries = TodayGlance.entries(from: at(23), day: try day(), paired: true)
    XCTAssertEqual(entries.map(\.date), [at(23), at(24), at(33)])
    XCTAssertEqual(entries[0].carried, nil)
    XCTAssertNotNil(TodayGlance(try day(), at: at(23)))
    // Midnight: the copy is stale, the Next widget keeps 09:00's swim lesson.
    XCTAssertEqual(entries[1].glance, .waiting)
    XCTAssertEqual(entries[1].carried, .timed(title: "Zwemles Mila", startMinutes: 540, endMinutes: nil, calendar: nil))
    XCTAssertEqual(entries[2].carried, nil)
    // Not paired: nothing of the Group, carried or not.
    let unpaired = TodayGlance.entries(from: at(23), day: try day(), paired: false)
    XCTAssertEqual(unpaired.map(\.glance), [.notPaired, .notPaired, .notPaired])
    XCTAssertEqual(unpaired.compactMap(\.carried), [])
  }

  /// The day with "Paspoort" due at 16:30 and a timed task already overdue.
  private func timedDay() throws -> TodayDay {
    var copy = try day()
    copy = TodayDay(
      date: copy.date, timeZone: copy.timeZone, events: copy.events,
      tasks: [
        copy.tasks[0],
        TodayDay.Task(
          id: "t2", title: "Paspoort", listName: "Klusjes", dueDate: "2026-11-23", dueTime: "16:30", overdue: false,
          repeats: false),
        TodayDay.Task(
          id: "t3", title: "Bellen", listName: "Thuis", dueDate: "2026-11-23", dueTime: "08:00", overdue: true,
          repeats: false),
      ],
      meals: copy.meals, tomorrow: copy.tomorrow)
    copy.taskLists = [
      .init(id: "a", name: "Klusjes", open: 2, overdue: 1, first: "Vuilnis buiten zetten"),
      .init(id: "b", name: "Thuis", open: 1, overdue: 1, first: "Bellen"),
    ]
    return copy
  }

  func testATimedTaskTurnsOverdueAtItsMinuteWithoutAFetch() throws {
    let copy = try timedDay()
    XCTAssertEqual(TodayGlance(copy, at: at(16.5))?.overdue, 2)
    XCTAssertEqual(TodayGlance(copy, at: at(16.5 + 1.0 / 60))?.overdue, 3)
    XCTAssertEqual(TodayGlance(copy, at: at(16.5), listID: "a")?.overdue, 1)
    XCTAssertEqual(TodayGlance(copy, at: at(16.5 + 1.0 / 60), listID: "a")?.overdue, 2)
    // The server already counted the one it sent as overdue.
    XCTAssertEqual(TodayGlance(copy, at: at(17), listID: "b")?.overdue, 1)
  }

  func testTheTodayTimelineChangesTheMinuteAfterATaskFallsDue() throws {
    let dates = TodayGlance.timeline(from: at(14.75), day: try timedDay())
    XCTAssertEqual(dates, [at(14.75), at(15), at(16.5 + 1.0 / 60), at(19.5), at(21), at(24), at(33)])
    let entries = TodayGlance.entries(from: at(14.75), day: try timedDay(), paired: true)
    guard case .ready(let before) = entries[1].glance, case .ready(let after) = entries[2].glance else {
      return XCTFail("expected glances")
    }
    XCTAssertEqual([before.overdue, after.overdue], [2, 3])
  }

  func testAListNameTwoListsShareKeepsTheServersCount() throws {
    var copy = try timedDay()
    copy.taskLists = [
      .init(id: "a", name: "Klusjes", open: 2, overdue: 1, first: nil),
      .init(id: "c", name: "Klusjes", open: 0, overdue: 0, first: nil),
    ]
    XCTAssertEqual(TodayGlance(copy, at: at(17), listID: "a")?.overdue, 1)
  }

  func testAMidnightAppointmentAddsNoSecondMidnight() throws {
    let copy = TodayDay(
      date: "2026-11-23", timeZone: "Europe/Amsterdam",
      tomorrow: TodayDay.Event(id: "e", title: "Nachtdienst", allDay: false, startMinutes: 0))
    XCTAssertEqual(TodayGlance.timeline(from: at(23), day: copy), [at(23), at(24)])
  }

  func testAnAppointmentInTheRepeatedHourStaysEnded() throws {
    // 25 October 2026: 02:00–03:00 happens twice in Amsterdam.
    let copy = TodayDay(
      date: "2026-10-25", timeZone: "Europe/Amsterdam",
      events: [TodayDay.Event(id: "e", title: "Afspraak", allDay: false, startMinutes: 130, endMinutes: 150)])
    let firstHalfPast = try XCTUnwrap(TodayGlance.moment("2026-10-25", minutes: 150, timeZone: "Europe/Amsterdam"))
    let secondQuarterPast = firstHalfPast.addingTimeInterval(45 * 60)
    XCTAssertEqual(TodayGlance(copy, at: secondQuarterPast)?.eventsLeft, 0)
  }

  func testTimesAreWallClockOnDaylightSavingDays() throws {
    var amsterdam = Calendar(identifier: .gregorian)
    amsterdam.timeZone = TimeZone(identifier: "Europe/Amsterdam")!
    func clock(_ date: Date) -> [Int] {
      let parts = amsterdam.dateComponents([.day, .hour, .minute], from: date)
      return [parts.day!, parts.hour!, parts.minute!]
    }
    for date in ["2026-03-29", "2026-10-25"] {
      let copy = TodayDay(
        date: date, timeZone: "Europe/Amsterdam",
        events: [TodayDay.Event(id: "e", title: "Afspraak", allDay: false, startMinutes: 540, endMinutes: 600)])
      let start = try XCTUnwrap(TodayGlance.moment(date, minutes: 0, timeZone: "Europe/Amsterdam"))
      let dates = TodayGlance.timeline(from: start, day: copy)
      let day = Int(date.suffix(2))!
      XCTAssertEqual(dates.dropFirst().map(clock), [[day, 9, 0], [day, 10, 0], [day + 1, 0, 0]], date)
    }
  }

  // MARK: Groceries and cards

  func testGroceriesCountAndFirstItems() throws {
    let item = { (title: String) in GroceryItem(id: title, title: title) }
    let answer = GroceryAnswer(
      version: 1, list: .init(id: "l1", name: "Albert Heijn"),
      sections: [
        .init(aisle: "dairy", items: [item("Melk"), item("Eieren")]),
        .init(aisle: "bakery", items: [item("Brood"), item("Croissants")]),
      ],
      checked: [item("Kaas")])
    let glance = GroceriesGlance(answer)
    XCTAssertEqual(glance.count, 4)
    XCTAssertEqual(glance.first, ["Melk", "Eieren", "Brood"])
    XCTAssertEqual(glance.listName, "Albert Heijn")
    XCTAssertEqual(GroceriesGlance(GroceryAnswer(version: 1, list: nil, sections: [], checked: [])).count, 0)
  }

  func testTheChosenCard() {
    let card = LoyaltyCard(id: "c1", storeName: "Albert Heijn", number: "2620", format: "EAN_13", barcode: nil)
    let cards = CardsAnswer(version: 1, cards: [card])
    XCTAssertEqual(CardGlance(cards, chosen: "c1"), .card(card))
    XCTAssertEqual(CardGlance(cards, chosen: "gone"), .gone)
    XCTAssertEqual(CardGlance(cards, chosen: nil), .notChosen)
    XCTAssertEqual(CardGlance(CardsAnswer(version: 1, cards: []), chosen: "c1"), .noCards)
    XCTAssertEqual(CardGlance.initials("Albert Heijn"), "AH")
    XCTAssertEqual(CardGlance.initials("Air Miles"), "AM")
    XCTAssertEqual(CardGlance.initials("GAMMA"), "GA")
  }
}
