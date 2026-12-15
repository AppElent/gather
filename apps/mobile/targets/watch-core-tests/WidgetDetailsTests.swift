import Foundation
import XCTest

@testable import GatherWatchCore

final class WidgetDetailsTests: XCTestCase {
  private func day() throws -> TodayDay {
    try JSONDecoder().decode(TodayDay.self, from: Data("""
      {"version":1,"date":"2026-03-29","timeZone":"Europe/Amsterdam","tasks":[],"events":[],
       "meals":[{"id":"1","title":"Soup","slot":"dinner"}],
       "nextDinner":{"date":"2026-03-30","title":"Rice"},
       "taskLists":[{"id":"a","name":"School","open":3,"overdue":2,"first":"Read"}],
       "pinnedNotes":[{"id":"1","title":"Newest","excerpt":"One"},{"id":"2","title":"Old","excerpt":"Two"}]}
      """.utf8))
  }

  func testAutomaticAndExplicitPinDoNotLeakRemovedContent() throws {
    let pins = try XCTUnwrap(day().pinnedNotes)
    XCTAssertEqual(PinGlance(pins, selected: nil), .note(pins[0], total: 2))
    XCTAssertEqual(PinGlance(pins, selected: "2"), .note(pins[1], total: nil))
    XCTAssertEqual(PinGlance(pins, selected: "foreign"), .removed)
    XCTAssertEqual(PinGlance([], selected: "2"), .removed)
    XCTAssertEqual(PinGlance([], selected: nil), .empty)
    XCTAssertEqual(Glance.of(paired: false, PinGlance(pins, selected: nil)), .notPaired)
  }

  func testSelectedSummaryIsIndependentOfTheCombinedRowLimit() throws {
    var day = try day()
    let now = try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-03-29T12:00:00Z"))
    XCTAssertEqual(TodayGlance(day, at: now)?.tasks, 0)
    let chosen = try XCTUnwrap(TodayGlance(day, at: now, listID: "a"))
    XCTAssertEqual(chosen.tasks, 3)
    XCTAssertEqual(chosen.overdue, 2)
    XCTAssertEqual(chosen.firstTask, "Read")
    XCTAssertEqual(TodayGlance(day, at: now, listID: "other")?.missingList, true)
    day.taskLists = nil
    XCTAssertNil(TodayGlance(day, at: now, listID: "a"))
    XCTAssertNotNil(TodayGlance(day, at: now))
  }

  func testDinnerSwitchesOnGroupClockAcrossSpringForward() throws {
    var day = try day()
    let times = try ["29T00", "29T18", "29T22", "30T18", "30T22"].map {
      try XCTUnwrap(ISO8601DateFormatter().date(from: "2026-03-\($0):00:00Z"))
    }
    XCTAssertEqual(DinnerGlance.timeline(day, from: times[0]), times)
    XCTAssertEqual(DinnerGlance.at(times[0], day: day)?.title, "Soup")
    XCTAssertEqual(DinnerGlance.at(times[0], day: day)?.tomorrow?.title, "Rice")
    XCTAssertEqual(DinnerGlance.at(times[1], day: day)?.title, "Rice")
    XCTAssertNotNil(DinnerGlance.at(times[1], day: day)?.weekday)
    XCTAssertEqual(DinnerGlance.at(times[2], day: day)?.title, "Rice")
    XCTAssertNil(DinnerGlance.at(times[2], day: day)?.weekday)
    XCTAssertNil(DinnerGlance.at(times[3], day: day))
    day.nextDinner = .init(date: "2026-03-30", title: nil)
    XCTAssertNil(DinnerGlance.at(times[1], day: day)?.title)
    day.nextDinner = nil
    XCTAssertEqual(DinnerGlance.at(times[1], day: day)?.title, "Soup")
  }
}
