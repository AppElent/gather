import Foundation
import XCTest

@testable import GatherWatchCore

final class TodayDayTests: XCTestCase {
  /// The shape `convex/watchReads.ts` answers, with the fields it leaves out
  /// when unset (`startMinutes` of an all-day event, `location`).
  private let answer = """
    {
      "version": 1, "date": "2026-11-29", "timeZone": "Europe/Amsterdam",
      "events": [
        { "id": "e1", "title": "Zwemmen", "allDay": true, "color": "teal" },
        { "id": "e2", "title": "Tandarts Sem", "allDay": false, "startMinutes": 630,
          "endMinutes": 675, "location": "Dorpsstraat 1", "calendarName": "Agenda gezin" }
      ],
      "tasks": [
        { "id": "t1", "title": "Groene bak buiten", "listName": "Klusjes", "dueDate": "2026-11-28",
          "overdue": true, "repeats": true, "note": null },
        { "id": "t2", "title": "Paspoort verlengen", "listName": "Klusjes", "dueDate": "2026-11-29",
          "overdue": false, "repeats": false, "note": "Foto mee" },
        { "id": "t3", "title": "Belasting", "listName": "Thuis", "dueDate": "2026-11-01",
          "overdue": true, "repeats": false, "note": null }
      ],
      "meals": [{ "id": "m1", "slot": "dinner", "title": "Pasta pesto" }],
      "tomorrow": { "id": "e3", "title": "Zwemles Mila", "allDay": false, "startMinutes": 540 }
    }
    """

  private func decoded() throws -> TodayDay {
    try JSONDecoder().decode(TodayDay.self, from: Data(answer.utf8))
  }

  func testReadsTheServersAnswer() throws {
    let day = try decoded()
    XCTAssertEqual(day.date, "2026-11-29")
    XCTAssertEqual(day.events.map(\.title), ["Zwemmen", "Tandarts Sem"])
    XCTAssertNil(day.events[0].startMinutes)
    XCTAssertEqual(day.events[1].calendarName, "Agenda gezin")
    XCTAssertEqual(day.tasks.map(\.id), ["t1", "t2", "t3"])
    XCTAssertEqual(day.tasks[1].note, "Foto mee")
    XCTAssertEqual(day.meals, [TodayDay.Meal(id: "m1", slot: "dinner", title: "Pasta pesto")])
    XCTAssertEqual(day.tomorrow?.startMinutes, 540)
  }

  func testReadsAnAnswerFromBeforeCalendarNames() throws {
    let old = answer.replacingOccurrences(of: ", \"calendarName\": \"Agenda gezin\"", with: "")
    let day = try JSONDecoder().decode(TodayDay.self, from: Data(old.utf8))
    XCTAssertNil(day.events[1].calendarName)
  }

  func testOverdueIsAWord() throws {
    let day = try decoded()
    XCTAssertEqual(day.tasks.map { DueWord($0, on: day.date) }, [.yesterday, .none, .overdue])
  }

  func testYesterdayCrossesMonthsAndYears() {
    XCTAssertEqual(DueWord.dayBefore("2026-12-01"), "2026-11-30")
    XCTAssertEqual(DueWord.dayBefore("2027-01-01"), "2026-12-31")
    XCTAssertEqual(DueWord.dayBefore("2028-03-01"), "2028-02-29")
    XCTAssertNil(DueWord.dayBefore("nonsense"))
  }

  func testDoneSendsTheOccurrenceOfARepeatingTaskOnly() throws {
    let day = try decoded()
    XCTAssertEqual(
      TaskDone(day.tasks[0]).fields, ["taskId": .string("t1"), "occurrence": .string("2026-11-28")])
    XCTAssertEqual(TaskDone(day.tasks[1]).fields, ["taskId": .string("t2")])
    let undated = TodayDay.Task(
      id: "t4", title: "x", listName: "y", dueDate: nil, overdue: false, repeats: true)
    XCTAssertEqual(TaskDone(undated).fields, ["taskId": .string("t4"), "occurrence": .null])
  }

  func testDoneHidesTheTaskAtOnce() throws {
    let day = try decoded()
    let done = [TaskDone(day.tasks[1])]
    XCTAssertEqual(day.openTasks(hiding: done).map(\.id), ["t1", "t3"])
  }

  func testARepeatingTaskReturnsAtItsNextOccurrence() throws {
    let day = try decoded()
    let done = [TaskDone(day.tasks[0])]
    let next = TodayDay.Task(
      id: "t1", title: "Groene bak buiten", listName: "Klusjes", dueDate: "2026-11-29", overdue: false,
      repeats: true)
    let later = TodayDay(date: day.date, tasks: [next])
    XCTAssertEqual(day.openTasks(hiding: done).map(\.id), ["t2", "t3"])
    XCTAssertEqual(later.openTasks(hiding: done).map(\.id), ["t1"])
  }

  func testAQueuedChangeHidesItsTaskAfterARestart() throws {
    let day = try decoded()
    let queued = [
      Change(kind: "task.done", fields: TaskDone(day.tasks[0]).fields),
      Change(kind: "task.done", fields: TaskDone(day.tasks[2]).fields),
      Change(kind: "grocery.check", fields: ["taskId": .string("t2")]),
    ]
    let done = queued.compactMap(TaskDone.init)
    XCTAssertEqual(done.count, 2)
    XCTAssertEqual(done, [TaskDone(day.tasks[0]), TaskDone(day.tasks[2])])
    XCTAssertEqual(day.openTasks(hiding: done).map(\.id), ["t2"])
  }

  func testAFreshAnswerSettlesMarksWhoseChangeLeftTheOutbox() throws {
    let day = try decoded()
    let refused = TaskDone(day.tasks[0])  // restored after a restart, then dropped by the outbox
    let sending = TaskDone(day.tasks[1])  // in the outbox while the answer was asked for
    let waiting = TaskDone(day.tasks[2])  // still offline
    let later = TaskDone(TodayDay.Task(
      id: "t9", title: "x", listName: "y", dueDate: nil, overdue: false, repeats: false))
    let kept = TaskDone.settle(
      [refused, sending, waiting, later], before: [refused, sending, waiting],
      waitingBefore: [sending, waiting], waitingAfter: [waiting])
    XCTAssertEqual(kept, [sending, waiting, later])
    XCTAssertEqual(day.openTasks(hiding: kept).map(\.id), ["t1"])
  }

  func testEmptyOnlyWhenNothingIsLeft() throws {
    let day = try decoded()
    XCTAssertFalse(day.isEmpty(hiding: []))
    let tasksOnly = TodayDay(date: day.date, tasks: [day.tasks[1]])
    XCTAssertFalse(tasksOnly.isEmpty(hiding: []))
    XCTAssertTrue(tasksOnly.isEmpty(hiding: [TaskDone(day.tasks[1])]))
  }

  func testACopyFromBeforeMidnightIsNotCurrent() throws {
    let day = try decoded()
    // 29 Nov 2026 23:30 in Amsterdam is 22:30 UTC; 30 Nov 00:30 is 23:30 UTC.
    XCTAssertTrue(day.isCurrent(now: Date(timeIntervalSince1970: 1_795_991_400)))
    XCTAssertFalse(day.isCurrent(now: Date(timeIntervalSince1970: 1_795_995_000)))
  }

  func testTheClockIsTheGroupsNotTheWatchs() {
    let dutch = Locale(identifier: "nl_NL")
    XCTAssertEqual(ClockTime.text(630, locale: dutch), "10:30")
    XCTAssertEqual(ClockTime.text(0, locale: dutch), "00:00")
    XCTAssertEqual(ClockTime.text(5000, locale: dutch), "23:59")
    XCTAssertTrue(ClockTime.text(810, locale: Locale(identifier: "en_US")).hasPrefix("1:30"))
  }
}
