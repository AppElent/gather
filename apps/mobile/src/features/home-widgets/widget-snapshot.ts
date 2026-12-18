/**
 * The snapshot the iPhone's Home Screen and Lock Screen widgets draw
 * (APP-1256): `widgets.snapshot`'s answer, with what only the phone knows
 * added. The widgets read it in `targets/widgets/core/HomeSnapshot.swift`
 * (`HomeSnapshot`); the keys here and there must match.
 *
 * Every tap target is a full link built here, with `notificationPath`, so the
 * widget never spells an address of its own: `<scheme>://widget/g/<slug>/…`,
 * which `src/shell/widgetLink.ts` opens in its Group.
 */
import type { Locale } from '@gather/core/i18n'
import {
  type NotificationTarget,
  notificationPath,
} from '@gather/core/notifications'
import { deviceTimeZone } from '@gather/core/time-zones'
import type { FunctionReturnType } from 'convex/server'

import type { api } from '../../convex/api'

export type WidgetAnswer = NonNullable<
  FunctionReturnType<typeof api.widgets.snapshot>
>

/** The shape's version; the widgets draw only the ones they know. */
export const HOME_SNAPSHOT_VERSION = 1

export interface HomeSnapshotInput {
  answer: WidgetAnswer
  /**
   * The Group's zone, absent for the phone's own: the zone `useGroupToday`
   * counts the day in, so the widget's "today" is the snapshot's.
   */
  group: { slug: string; name: string; timeZone?: string }
  /** How many Groups the Member is in: the name shows only with two or more. */
  groupCount: number
  locale: Locale
  /** The app's URL scheme: `gather`, `gather-preview` or `gather-dev`. */
  scheme: string
  /** When the answer was current, in ms. */
  fetchedAt: number
}

export function homeSnapshot({
  answer,
  group,
  groupCount,
  locale,
  scheme,
  fetchedAt,
}: HomeSnapshotInput) {
  const link = (target: NotificationTarget) =>
    `${scheme}://widget${notificationPath(group.slug, target)}`
  return {
    version: HOME_SNAPSHOT_VERSION,
    fetchedAt,
    locale,
    timeZone: group.timeZone ?? deviceTimeZone(),
    group: { name: group.name, showName: groupCount > 1 },
    days: answer.days.map((day) => ({
      date: day.date,
      events: day.events.map((event) => ({
        title: event.title,
        allDay: event.allDay,
        startMinutes: event.startMinutes,
        endMinutes: event.endMinutes,
        color: event.color,
        link: link(
          event.occurrenceDate
            ? { type: 'occurrence', id: event.id, day: event.occurrenceDate }
            : { type: 'event', id: event.id },
        ),
      })),
      tasks: day.tasks.map((task) => ({
        title: task.title,
        overdue: task.overdue,
        link: link({ type: 'task', id: task.id }),
      })),
      taskCount: day.taskCount,
      overdueCount: day.overdueCount,
      dinner: day.dinner && { title: day.dinner.title },
      // A recipe opens itself; a meal without one, or none, the planner's day.
      dinnerLink: day.dinner?.recipeId
        ? link({ type: 'recipe', id: day.dinner.recipeId })
        : link({ type: 'mealPlannerDay', day: day.date }),
      calendarLink: link({ type: 'calendarDay', day: day.date }),
    })),
    groceries: answer.groceries && {
      ...answer.groceries,
      link: link({ type: 'groceries' }),
    },
  }
}

export type HomeSnapshot = ReturnType<typeof homeSnapshot>
