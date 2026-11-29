/**
 * Subscribing to an iCal link (APP-332): a read-only calendar Gather fills
 * from a school's, a club's or a Google Calendar's feed, refreshed hourly
 * (`crons.ts`) and on Retry or pull-to-refresh.
 *
 * The link lives in `calendarFeeds`, read here only: no public function
 * returns it, a Member sees `feedHint`'s end of it. Fetching is fenced in
 * `lib/calendarFeeds.ts`. A refresh that fails keeps the events the last good
 * one left and records why, which the Calendars list shows as "Couldn't
 * update · last 09:00".
 */
import {
  CALENDAR_FEED_ERRORS,
  type CalendarFeedError,
  MAX_CALENDAR_SUBSCRIPTIONS,
} from '@gather/core/calendar'
import { addDays, todayIn } from '@gather/core/civil-date'
import { eventReminderKey } from '@gather/core/event-reminders'
import { type IcsImport, importIcs, parseIcs } from '@gather/core/ics'
import { type CalendarRefusalCode, calendarRefusal } from '@gather/core/refusals'
import { ConvexError, v } from 'convex/values'
import { internal } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import {
  type ActionCtx,
  action,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from './_generated/server'
import {
  calendarColorValidator,
  calendarOverrideValidator,
  eventRepeatValidator,
  exceptionsOf,
} from './lib/calendar'
import { feedUrl, fetchFeed, MAX_FEED_URL_LENGTH } from './lib/calendarFeeds'
import { syncEventReminder } from './lib/eventReminders'
import { requireGroupBySlug, requireInGroup } from './lib/groupAccess'
import { cancelScheduled } from './lib/notifications'
import { requireIdentity } from './lib/sharing'
import { literals } from './lib/validators'

/** The most events one subscription keeps; a year of a busy work calendar. */
const MAX_EVENTS = 1500
/** Events that ended longer ago than this are left out. */
const PAST_DAYS = 365
/** A Retry or pull-to-refresh within this of the last one does nothing. */
const REFRESH_COOLDOWN_MS = 60_000
/** The hourly refreshes start this far apart, so they do not all fetch at once. */
const STAGGER_MS = 3_000
const MAX_NAME_LENGTH = 100

function refusal(code: CalendarRefusalCode): never {
  throw new ConvexError(calendarRefusal(code))
}

const FEED_REFUSALS: Record<CalendarFeedError, CalendarRefusalCode> = {
  unreachable: 'feed-unreachable',
  'not-calendar': 'feed-not-calendar',
  'too-large': 'feed-too-large',
}

const importedEventValidator = v.object({
  externalUid: v.string(),
  title: v.string(),
  date: v.string(),
  endDate: v.optional(v.string()),
  allDay: v.boolean(),
  startMinutes: v.optional(v.number()),
  endMinutes: v.optional(v.number()),
  location: v.optional(v.string()),
  notes: v.optional(v.string()),
  repeat: v.optional(eventRepeatValidator),
  sourceTimeZone: v.optional(v.string()),
  exceptions: v.array(
    v.object({
      occurrenceDate: v.string(),
      cancelled: v.optional(v.literal(true)),
      override: v.optional(calendarOverrideValidator),
    }),
  ),
})

// -- What a Member calls -----------------------------------------------------

/**
 * Fetch a link once, before subscribing to it, and say what it holds: "32
 * events, 21 Dec to 18 Jul". Nothing is stored.
 */
export const preview = action({
  args: { groupSlug: v.string(), url: v.string() },
  returns: v.object({
    eventCount: v.number(),
    firstDate: v.optional(v.string()),
    lastDate: v.optional(v.string()),
  }),
  handler: async (ctx, args) => {
    // A connected app is refused here (ADR-0046): the queries it runs next
    // cannot tell their caller could fetch.
    await requireIdentity(ctx)
    const group = await ctx.runQuery(internal.calendarSubscriptions.groupFor, {
      groupSlug: args.groupSlug,
    })
    const url = linkOf(args.url)
    const today = todayIn(group.timeZone)
    const { events } = await load(url, group.timeZone, today)
    return {
      eventCount: events.length,
      firstDate: events[0]?.date,
      lastDate: events.reduce<string | undefined>(
        (last, event) => {
          const end = event.endDate ?? event.date
          return last === undefined || end > last ? end : last
        },
        undefined,
      ),
    }
  },
})

/** Subscribe the Group to a link: a new calendar, filled from it now. */
export const subscribe = action({
  args: {
    groupSlug: v.string(),
    name: v.string(),
    url: v.string(),
    color: v.optional(calendarColorValidator),
  },
  returns: v.id('calendars'),
  handler: async (ctx, args): Promise<Id<'calendars'>> => {
    await requireIdentity(ctx)
    const group = await ctx.runQuery(internal.calendarSubscriptions.groupFor, {
      groupSlug: args.groupSlug,
    })
    if (group.subscriptions >= MAX_CALENDAR_SUBSCRIPTIONS)
      refusal('too-many-subscriptions')
    const name = args.name.trim().slice(0, MAX_NAME_LENGTH)
    if (!name) refusal('titleRequired')
    const url = linkOf(args.url)
    const fetched = await fetchOrRefuse(url)
    const imported = importOrRefuse(
      fetched.text,
      group.timeZone,
      todayIn(group.timeZone),
      name,
    )
    return await ctx.runMutation(internal.calendarSubscriptions.create, {
      groupSlug: args.groupSlug,
      name,
      color: args.color,
      url,
      etag: fetched.etag,
      lastModified: fetched.lastModified,
      events: imported.events,
      syncedAt: Date.now(),
    })
  },
})

/** Retry, and pull-to-refresh: fetch a subscription again now. */
export const refresh = action({
  args: { groupSlug: v.string(), calendarId: v.id('calendars') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireIdentity(ctx)
    await ctx.runQuery(internal.calendarSubscriptions.subscriptionFor, args)
    await refreshCalendar(ctx, args.calendarId)
    return null
  },
})

// -- Internal ----------------------------------------------------------------

export const groupFor = internalQuery({
  args: { groupSlug: v.string() },
  returns: v.object({
    timeZone: v.optional(v.string()),
    subscriptions: v.number(),
  }),
  handler: async (ctx, args) => {
    const { group } = await requireGroupBySlug(ctx, args.groupSlug)
    const calendars = await ctx.db
      .query('calendars')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    return {
      timeZone: group.timeZone,
      subscriptions: calendars.filter(
        (calendar) => calendar.source === 'subscription',
      ).length,
    }
  },
})

/** The caller's subscription, refused as not found when it is not one. */
export const subscriptionFor = internalQuery({
  args: { groupSlug: v.string(), calendarId: v.id('calendars') },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { doc } = await requireInGroup(
      ctx,
      args.groupSlug,
      args.calendarId,
      calendarRefusal('not-found'),
    )
    if (doc.source !== 'subscription') refusal('not-found')
    return null
  },
})

export const create = internalMutation({
  args: {
    groupSlug: v.string(),
    name: v.string(),
    color: v.optional(calendarColorValidator),
    url: v.string(),
    etag: v.optional(v.string()),
    lastModified: v.optional(v.string()),
    events: v.array(importedEventValidator),
    syncedAt: v.number(),
  },
  returns: v.id('calendars'),
  handler: async (ctx, args) => {
    const { group, user } = await requireGroupBySlug(ctx, args.groupSlug)
    const calendars = await ctx.db
      .query('calendars')
      .withIndex('by_group', (q) => q.eq('groupId', group._id))
      .collect()
    // Checked again here: two subscribes at once both passed the action's.
    if (
      calendars.filter((calendar) => calendar.source === 'subscription')
        .length >= MAX_CALENDAR_SUBSCRIPTIONS
    )
      refusal('too-many-subscriptions')
    const calendarId = await ctx.db.insert('calendars', {
      groupId: group._id,
      name: args.name,
      source: 'subscription',
      createdBy: user._id,
      color: args.color ?? leastUsedColor(calendars),
      subscription: { lastSyncedAt: args.syncedAt, eventCount: 0 },
    })
    await ctx.db.insert('calendarFeeds', {
      calendarId,
      url: args.url,
      etag: args.etag,
      lastModified: args.lastModified,
      lastAttemptAt: args.syncedAt,
    })
    const calendar = (await ctx.db.get(calendarId))!
    await applyEvents(ctx, calendar, args.events)
    await ctx.db.patch(calendarId, {
      subscription: { lastSyncedAt: args.syncedAt, eventCount: args.events.length },
    })
    return calendarId
  },
})

/**
 * The link to fetch, and the start of this attempt; null when the calendar is
 * gone or a refresh started less than `REFRESH_COOLDOWN_MS` ago.
 */
export const beginRefresh = internalMutation({
  args: { calendarId: v.id('calendars'), now: v.number() },
  returns: v.union(
    v.null(),
    v.object({
      url: v.string(),
      etag: v.optional(v.string()),
      lastModified: v.optional(v.string()),
      timeZone: v.optional(v.string()),
      name: v.string(),
    }),
  ),
  handler: async (ctx, args) => {
    const calendar = await ctx.db.get(args.calendarId)
    if (calendar?.source !== 'subscription') return null
    const feed = await feedOf(ctx, calendar._id)
    if (!feed) return null
    if (
      feed.lastAttemptAt !== undefined &&
      args.now - feed.lastAttemptAt < REFRESH_COOLDOWN_MS
    )
      return null
    await ctx.db.patch(feed._id, { lastAttemptAt: args.now })
    const group = await ctx.db.get(calendar.groupId)
    return {
      url: feed.url,
      etag: feed.etag,
      lastModified: feed.lastModified,
      timeZone: group?.timeZone,
      name: calendar.name,
    }
  },
})

export const applyFeed = internalMutation({
  args: {
    calendarId: v.id('calendars'),
    events: v.array(importedEventValidator),
    etag: v.optional(v.string()),
    lastModified: v.optional(v.string()),
    syncedAt: v.number(),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const calendar = await ctx.db.get(args.calendarId)
    if (calendar?.source !== 'subscription') return null
    await applyEvents(ctx, calendar, args.events)
    const feed = await feedOf(ctx, calendar._id)
    if (feed)
      await ctx.db.patch(feed._id, {
        etag: args.etag,
        lastModified: args.lastModified,
      })
    await ctx.db.patch(calendar._id, {
      subscription: {
        lastSyncedAt: args.syncedAt,
        eventCount: args.events.length,
      },
    })
    return null
  },
})

/** Unchanged (304), or failed: the events stay as they are. */
export const recordResult = internalMutation({
  args: {
    calendarId: v.id('calendars'),
    syncedAt: v.optional(v.number()),
    error: v.optional(literals(CALENDAR_FEED_ERRORS)),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const calendar = await ctx.db.get(args.calendarId)
    if (calendar?.source !== 'subscription') return null
    const status = calendar.subscription ?? { eventCount: 0 }
    await ctx.db.patch(calendar._id, {
      subscription: args.error
        ? { ...status, lastError: args.error }
        : {
            eventCount: status.eventCount,
            lastSyncedAt: args.syncedAt ?? status.lastSyncedAt,
          },
    })
    return null
  },
})

/** The hourly refresh: every subscription, a few seconds apart. */
export const refreshAll = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const feeds = await ctx.db.query('calendarFeeds').take(5000)
    for (const [index, feed] of feeds.entries())
      await ctx.scheduler.runAfter(
        index * STAGGER_MS,
        internal.calendarSubscriptions.refreshFeed,
        { calendarId: feed.calendarId },
      )
    return null
  },
})

export const refreshFeed = internalAction({
  args: { calendarId: v.id('calendars') },
  returns: v.null(),
  handler: async (ctx, args) => {
    await refreshCalendar(ctx, args.calendarId)
    return null
  },
})

// -- Helpers -----------------------------------------------------------------

function linkOf(input: string): string {
  if (input.length > MAX_FEED_URL_LENGTH) refusal('feed-invalid-url')
  const url = feedUrl(input)
  if (!url) refusal('feed-invalid-url')
  return url
}

async function fetchOrRefuse(url: string) {
  const fetched = await fetchFeed(url)
  if (!fetched.ok) refusal(FEED_REFUSALS[fetched.error])
  if ('notModified' in fetched) refusal('feed-unreachable')
  return fetched
}

function importOrRefuse(
  text: string,
  timeZone: string | undefined,
  today: string,
  untitled: string,
): IcsImport {
  const parsed = parseIcs(text)
  if (!parsed) refusal('feed-not-calendar')
  return importIcs(parsed, {
    timeZone: timeZone ?? 'Europe/Amsterdam',
    from: addDays(today, -PAST_DAYS),
    limit: MAX_EVENTS,
    today,
    untitled,
  })
}

/** The upcoming events of a link, for the preview. */
async function load(url: string, timeZone: string | undefined, today: string) {
  const fetched = await fetchOrRefuse(url)
  // Only counted and dated here, so an untitled event needs no name.
  const imported = importOrRefuse(fetched.text, timeZone, today, '–')
  return {
    events: imported.events.filter(
      (event) => (event.endDate ?? event.date) >= today || event.repeat,
    ),
  }
}

async function refreshCalendar(ctx: ActionCtx, calendarId: Id<'calendars'>) {
  const now = Date.now()
  const feed = await ctx.runMutation(
    internal.calendarSubscriptions.beginRefresh,
    { calendarId, now },
  )
  if (!feed) return
  const fetched = await fetchFeed(feed.url, {
    etag: feed.etag,
    lastModified: feed.lastModified,
  })
  if (!fetched.ok)
    return await ctx.runMutation(internal.calendarSubscriptions.recordResult, {
      calendarId,
      error: fetched.error,
    })
  if ('notModified' in fetched)
    return await ctx.runMutation(internal.calendarSubscriptions.recordResult, {
      calendarId,
      syncedAt: now,
    })
  const today = todayIn(feed.timeZone, now)
  let imported: IcsImport | null
  try {
    const parsed = parseIcs(fetched.text)
    imported = parsed
      ? importIcs(parsed, {
          timeZone: feed.timeZone ?? 'Europe/Amsterdam',
          from: addDays(today, -PAST_DAYS),
          limit: MAX_EVENTS,
          today,
          untitled: feed.name,
        })
      : null
  } catch {
    imported = null
  }
  if (!imported)
    return await ctx.runMutation(internal.calendarSubscriptions.recordResult, {
      calendarId,
      error: 'not-calendar',
    })
  try {
    await ctx.runMutation(internal.calendarSubscriptions.applyFeed, {
      calendarId,
      events: imported.events,
      etag: fetched.etag,
      lastModified: fetched.lastModified,
      syncedAt: now,
    })
  } catch {
    // Most likely too much to write in one go; `too-large` stands for any
    // failure here. The last events stay, and the row says the refresh
    // failed. The marker names no link.
    console.error('calendar subscription: applying a refreshed feed failed')
    await ctx.runMutation(internal.calendarSubscriptions.recordResult, {
      calendarId,
      error: 'too-large',
    })
  }
}

async function feedOf(ctx: MutationCtx, calendarId: Id<'calendars'>) {
  return await ctx.db
    .query('calendarFeeds')
    .withIndex('by_calendar', (q) => q.eq('calendarId', calendarId))
    .unique()
}

function leastUsedColor(calendars: Doc<'calendars'>[]) {
  const order = ['home', 'kitchen', 'money', 'tasting'] as const
  const counts = new Map<string, number>(order.map((color) => [color, 0]))
  for (const calendar of calendars) {
    const color = calendar.color ?? 'home'
    counts.set(color, (counts.get(color) ?? 0) + 1)
  }
  return order.reduce((chosen, color) =>
    counts.get(color)! < counts.get(chosen)! ? color : chosen,
  )
}

type ImportedRow = (typeof importedEventValidator)['type']

/**
 * Make a subscription's events the feed's: insert the new ones, update the
 * changed ones by their UID (a revision on, so an open screen notices), and
 * delete the ones the feed no longer has.
 */
async function applyEvents(
  ctx: MutationCtx,
  calendar: Doc<'calendars'>,
  events: ImportedRow[],
) {
  const existing = await ctx.db
    .query('calendarEvents')
    .withIndex('by_calendar', (q) => q.eq('calendarId', calendar._id))
    .take(MAX_EVENTS * 2)
  const byUid = new Map(
    existing.flatMap((event) =>
      event.externalUid ? [[event.externalUid, event] as const] : [],
    ),
  )
  const kept = new Set<Id<'calendarEvents'>>()
  // Personal reminders follow in their own job (APP-333): a feed that
  // changes every event must still fit this transaction.
  const changed: Id<'calendarEvents'>[] = []
  const dropped: Id<'calendarEvents'>[] = []
  for (const event of events) {
    const { exceptions, ...rest } = event
    const fields = {
      calendarId: calendar._id,
      title: rest.title,
      date: rest.date,
      endDate: rest.endDate,
      allDay: rest.allDay,
      startMinutes: rest.startMinutes,
      endMinutes: rest.endMinutes,
      location: rest.location,
      notes: rest.notes,
      repeat: rest.repeat,
      externalUid: rest.externalUid,
      sourceTimeZone: rest.sourceTimeZone,
      assigneeIds: [],
    }
    const current = byUid.get(event.externalUid)
    let id: Id<'calendarEvents'>
    if (!current) {
      id = await ctx.db.insert('calendarEvents', {
        ...fields,
        createdBy: calendar.createdBy,
        revision: 0,
      })
    } else {
      id = current._id
      const stored = await exceptionsOf(ctx, id)
      const sameExceptions =
        canonical(stored.map(({ occurrenceDate, cancelled, override }) => ({ occurrenceDate, cancelled, override }))) ===
        canonical(exceptions)
      const sameFields = Object.entries(fields).every(
        ([key, value]) =>
          canonical(current[key as keyof typeof current]) === canonical(value),
      )
      if (!sameExceptions)
        for (const exception of stored) await ctx.db.delete(exception._id)
      if (!sameFields || !sameExceptions)
        await ctx.db.patch(id, {
          ...fields,
          revision: (current.revision ?? 0) + 1,
        })
      if (sameExceptions) {
        kept.add(id)
        // A personal reminder follows the feed's change (APP-333).
        if (!sameFields) changed.push(id)
        continue
      }
    }
    kept.add(id)
    for (const exception of exceptions)
      await ctx.db.insert('calendarEventExceptions', {
        groupId: calendar.groupId,
        eventId: id,
        occurrenceDate: exception.occurrenceDate,
        cancelled: exception.cancelled,
        override: exception.override,
      })
    if (current) changed.push(id)
  }
  for (const event of existing) {
    if (kept.has(event._id)) continue
    dropped.push(event._id)
    for (const exception of await exceptionsOf(ctx, event._id))
      await ctx.db.delete(exception._id)
    await ctx.db.delete(event._id)
  }
  if (changed.length > 0 || dropped.length > 0)
    await ctx.scheduler.runAfter(
      0,
      internal.calendarSubscriptions.syncFeedReminders,
      { changed, dropped },
    )
}

/**
 * Per call of `syncFeedReminders`: at most so many events, and so many rows
 * (a requeue is about eight reads), so a page fits one transaction.
 */
const FEED_REMINDER_EVENTS = 200
const FEED_REMINDER_ROWS = 300

/**
 * After a refresh, the personal reminders of the events it changed or dropped
 * (APP-333). A subscribed event has nobody on it, so its reminders are the
 * rows people made: requeued for a changed event, withdrawn and deleted for a
 * dropped one. A page at a time, dropped first; the rest goes to the next
 * call, and every call finishes at least one event.
 */
export const syncFeedReminders = internalMutation({
  args: {
    changed: v.array(v.id('calendarEvents')),
    dropped: v.array(v.id('calendarEvents')),
    // Events per call, at most the default; tests use a small one to page.
    batch: v.optional(v.number()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const limit = Math.max(
      1,
      Math.min(FEED_REMINDER_EVENTS, Math.floor(args.batch ?? FEED_REMINDER_EVENTS)),
    )
    const work = [
      ...args.dropped.map((eventId) => ({ eventId, dropped: true })),
      ...args.changed.map((eventId) => ({ eventId, dropped: false })),
    ]
    let done = 0
    let rowsSeen = 0
    while (done < work.length && done < limit && rowsSeen < FEED_REMINDER_ROWS) {
      const { eventId, dropped } = work[done]!
      const rows = await ctx.db
        .query('calendarEventReminders')
        .withIndex('by_event_user', (q) => q.eq('eventId', eventId))
        .collect()
      for (const row of rows)
        if (dropped) {
          await cancelScheduled(ctx, row.userId, eventReminderKey(eventId))
          await ctx.db.delete(row._id)
        } else await syncEventReminder(ctx, eventId, row.userId)
      rowsSeen += rows.length
      done++
    }
    const rest = work.slice(done)
    if (rest.length > 0)
      await ctx.scheduler.runAfter(
        0,
        internal.calendarSubscriptions.syncFeedReminders,
        {
          changed: rest.filter((each) => !each.dropped).map((each) => each.eventId),
          dropped: rest.filter((each) => each.dropped).map((each) => each.eventId),
          batch: args.batch,
        },
      )
    return null
  },
})

/** JSON with keys in order and undefined left out, to compare stored rows. */
function canonical(value: unknown): string {
  return JSON.stringify(value ?? null, (_, each) =>
    each && typeof each === 'object' && !Array.isArray(each)
      ? Object.fromEntries(
          Object.entries(each)
            .filter(([, inner]) => inner !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : each,
  )
}
