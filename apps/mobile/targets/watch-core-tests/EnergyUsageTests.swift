import Foundation
import XCTest

@testable import GatherWatchCore

/// Energy's second page (APP-1316, `designs/watch/W1316_final.md`): today's
/// usage and cost so far, and its empty, behind and stale states.
final class EnergyUsageTests: XCTestCase {
  /// 23 Nov 2026 00:00 in Amsterdam (UTC+1), in milliseconds.
  private let midnight = 1_795_388_400_000.0
  private let hourMs = 3_600_000.0

  private func at(_ hour: Double) -> Date { Date(timeIntervalSince1970: (midnight + hour * hourMs) / 1000) }

  /// An answer as the server sends it. `used` and `solar` are kWh from
  /// midnight; the hours after them have no data.
  private func copy(
    used: [Double?] = [0.3, 0.2, 0.2, 0.2, 0.2, 0.3, 0.5, 0.7, 0.6, 0.5, 0.4], solar: [Double]? = nil,
    channels: String = "", hasHourly: Bool = true, cost: (cents: Double?, status: String) = (121.4, "ok"),
    totals: (used: Double, bought: Double, returned: Double) = (4.1, 3.6, 0), hours: Int = 24,
    start: Double? = nil, day: String = "2026-11-23", fetchedAt: Date? = nil
  ) throws -> EnergyCopy {
    let start = start ?? midnight
    func json(_ value: Double?) -> String { value.map { "\($0)" } ?? "null" }
    let rows = (0..<hours).map { hour in
      let sun = solar.flatMap { hour < $0.count ? $0[hour] : nil }
      return
        #"{"start":\#(start + Double(hour) * hourMs),"consumptionKwh":\#(json(hour < used.count ? used[hour] : nil)),"solarKwh":\#(json(sun))}"#
    }
    let flags = ["solar", "battery", "gridExport", "gas"].map {
      #""\#($0)":\#(channels.contains($0) || ($0 == "solar" && solar != nil))"#
    }
    let last = used.lastIndex { $0 != nil }.map { start + Double($0 + 1) * hourMs }
    let usage =
      #"{"day":"\#(day)","hasHourly":\#(hasHourly),"throughHour":\#(json(last)),"channels":{\#(flags.joined(separator: ","))},"consumptionKwh":\#(totals.used),"importKwh":\#(totals.bought),"exportKwh":\#(totals.returned),"costCents":\#(json(cost.cents)),"costStatus":"\#(cost.status)","hours":[\#(rows.joined(separator: ","))],"source":"Home Assistant","updatedAt":\#(midnight + 11 * hourMs)}"#
    let answer = #"{"version":1,"address":true,"basis":null,"today":null,"tomorrow":null,"usage":\#(usage)}"#
    return EnergyCopy(
      answer: try JSONDecoder().decode(EnergyAnswer.self, from: Data(answer.utf8)), fetchedAt: fetchedAt ?? at(11.1))
  }

  private func shown(
    _ copy: EnergyCopy, at now: Date? = nil, file: StaticString = #filePath, line: UInt = #line
  ) throws -> EnergyUsageDay {
    guard case .day(let day) = EnergyUsageScreen.at(now ?? at(11.3), copy: copy) else {
      XCTFail("expected a day", file: file, line: line)
      throw XCTSkip()
    }
    return day
  }

  func testUsageWidgetTransitionsAndTotals() throws {
    XCTAssertEqual(UsageGlance.timeline(from: at(1)), [at(1), at(3), at(24)])
    let empty = try copy(used: [])
    XCTAssertEqual(UsageGlance.at(at(2), copy: empty), .noHours(early: true))
    XCTAssertEqual(UsageGlance.at(at(3), copy: empty), .noHours(early: false))
    XCTAssertEqual(UsageGlance.at(at(24), copy: empty), .stale(empty.fetchedAt))
    XCTAssertEqual(UsageGlance.at(at(2), copy: try copy(hasHourly: false)), .manual)
    let measured = try copy(cost: (-136, "ok"))
    XCTAssertEqual(UsageGlance.at(at(11.3), copy: measured), .measured(try shown(measured)))
    let none = EnergyCopy(answer: EnergyAnswer(address: false, today: nil, tomorrow: nil), fetchedAt: at(1))
    XCTAssertEqual(UsageGlance.at(at(1), copy: none), .noMeter)
  }

  // MARK: Whether the page exists

  func testThereIsNoPageWithoutAMeterOrInACopyFromBeforeIt() throws {
    for json in [
      #"{"version":1,"address":true,"basis":null,"today":null,"tomorrow":null,"usage":null}"#,
      #"{"version":1,"address":true,"basis":null,"today":null,"tomorrow":null}"#,
    ] {
      let answer = try JSONDecoder().decode(EnergyAnswer.self, from: Data(json.utf8))
      XCTAssertNil(EnergyUsageScreen.at(at(11), copy: EnergyCopy(answer: answer, fetchedAt: at(11))))
    }
  }

  func testThePageNeedsNoPrices() throws {
    let mine: EnergyCopy = try copy()
    XCTAssertEqual(EnergyScreen.at(at(11.3), copy: mine), .noPrices)
    XCTAssertEqual(try shown(mine).consumptionKwh, 4.1)
  }

  // MARK: Today so far

  func testTheDayRunsUntilTheLastHourWithData() throws {
    let day = try shown(try copy(solar: [0, 0, 0], channels: "gridExport"))
    XCTAssertEqual(day.until, at(11))
    XCTAssertFalse(day.sourceBehind)
    XCTAssertEqual(day.importKwh, 3.6)
    XCTAssertEqual(try XCTUnwrap(day.ownKwh), 0.5, accuracy: 0.0001)
    XCTAssertEqual(day.exportKwh, 0)
    XCTAssertEqual(day.cost, .cents(121))
    XCTAssertEqual(day.source, "Home Assistant")
    XCTAssertEqual(day.updatedAt, at(11))
    XCTAssertFalse(day.hasGas)
  }

  func testFactsWithoutTheirChannelAreLeftOut() throws {
    let day = try shown(try copy(channels: "gas"))
    XCTAssertNil(day.ownKwh)
    XCTAssertNil(day.exportKwh)
    XCTAssertTrue(day.hasGas)
    XCTAssertNotNil(try shown(try copy(channels: "battery")).ownKwh)
  }

  func testOwnEnergyIsNeverBelowZero() throws {
    // A battery that charged from the grid: more bought than used.
    XCTAssertEqual(try shown(try copy(channels: "battery", totals: (2, 5, 0))).ownKwh, 0)
  }

  func testTheCostIsWholeCentsOrWhyThereIsNone() throws {
    XCTAssertEqual(try shown(try copy(cost: (-136.2, "ok"))).cost, .cents(-136))
    // Never "−€ 0,00".
    XCTAssertEqual(try shown(try copy(cost: (-0.3, "ok"))).cost, .cents(0))
    XCTAssertEqual(try shown(try copy(cost: (nil, "noContract"))).cost, .noContract)
    XCTAssertEqual(try shown(try copy(cost: (nil, "noPrices"))).cost, .noPrices)
    XCTAssertEqual(try shown(try copy(cost: (nil, "noData"))).cost, .unknown)
  }

  // MARK: Chart

  func testHoursToComeAreStubsAndAMissedHourIsAGap() throws {
    let chart = try shown(try copy(used: [0.3, nil, 0.2])).chart
    XCTAssertEqual(chart.bars.count, 24)
    XCTAssertEqual(chart.bars.map(\.coming), [false, false, false] + Array(repeating: true, count: 21))
    XCTAssertNil(chart.sizes(chart.bars[1], in: 48).usage)
    XCTAssertEqual(chart.bars.indices.filter { chart.bars[$0].current }, [11])
  }

  func testUsageAndSolarShareOneScaleFromZero() throws {
    let chart = try shown(try copy(used: [0.2, 0.4, 0], solar: [0, 0.2, 0.3])).chart
    let height = 48.0
    let line = chart.line(in: height)
    XCTAssertEqual(line, height * 0.4 / 0.7, accuracy: 0.001)
    let perKwh = height / 0.7
    XCTAssertEqual(try XCTUnwrap(chart.sizes(chart.bars[0], in: height).usage), 0.2 * perKwh, accuracy: 0.001)
    XCTAssertEqual(try XCTUnwrap(chart.sizes(chart.bars[1], in: height).usage), line, accuracy: 0.001)
    XCTAssertEqual(try XCTUnwrap(chart.sizes(chart.bars[1], in: height).solar), 0.2 * perKwh, accuracy: 0.001)
    XCTAssertEqual(try XCTUnwrap(chart.sizes(chart.bars[2], in: height).solar), height - line, accuracy: 0.001)
    // No sun draws nothing; an hour that used nothing keeps the smallest bar.
    XCTAssertNil(chart.sizes(chart.bars[0], in: height).solar)
    XCTAssertEqual(chart.sizes(chart.bars[2], in: height).usage, 2)
  }

  func testBothHalvesKeepRoomAndEveryBarFits() throws {
    for (used, solar) in [([0.5, 0.1], [0, 0.01]), ([0.1, 0.1], [0, 5.0]), ([0, 0], [0, 0])] {
      let chart = try shown(try copy(used: used, solar: solar)).chart
      let line = chart.line(in: 50)
      XCTAssertGreaterThanOrEqual(line, 14 - 0.001)
      XCTAssertGreaterThanOrEqual(50 - line, 14 - 0.001)
      for bar in chart.bars {
        let sizes = chart.sizes(bar, in: 50)
        XCTAssertLessThanOrEqual(sizes.usage ?? 0, line + 0.001)
        XCTAssertLessThanOrEqual(sizes.solar ?? 0, 50 - line + 0.001)
      }
    }
  }

  func testWithoutSolarThereIsNoLowerHalf() throws {
    let chart = try shown(try copy()).chart
    XCTAssertFalse(chart.hasSolar)
    XCTAssertEqual(chart.line(in: 34), 34)
    XCTAssertEqual(try XCTUnwrap(chart.sizes(chart.bars[7], in: 34).usage), 34, accuracy: 0.001)
    XCTAssertNil(chart.sunniest)
  }

  func testVoiceOverNamesTheHighestHours() throws {
    let chart = try shown(try copy(solar: [0, 0, 0, 0, 0, 0, 0, 0, 0.1, 0.2, 0.3])).chart
    XCTAssertEqual(chart.highest?.start, at(7))
    XCTAssertEqual(chart.sunniest?.start, at(10))
    XCTAssertNil(try shown(try copy(solar: [0, 0])).chart.sunniest)
  }

  func testTheAxisFollowsTheClockOnAClockChangeDay() throws {
    // 28 Mar 2027 00:00 in Amsterdam: 23 hours, no 02:00.
    let start = 1_806_188_400_000.0
    let now = Date(timeIntervalSince1970: start / 1000 + 5 * 3600)
    let day = try shown(
      try copy(used: [0.1, 0.1, 0.1, 0.1], hours: 23, start: start, day: "2027-03-28", fetchedAt: now), at: now)
    XCTAssertEqual(day.chart.bars.count, 23)
    let axis = day.chart.axis(in: TimeZone(identifier: "Europe/Amsterdam")!)
    XCTAssertEqual(axis.map(\.index), [0, 5, 11, 17])
    XCTAssertEqual(axis.map(\.hour), [0, 6, 12, 18])
  }

  // MARK: States

  func testJustAfterMidnightThereAreNoHoursYet() throws {
    let day = try shown(try copy(used: [], totals: (0, 0, 0), fetchedAt: at(0.3)), at: at(0.4))
    XCTAssertNil(day.until)
    XCTAssertEqual(day.firstHourEnd, at(1))
    XCTAssertFalse(day.sourceBehind)
    XCTAssertTrue(day.chart.bars.allSatisfy(\.coming))
    XCTAssertNil(day.chart.highest)
  }

  func testWithoutHoursAfterThreeTheSourceIsBehind() throws {
    XCTAssertFalse(try shown(try copy(used: [], fetchedAt: at(3)), at: at(3)).sourceBehind)
    XCTAssertTrue(try shown(try copy(used: [], fetchedAt: at(3.1)), at: at(3.1)).sourceBehind)
  }

  func testTheSourceIsBehindByTheCopysTimeNotByNow() throws {
    XCTAssertTrue(try shown(try copy(fetchedAt: at(13.1)), at: at(13.2)).sourceBehind)
    // Offline since 11:06: an old copy, not a broken source.
    XCTAssertFalse(try shown(try copy(fetchedAt: at(11.1)), at: at(20)).sourceBehind)
  }

  func testACopyOfAnEarlierDayIsStale() throws {
    let mine: EnergyCopy = try copy()
    XCTAssertNotEqual(EnergyUsageScreen.at(at(23.9), copy: mine), .stale(fetchedAt: at(11.1)))
    XCTAssertEqual(EnergyUsageScreen.at(at(24), copy: mine), .stale(fetchedAt: at(11.1)))
  }

  func testMeterReadingsAloneSaySoOnAnyDay() throws {
    let mine: EnergyCopy = try copy(used: [], hasHourly: false, hours: 0)
    XCTAssertEqual(EnergyUsageScreen.at(at(11), copy: mine), .meterReadingsOnly)
    XCTAssertEqual(EnergyUsageScreen.at(at(35), copy: mine), .meterReadingsOnly)
  }
}
