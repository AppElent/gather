/**
 * The validators behind push notifications (APP-298), apart from the code that
 * sends them so the schema can import them without importing the scheduler.
 */
import { v } from 'convex/values'

/** Phones one person may register; the least recently seen goes first. */
export const MAX_DEVICES = 10

export const notificationKindValidator = v.union(
  v.literal('taskReminder'),
  v.literal('taskAssignment'),
  v.literal('eventReminder'),
  v.literal('eventAssignment'),
  v.literal('energyCheapestHours'),
  // APP-1261: Avondoverzicht and Eten vanavond.
  v.literal('eveningBriefing'),
  v.literal('dinnerNudge'),
)

/** The record a notification opens, by id; its title is read when it sends. */
export const notificationTargetValidator = v.union(
  v.object({ type: v.literal('task'), id: v.id('tasks') }),
  v.object({
    type: v.literal('event'),
    id: v.id('calendarEvents'),
    // The occurrence of a repeating event a reminder is for (APP-333), by
    // the date it originally fell on.
    occurrenceDate: v.optional(v.string()),
  }),
  /** Energy › Prices on a day (APP-499): `YYYY-MM-DD`, Amsterdam time. */
  v.object({ type: v.literal('energyPrices'), day: v.string() }),
  /**
   * The evening briefing (APP-1261): Calendar's agenda on `day`, the
   * `YYYY-MM-DD` it is about (tomorrow), in the Group's time zone.
   */
  v.object({ type: v.literal('calendarDay'), day: v.string() }),
  /**
   * Eten vanavond (APP-1261): the dinner on `day` (today, Group time). It
   * opens that dinner's recipe, or the Meal planner on `day` without one,
   * decided when it sends.
   */
  v.object({ type: v.literal('dinner'), day: v.string() }),
)

/**
 * What a caller asks to send. It names the record rather than copying it, so
 * a send reads the record as it is then: renamed, moved or deleted.
 */
export const notificationPayloadValidator = v.union(
  v.object({
    kind: notificationKindValidator,
    groupId: v.id('groups'),
    target: notificationTargetValidator,
  }),
  v.object({
    kind: v.literal('kitReview'),
    groupId: v.id('groups'),
    membershipId: v.id('memberships'),
    labelDay: v.string(),
    target: v.object({ type: v.literal('kitBatch'), id: v.id('kitBatches') }),
  }),
)

/** A person's switches; absent means on (`resolveSwitches` in core). */
export const notificationSwitchesValidator = v.object({
  taskReminders: v.optional(v.boolean()),
  taskAssignments: v.optional(v.boolean()),
  eventReminders: v.optional(v.boolean()),
  eventAssignments: v.optional(v.boolean()),
})

export const pushPlatformValidator = v.union(
  v.literal('ios'),
  v.literal('android'),
)

export const pushLocaleValidator = v.union(v.literal('en'), v.literal('nl'))

/**
 * A Member's cheapest-hours push in one Group (APP-499): `blockHours` 1 to 4
 * (`isEnergyCheapestPush` in core). Absent means off.
 */
export const energyCheapestPushValidator = v.object({
  blockHours: v.number(),
  includeNegative: v.boolean(),
})

/**
 * A Member's Avondoverzicht or Eten vanavond in one Group (APP-1261):
 * `minutes` after midnight in the Group's zone, a multiple of 15 in 0–1425
 * (`isDailyPushMinutes` in core). `enabled` sits beside it so turning the
 * push off and on again keeps the time. Absent means off.
 */
export const dailyPushValidator = v.object({
  enabled: v.boolean(),
  minutes: v.number(),
})

/** Minutes before an event, or `off` (APP-333, `@gather/core/event-reminders`). */
export const eventReminderSettingValidator = v.union(
  v.number(),
  v.literal('off'),
)
