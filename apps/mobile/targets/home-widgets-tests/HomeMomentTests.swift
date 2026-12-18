import Foundation
import XCTest

@testable import GatherHomeWidgetsCore

/// The iPhone widgets' rules (APP-1256, `designs/widgets/iphone_final.md`):
/// which day they draw, when they turn stale or neutral, and what they open.
final class HomeMomentTests: XCTestCase {
  private let zone = "Europe/Amsterdam"

  /// 18 December 2026 at `hour:minute` in Amsterdam, plus `days`.
  private func at(_ hour: Int, _ minute: Int = 0, days: Int = 0) -> Date {
    let calendar = HomeMoment.calendar(zone)
    return calendar.date(from: DateComponents(year: 2026, month: 12, day: 18 + days, hour: hour, minute: minute))!
  }

  private func json(fetchedAt: Date, locale: String = "nl", version: Int = 1) -> Data {
    let link = "gather://widget/g/jansen"
    let body = """
      {
        "version": \(version), "fetchedAt": \(fetchedAt.timeIntervalSince1970 * 1000), "locale": "\(locale)",
        "timeZone": "\(zone)", "group": { "name": "Huis aan de gracht", "showName": true },
        "days": [
          {
            "date": "2026-12-18",
            "events": [
              { "title": "Oma jarig", "allDay": true, "startMinutes": null, "endMinutes": null, "color": null, "link": "\(link)/calendar/e0" },
              { "title": "Zwemles", "allDay": false, "startMinutes": 930, "endMinutes": 990, "color": "home", "link": "\(link)/calendar/e1" },
              { "title": "Ouderavond", "allDay": false, "startMinutes": 1170, "endMinutes": 1260, "color": null, "link": "\(link)/calendar/e2" }
            ],
            "tasks": [
              { "title": "Papier aan de straat", "overdue": true, "link": "\(link)/tasks/task/t1" },
              { "title": "Sportkleding wassen", "overdue": false, "link": "\(link)/tasks/task/t2" }
            ],
            "taskCount": 2, "overdueCount": 1,
            "dinner": { "title": "Linzencurry" },
            "dinnerLink": "\(link)/recipes/r1", "calendarLink": "\(link)/calendar/day/2026-12-18"
          },
          {
            "date": "2026-12-19",
            "events": [
              { "title": "Tandarts", "allDay": false, "startMinutes": 540, "endMinutes": 600, "color": null, "link": "\(link)/calendar/e3" }
            ],
            "tasks": [], "taskCount": 0, "overdueCount": 0, "dinner": null,
            "dinnerLink": "\(link)/meal-planner/2026-12-19", "calendarLink": "\(link)/calendar/day/2026-12-19"
          }
        ],
        "groceries": { "name": "Weekboodschappen", "open": 7, "items": ["Melk"], "link": "\(link)/groceries" }
      }
      """
    return Data(body.utf8)
  }

  private func snapshot(fetchedAt: Date? = nil) -> HomeSnapshot {
    HomeSnapshotFile.decode(json(fetchedAt: fetchedAt ?? at(17, 42)))!
  }

  func testTheGroupFollowsTheVariant() {
    XCTAssertEqual(HomeSnapshotFile.groupIdentifier(bundle: "com.appelent.gather.widgets"), "group.com.appelent.gather")
    XCTAssertEqual(
      HomeSnapshotFile.groupIdentifier(bundle: "com.appelent.gather.preview.widgets"),
      "group.com.appelent.gather.preview")
    XCTAssertNil(HomeSnapshotFile.groupIdentifier(bundle: "com.appelent.gather"))
    XCTAssertNil(HomeSnapshotFile.groupIdentifier(bundle: ".widgets"))
  }

  func testAnUnknownShapeIsNeutral() {
    XCTAssertNil(HomeSnapshotFile.decode(json(fetchedAt: at(17), version: 2)))
    XCTAssertNil(HomeSnapshotFile.decode(Data("{}".utf8)))
    XCTAssertNil(HomeMoment.at(at(18), snapshot: nil))
  }

  func testTodayDropsWhatIsOverAndKeepsAllDay() {
    let moment = HomeMoment.at(at(17, 58), snapshot: snapshot())!
    XCTAssertEqual(moment.day.date, "2026-12-18")
    XCTAssertEqual(moment.upcoming.map(\.title), ["Oma jarig", "Ouderavond"])
    XCTAssertEqual(
      moment.todayRows(limit: 3).map(\.link),
      ["gather://widget/g/jansen/calendar/e0", "gather://widget/g/jansen/calendar/e2", "gather://widget/g/jansen/tasks/task/t1"])
    XCTAssertEqual(moment.todayLink, "gather://widget/g/jansen/calendar/e0")
    XCTAssertFalse(moment.dayDone)
  }

  func testAfterMidnightTheSnapshotsTomorrowIsToday() {
    let moment = HomeMoment.at(at(0, 30, days: 1), snapshot: snapshot())!
    XCTAssertEqual(moment.day.date, "2026-12-19")
    XCTAssertNil(moment.next)
    XCTAssertNil(moment.day.dinner)
    XCTAssertEqual(moment.day.dinnerLink, "gather://widget/g/jansen/meal-planner/2026-12-19")
  }

  func testPastTomorrowItIsNeutral() {
    XCTAssertNil(HomeMoment.at(at(0, 1, days: 2), snapshot: snapshot()))
    XCTAssertNil(HomeMoment.at(at(23, 59, days: -1), snapshot: snapshot()))
  }

  func testADayWithNothingLeftPointsAtTomorrow() {
    let late = HomeMoment.at(at(23), snapshot: snapshot())!
    // The tasks are still open, so the day is not done.
    XCTAssertFalse(late.dayDone)
    let tomorrowLate = HomeMoment.at(at(22, days: 1), snapshot: snapshot())!
    XCTAssertTrue(tomorrowLate.dayDone)
    XCTAssertNil(tomorrowLate.tomorrowFirst)
    XCTAssertEqual(tomorrowLate.todayLink, "gather://widget/g/jansen/calendar/day/2026-12-19")
  }

  func testStaleAfterSixHours() {
    let fetched = at(8, 12)
    XCTAssertFalse(HomeMoment.at(at(14, 11), snapshot: snapshot(fetchedAt: fetched))!.stale)
    XCTAssertTrue(HomeMoment.at(at(14, 12), snapshot: snapshot(fetchedAt: fetched))!.stale)
  }

  func testTheTimelineMovesAtEveryChange() {
    let dates = HomeMoment.timeline(snapshot(), from: at(17, 58))
    XCTAssertEqual(
      dates,
      [
        at(17, 58),
        at(21),  // Ouderavond is over
        at(23, 42),  // stale
        at(0, days: 1),  // midnight
        at(10, days: 1),  // Tandarts is over
        at(0, days: 2),  // past the snapshot: neutral
      ])
    XCTAssertEqual(HomeMoment.timeline(nil, from: at(9)), [at(9)])
  }

  func testWordsFollowGathersLanguage() {
    let calendar = HomeMoment.calendar(zone)
    let nl = HomeWords(locale: "nl")
    let en = HomeWords(locale: "en")
    XCTAssertEqual(nl.weekday(at(12, days: -2), calendar: calendar), "wo 16 dec")
    XCTAssertEqual(en.weekday(at(12, days: -2), calendar: calendar), "Wed 16 Dec")
    XCTAssertEqual(nl.updated(at(17, 42), now: at(18), calendar: calendar), "Bijgewerkt 17:42")
    XCTAssertEqual(nl.updated(at(22, 10, days: -1), now: at(9), calendar: calendar), "Bijgewerkt gisteren 22:10")
    XCTAssertEqual(en.updated(at(22, 10, days: -4), now: at(9), calendar: calendar), "Updated 14 Dec 22:10")
    XCTAssertEqual(nl.tasks(2) + ", " + nl.overdueCount(1), "2 taken, 1 te laat")
    XCTAssertEqual(en.tasks(1), "1 task")
    XCTAssertEqual(nl.clock(570), "09:30")
    XCTAssertEqual(nl.more(6), "en 6 meer")
  }
}
