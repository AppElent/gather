import Foundation
import XCTest

@testable import GatherWatchCore

/// The watch's Energy screen (APP-1192, `designs/watch/W1192_final.md`): the
/// price now, today's bars, the cheapest block, tomorrow, and the empty and
/// stale states, from the App Group copy the widget reads.
final class EnergyScreenTests: XCTestCase {
  /// 23 Nov 2026 00:00 in Amsterdam (UTC+1), in milliseconds.
  private let midnight = 1_795_388_400_000.0
  private let hourMs = 3_600_000.0

  private func at(_ hour: Double) -> Date { Date(timeIntervalSince1970: (midnight + hour * hourMs) / 1000) }

  private func day(_ name: String, offset: Double, price: (Int) -> Double, cheapest: (Double, Double)?) -> String {
    let hours = (0..<24).map { hour -> String in
      let value = price(hour)
      let judgement = value < 0.18 ? "cheap" : value > 0.22 ? "expensive" : "average"
      return #"{"start":\#(midnight + (offset + Double(hour)) * hourMs),"price":\#(value),"judgement":"\#(judgement)"}"#
    }
    let block = cheapest.map {
      #"{"start":\#(midnight + (offset + $0.0) * hourMs),"end":\#(midnight + (offset + $0.1) * hourMs)}"#
    }
    return #"{"day":"\#(name)","average":0.2,"cheapest":\#(block ?? "null"),"hours":[\#(hours.joined(separator: ","))]}"#
  }

  /// Today: cheapest 13:00–16:00 at 0.10, 0.12 and 0.14; dearest 18:00 at
  /// 0.40. Tomorrow, when known: cheapest 03:00–06:00 at 0.05.
  private func copy(
    tomorrow: Bool = true, basis: String = "allIn", today todayPrice: ((Int) -> Double)? = nil,
    fetchedAt: Date? = nil
  ) throws -> EnergyCopy {
    let price =
      todayPrice ?? { hour in
        switch hour {
        case 13: 0.1
        case 14: 0.12
        case 15: 0.14
        case 18: 0.4
        case 19: 0.3
        default: 0.2
        }
      }
    let today = day("2026-11-23", offset: 0, price: price, cheapest: (13, 16))
    let next = day("2026-11-24", offset: 24, price: { $0 >= 3 && $0 < 6 ? 0.05 : 0.25 }, cheapest: (3, 6))
    let json =
      #"{"version":1,"address":true,"basis":"\#(basis)","today":\#(today),"tomorrow":\#(tomorrow ? next : "null")}"#
    let answer = try JSONDecoder().decode(EnergyAnswer.self, from: Data(json.utf8))
    return EnergyCopy(answer: answer, fetchedAt: fetchedAt ?? at(8))
  }

  private func prices(_ screen: EnergyScreen, file: StaticString = #filePath, line: UInt = #line) -> EnergyPrices? {
    guard case .prices(let prices) = screen else {
      XCTFail("expected prices, got \(screen)", file: file, line: line)
      return nil
    }
    return prices
  }

  // MARK: Price now

  func testThePriceNowIsTheHourNow() throws {
    let now = try XCTUnwrap(prices(EnergyScreen.at(at(11.3), copy: try copy())))
    XCTAssertEqual(now.hour, DateInterval(start: at(11), end: at(12)))
    XCTAssertEqual(now.cents, 20)
    XCTAssertEqual(now.judgement, .average)
    XCTAssertEqual(now.basis, .allIn)
    XCTAssertEqual(now.fetchedAt, at(8))
    XCTAssertNil(now.negativeUntil)
  }

  // MARK: Bars

  func testTodaysBarsDimThePastOutlineNowAndFillTheBlock() throws {
    let today = try XCTUnwrap(prices(EnergyScreen.at(at(11.3), copy: try copy()))).today
    XCTAssertEqual(today.bars.count, 24)
    XCTAssertEqual(today.bars.map(\.start), (0..<24).map { at(Double($0)) })
    let kinds = today.bars.map(\.kind)
    XCTAssertEqual(Array(kinds[0..<11]), Array(repeating: .past, count: 11))
    XCTAssertEqual(today.bars.indices.filter { today.bars[$0].current }, [11])
    XCTAssertEqual(kinds[11], .other)
    XCTAssertEqual(kinds[12], .other)
    XCTAssertEqual(Array(kinds[13..<16]), [.cheapest, .cheapest, .cheapest])
    XCTAssertEqual(Array(kinds[16...]), Array(repeating: .other, count: 8))
    XCTAssertEqual(today.high, 0.4)
    XCTAssertEqual(today.low, 0)
    XCTAssertEqual(today.dearest?.start, at(18))
    XCTAssertEqual(today.dearest?.price, 0.4)
  }

  func testTheHourNowKeepsItsOutlineInsideTheFilledBlockAndPastBlockHoursDim() throws {
    let bars = try XCTUnwrap(prices(EnergyScreen.at(at(14.5), copy: try copy()))).today.bars
    XCTAssertEqual(bars[13..<16].map(\.kind), [.past, .cheapest, .cheapest])
    // The hour now is both in the block, so filled, and current, so outlined.
    XCTAssertEqual(bars[13..<16].map(\.current), [false, true, false])
  }

  // MARK: Cheapest block

  func testTodaysBlockIsComingWithTheAverageOfItsHours() throws {
    let line = try XCTUnwrap(prices(EnergyScreen.at(at(11.3), copy: try copy()))?.block)
    XCTAssertEqual(line.title, .today)
    XCTAssertEqual(line.block.interval, DateInterval(start: at(13), end: at(16)))
    XCTAssertEqual(line.block.average, 0.12, accuracy: 0.0001)
    XCTAssertEqual(line.block.cents, 12)
  }

  func testInsideTheBlockItIsCheapestNowUntilItsEnd() throws {
    let line = try XCTUnwrap(prices(EnergyScreen.at(at(15.2), copy: try copy()))?.block)
    XCTAssertEqual(line.title, .now(until: at(16)))
    XCTAssertEqual(line.block.interval.start, at(13))
  }

  func testOnceTodaysBlockHasPassedTheLineNamesTomorrows() throws {
    let line = try XCTUnwrap(prices(EnergyScreen.at(at(21.5), copy: try copy()))?.block)
    XCTAssertEqual(line.title, .tomorrow)
    XCTAssertEqual(line.block.interval, DateInterval(start: at(27), end: at(30)))
    XCTAssertEqual(line.block.cents, 5)
  }

  func testWithTomorrowUnknownThePassedBlockIsLeftOut() throws {
    let now = try XCTUnwrap(prices(EnergyScreen.at(at(21.5), copy: try copy(tomorrow: false))))
    XCTAssertNil(now.block)
    XCTAssertNil(now.tomorrow)
  }

  // MARK: Tomorrow

  func testTomorrowsChartHasItsBlockAndNoHourNow() throws {
    let tomorrow = try XCTUnwrap(prices(EnergyScreen.at(at(21.5), copy: try copy()))?.tomorrow)
    XCTAssertEqual(tomorrow.bars.count, 24)
    XCTAssertEqual(tomorrow.bars.first?.start, at(24))
    let kinds = tomorrow.bars.map(\.kind)
    XCTAssertFalse(tomorrow.bars.contains(where: \.current))
    XCTAssertFalse(kinds.contains(.past))
    XCTAssertEqual(kinds.indices.filter { kinds[$0] == .cheapest }, [3, 4, 5])
    XCTAssertEqual(tomorrow.cheapest?.cents, 5)
  }

  func testAfterMidnightTheCopysTomorrowIsToday() throws {
    // The copy fetched last evening: its `tomorrow` now holds the hour.
    let now = try XCTUnwrap(prices(EnergyScreen.at(at(25.5), copy: try copy())))
    XCTAssertEqual(now.hour.start, at(25))
    XCTAssertEqual(now.today.bars.first?.start, at(24))
    XCTAssertTrue(now.today.bars[1].current)
    XCTAssertNil(now.tomorrow)
    XCTAssertEqual(now.block?.title, .today)
    XCTAssertEqual(now.block?.block.interval.start, at(27))
  }

  // MARK: Scale (APP-1445)

  /// 30.6 against 39.2 ct is 22% cheaper, and looks it, today and tomorrow.
  func testBarsStandOnZeroInProportionToTheirPrice() throws {
    let copy = try copy(today: { $0 == 3 ? 0.306 : $0 == 4 ? 0.196 : 0.392 })
    let now = try XCTUnwrap(prices(EnergyScreen.at(at(11.3), copy: copy)))
    let frames = now.today.bars.map { now.today.frame($0, in: 46) }
    XCTAssertEqual(now.today.zero(in: 46), 46)
    XCTAssertEqual(frames[0].height, 46, accuracy: 0.0001)
    XCTAssertEqual(frames[3].height / frames[0].height, 0.78, accuracy: 0.005)
    XCTAssertEqual(frames[4].height, 23, accuracy: 0.0001)
    for frame in frames { XCTAssertEqual(frame.top + frame.height, 46, accuracy: 0.0001) }

    let tomorrow = try XCTUnwrap(now.tomorrow)
    XCTAssertEqual(tomorrow.frame(tomorrow.bars[3], in: 46).height, 46 * 0.05 / 0.25, accuracy: 0.0001)
    XCTAssertEqual(tomorrow.frame(tomorrow.bars[0], in: 46).height, 46, accuracy: 0.0001)
  }

  func testADayOfZeroPricesShowsTheSmallestBars() throws {
    let today = try XCTUnwrap(prices(EnergyScreen.at(at(11.3), copy: try copy(today: { _ in 0 })))).today
    let frame = today.frame(today.bars[0], in: 46)
    XCTAssertEqual(frame.top, 44)
    XCTAssertEqual(frame.height, 2)
  }

  // MARK: Negative prices

  func testANegativePriceSaysUntilWhenAndHangsUnderZero() throws {
    let copy = try copy(basis: "market", today: { $0 >= 11 && $0 < 15 ? -0.04 : 0.2 })
    let now = try XCTUnwrap(prices(EnergyScreen.at(at(13.3), copy: copy)))
    XCTAssertEqual(now.cents, -4)
    XCTAssertEqual(now.negativeUntil, at(15))
    XCTAssertEqual(now.basis, .market)
    XCTAssertTrue(now.today.hasNegative)
    XCTAssertEqual(now.today.low, -0.04)
    // 24 ct over 48 points: 40 above the zero line, 8 below it.
    XCTAssertEqual(now.today.zero(in: 48), 40, accuracy: 0.0001)
    let above = now.today.frame(now.today.bars[0], in: 48)
    XCTAssertEqual(above.top, 0, accuracy: 0.0001)
    XCTAssertEqual(above.height, 40, accuracy: 0.0001)
    let below = now.today.frame(now.today.bars[11], in: 48)
    XCTAssertEqual(below.top, 40, accuracy: 0.0001)
    XCTAssertEqual(below.height, 8, accuracy: 0.0001)
  }

  func testADayBelowZeroThroughoutScalesFromZero() throws {
    let copy = try copy(basis: "market", today: { $0 < 12 ? -0.1 : -0.05 })
    let today = try XCTUnwrap(prices(EnergyScreen.at(at(13.3), copy: copy))).today
    // Bars hang from zero, so zero bounds the scale and no bar outgrows the chart.
    XCTAssertEqual(today.high, 0)
    XCTAssertEqual(today.low, -0.1)
    XCTAssertEqual(today.zero(in: 46), 0)
    XCTAssertEqual(today.frame(today.bars[0], in: 46).top, 0)
    XCTAssertEqual(today.frame(today.bars[0], in: 46).height, 46, accuracy: 0.0001)
    XCTAssertEqual(today.frame(today.bars[12], in: 46).height, 23, accuracy: 0.0001)
  }

  // MARK: Axis

  private let amsterdam = TimeZone(identifier: "Europe/Amsterdam")!

  func testTheAxisNamesTheHoursUnderTheirBars() throws {
    let today = try XCTUnwrap(prices(EnergyScreen.at(at(11), copy: try copy()))).today
    XCTAssertEqual(today.axis(in: amsterdam).map(\.hour), [0, 6, 12, 18])
    XCTAssertEqual(today.axis(in: amsterdam).map(\.index), [0, 6, 12, 18])
  }

  func testAwayFromAmsterdamTheAxisFollowsTheWatchsClock() throws {
    // In London, an hour behind, Amsterdam's 01:00 bar starts at 00:00: the
    // axis names the hours the screen writes, not the pricing clock's.
    let today = try XCTUnwrap(prices(EnergyScreen.at(at(11), copy: try copy()))).today
    let london = try XCTUnwrap(TimeZone(identifier: "Europe/London"))
    XCTAssertEqual(today.axis(in: london).map(\.hour), [0, 6, 12, 18])
    XCTAssertEqual(today.axis(in: london).map(\.index), [1, 7, 13, 19])
    // In New York, six hours behind, the day's bars run from 18:00 to 18:00.
    let newYork = try XCTUnwrap(TimeZone(identifier: "America/New_York"))
    XCTAssertEqual(today.axis(in: newYork).map(\.hour), [0, 6, 12, 18])
    XCTAssertEqual(today.axis(in: newYork).map(\.index), [6, 12, 18, 0])
  }

  /// A day of hourly bars from Amsterdam midnight on `date` to the next one.
  private func clockChangeDay(_ date: String) throws -> EnergyDayChart {
    var calendar = Calendar(identifier: .gregorian)
    calendar.timeZone = try XCTUnwrap(TimeZone(identifier: "Europe/Amsterdam"))
    let parts = date.split(separator: "-").compactMap { Int($0) }
    let start = try XCTUnwrap(calendar.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])))
    let end = try XCTUnwrap(calendar.date(byAdding: .day, value: 1, to: start))
    let count = Int(end.timeIntervalSince(start) / 3600)
    let hours = (0..<count).map {
      EnergyAnswer.Hour(start: (start.timeIntervalSince1970 + Double($0) * 3600) * 1000, price: 0.2, judgement: "average")
    }
    return EnergyScreen.chart(EnergyAnswer.Day(day: date, average: 0.2, cheapest: nil, hours: hours), now: nil)
  }

  func testOnTheSpringClockChangeTheAxisFollowsTheClockNotTheBarCount() throws {
    let day = try clockChangeDay("2026-03-29")
    XCTAssertEqual(day.bars.count, 23)
    // 02:00 does not exist: 06:00 is the sixth bar.
    XCTAssertEqual(day.axis(in: amsterdam).map(\.hour), [0, 6, 12, 18])
    XCTAssertEqual(day.axis(in: amsterdam).map(\.index), [0, 5, 11, 17])
  }

  func testOnTheAutumnClockChangeTheAxisFollowsTheClockNotTheBarCount() throws {
    let day = try clockChangeDay("2026-10-25")
    XCTAssertEqual(day.bars.count, 25)
    // 02:00 comes twice: 06:00 is the eighth bar.
    XCTAssertEqual(day.axis(in: amsterdam).map(\.hour), [0, 6, 12, 18])
    XCTAssertEqual(day.axis(in: amsterdam).map(\.index), [0, 7, 13, 19])
  }

  // MARK: Coming hours and All hours (APP-1444)

  private func list(at hour: Double, copy: EnergyCopy) throws -> EnergyHours {
    let value = try XCTUnwrap(prices(EnergyScreen.at(at(hour), copy: copy)))
    return EnergyHours(today: value.today, tomorrow: value.tomorrow, timeZone: amsterdam)
  }

  func testComingExcludesNowAndSharesTheScaleWithHoursOutsideThePreview() throws {
    let hours = try list(at: 11.5, copy: copy())
    XCTAssertEqual(hours.coming.map(\.bar.start), (12...17).map { at(Double($0)) })
    XCTAssertEqual(hours.all.count, 37)
    XCTAssertTrue(hours.all[0].bar.current)
    XCTAssertEqual(hours.coming.filter { $0.bar.kind == .cheapest }.map(\.bar.start), [at(13), at(14), at(15)])
    // The maximum is 40 cents at 18:00. Even the short list scales to it.
    XCTAssertEqual(hours.frame(hours.all[1].bar, in: 100).width, 50, accuracy: 0.001)
    XCTAssertEqual(hours.zero(in: 100), 0)
    XCTAssertTrue(hours.hasMore)
  }

  func testTheDayBreakMovesAndDisappearsAsTheSameCopyRollsOver() throws {
    let copy = try copy(tomorrow: true)
    let evening = try list(at: 21.5, copy: copy)
    XCTAssertEqual(evening.coming.map(\.bar.start), (22...27).map { at(Double($0)) })
    XCTAssertEqual(evening.coming.filter(\.startsTomorrow).map(\.bar.start), [at(24)])
    XCTAssertEqual(evening.all.filter(\.tomorrow).count, 24)
    XCTAssertEqual(evening.coming.last?.bar.kind, .cheapest)
    XCTAssertEqual(evening.frame(evening.all[1].bar, in: 100).width, 80, accuracy: 0.001)
    let midnight = try list(at: 24, copy: copy)
    XCTAssertEqual(midnight.all.first?.bar.start, at(24))
    XCTAssertEqual(midnight.coming.first?.bar.start, at(25))
    XCTAssertFalse(midnight.all.contains(where: \.tomorrow))
  }

  func testUnknownTomorrowStopsAtTheLastPublishedHour() throws {
    let copy = try copy(tomorrow: false)
    XCTAssertTrue(try list(at: 16, copy: copy).hasMore)
    let six = try list(at: 17, copy: copy)
    XCTAssertEqual(six.coming.count, 6)
    XCTAssertFalse(six.hasMore)
    let late = try list(at: 21.5, copy: copy)
    XCTAssertEqual(late.coming.map(\.bar.start), [at(22), at(23)])
    XCTAssertFalse(late.hasMore)
    XCTAssertTrue(try list(at: 23, copy: copy).coming.isEmpty)
  }

  func testSignedRowsStartAtZeroAndIgnorePastPeaks() throws {
    let mixed = try list(at: 12, copy: copy(tomorrow: false, today: { $0 < 12 ? 2 : $0 == 12 ? -0.1 : 0.3 }))
    XCTAssertEqual(mixed.zero(in: 100), 25, accuracy: 0.001)
    let negative = mixed.frame(mixed.all[0].bar, in: 100)
    XCTAssertEqual(negative.left, 0, accuracy: 0.001)
    XCTAssertEqual(negative.width, 25, accuracy: 0.001)
    let positive = mixed.frame(mixed.all[1].bar, in: 100)
    XCTAssertEqual(positive.left, 25, accuracy: 0.001)
    XCTAssertEqual(positive.width, 75, accuracy: 0.001)
    let zero = try list(at: 12, copy: copy(tomorrow: false, today: { _ in 0 }))
    XCTAssertEqual(zero.frame(zero.all[0].bar, in: 100).width, 0)
    let below = try list(at: 12, copy: copy(tomorrow: false, today: { _ in -0.1 }))
    XCTAssertEqual(below.zero(in: 100), 100)
    XCTAssertEqual(below.frame(below.all[0].bar, in: 100).left, 0)
  }

  func testClockMarkersDoNotReplaceRowsOrCollapseTheRepeatedHour() throws {
    let spring = EnergyHours(today: try clockChangeDay("2026-03-29"), tomorrow: nil, timeZone: amsterdam)
    let autumn = EnergyHours(today: try clockChangeDay("2026-10-25"), tomorrow: nil, timeZone: amsterdam)
    XCTAssertEqual(spring.all.count, 23)
    XCTAssertEqual(autumn.all.count, 25)
    XCTAssertEqual(spring.coming.count, 6)
    XCTAssertEqual(autumn.coming.count, 6)
    XCTAssertEqual(spring.coming.compactMap(\.change), [.forward])
    XCTAssertEqual(autumn.coming.compactMap(\.change), [.back])
    XCTAssertEqual(spring.all[2].change, .forward)
    XCTAssertEqual(autumn.all[3].change, .back)
    XCTAssertEqual(Set(autumn.all.map(\.bar.start)).count, 25)
  }

  // MARK: Empty and stale

  func testNoAddress() throws {
    let answer = EnergyAnswer(address: false, today: nil, tomorrow: nil)
    XCTAssertEqual(EnergyScreen.at(at(11), copy: EnergyCopy(answer: answer, fetchedAt: at(8))), .noAddress)
  }

  func testAnAddressWithoutTodaysPricesHasNoPrices() throws {
    let answer = EnergyAnswer(address: true, basis: nil, today: nil, tomorrow: nil)
    XCTAssertEqual(EnergyScreen.at(at(11), copy: EnergyCopy(answer: answer, fetchedAt: at(8))), .noPrices)
  }

  func testACopyWithoutTheHourNowIsStale() throws {
    let copy = try copy(tomorrow: false, fetchedAt: at(-2))
    XCTAssertEqual(EnergyScreen.at(at(24.5), copy: copy), .stale(fetchedAt: at(-2)))
    XCTAssertEqual(EnergyScreen.at(at(-0.5), copy: copy), .stale(fetchedAt: at(-2)))
  }

  // MARK: Start-list row

  func testTheRowSaysThePriceNowAndItsJudgement() throws {
    XCTAssertEqual(EnergyRowSummary.at(at(18.5), copy: try copy()), .price(cents: 40, judgement: .expensive))
    XCTAssertEqual(EnergyRowSummary.at(at(18.5), copy: nil), .noPrices)
    XCTAssertEqual(
      EnergyRowSummary.at(at(11), copy: EnergyCopy(answer: EnergyAnswer(address: false, today: nil, tomorrow: nil), fetchedAt: at(8))),
      .noPrices)
    XCTAssertEqual(EnergyRowSummary.at(at(30), copy: try copy(tomorrow: false)), .stale)
  }
}
