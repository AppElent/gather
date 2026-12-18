/**
 * What a paired watch reads (APP-653). Internal, one query per Module, called
 * by `lib/watchHttp.ts` with the hash of the watch's key; each resolves the key
 * and the Membership again (`lib/watchAccess.ts`).
 *
 * The watch keeps the last answer and draws it offline, so an answer holds what
 * a screen shows and no more: ids, words and numbers, no file URLs. Words of
 * the app (an aisle, a unit, a meal's slot) travel as their ids and the watch
 * says them in its own language.
 */
import {
  filterCalendarEvents,
  orderForDay,
} from '@gather/core/calendar'
import { addDays, clockIn } from '@gather/core/civil-date'
import {
  amsterdamDayOf,
  averageEnergyPrice,
  cheapestEnergyBlock,
  judgeEnergyPrice,
} from '@gather/core/energy'
import { aisleOrder } from '@gather/core/groceries'
import {
  aisleOf,
  aisleSections,
  checkedOncePerName,
  inCheckedSection,
  onShoppingList,
} from '@gather/core/grocery-list'
import { compareLoyaltyCards } from '@gather/core/loyalty-cards'
import { MEAL_SLOTS } from '@gather/core/meal-planner'
import { noteMarkdownText } from '@gather/core/note-markdown'
import { retailerCardName } from '@gather/core/retailer-card-names'
import { bySmartOrder, inSmartList } from '@gather/core/smart-lists'
import { taskOverdue } from '@gather/core/task-dates'
import { v } from 'convex/values'
import type { Doc } from './_generated/dataModel'
import { internalQuery, type QueryCtx } from './_generated/server'
import { clockOnDate, occurrencesIn } from './lib/calendar'
import { computeEnergyDay, importSourceOf } from './lib/energyDay'
import { priceDay } from './lib/energyPriceDay'
import { priceFeedOf } from './lib/energyPriceRows'
import { primarySiteOf } from './lib/energyUsage'
import { isGroceryList, OPEN_ITEMS_SCAN_LIMIT } from './lib/groceryCategories'
import { EXCERPT_MAX, takeNotes } from './lib/noteSearch'
import { dueTimeZone } from './lib/taskDueTime'
import { completionDay, withEverChecked } from './lib/taskRepeat'
import {
  resolveWatch,
  type WatchCaller,
  watchGroceryList,
} from './lib/watchAccess'
import { withLiveRecipe } from './mealPlan'

/** Checked items, tasks and cards a watch is sent at most. */
export const WATCH_ROWS = 200

const args = { keyHash: v.string() }

/**
 * A read that depends on the day also takes the moment it was asked, from the
 * HTTP action: `Date.now()` inside a cached query would keep yesterday's
 * answer past midnight until the rows change (APP-991).
 */
const dayArgs = { keyHash: v.string(), now: v.number() }

/** The version of each Module's answer; it moves when a shape changes. */
export const WATCH_MODULES = {
  groceries: 1,
  today: 1,
  cards: 1,
  energy: 1,
} as const

async function openGroceries(ctx: QueryCtx, list: Doc<'taskLists'>) {
  return await ctx.db
    .query('tasks')
    .withIndex('by_list_and_done', (q) =>
      q.eq('listId', list._id).eq('done', false),
    )
    .take(OPEN_ITEMS_SCAN_LIMIT)
}

/**
 * The open items the grocery list shows: a repeating item checked off waits
 * for its next due date off the list (APP-520).
 */
async function onGroceryList(
  ctx: QueryCtx,
  list: Doc<'taskLists'>,
  today: string,
) {
  return (await withEverChecked(ctx, await openGroceries(ctx, list))).filter(
    (task) => onShoppingList(task, today),
  )
}

async function checkedGroceries(ctx: QueryCtx, list: Doc<'taskLists'>) {
  const clearedAt = list.checkedClearedAt ?? null
  const rows = await ctx.db
    .query('tasks')
    .withIndex('by_list_and_done_at', (q) => {
      const own = q.eq('listId', list._id)
      return clearedAt === null ? own : own.gt('doneAt', clearedAt)
    })
    .order('desc')
    .take(WATCH_ROWS)
  return rows.filter((task) => inCheckedSection(task, clearedAt))
}

/** The caller's calendars' events on a day, as their own agenda shows them. */
async function eventsOn(
  ctx: QueryCtx,
  { group, membership }: WatchCaller,
  date: string,
) {
  const calendars = await ctx.db
    .query('calendars')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  // Repeating events on that day and multi-day ones that run through it
  // (APP-330, 331), each with its times on that day.
  const perCalendar = await Promise.all(
    calendars.map((calendar) =>
      occurrencesIn(ctx, calendar, date, addDays(date, 1)),
    ),
  )
  return orderForDay(
    filterCalendarEvents(
      perCalendar.flat(),
      membership.hiddenCalendarIds ?? [],
      membership.calendarPeopleFilter ?? null,
    ),
    date,
  )
    .slice(0, WATCH_ROWS)
    .map((event) => {
      const times = clockOnDate(event, date)
      return {
        id: event.id,
        title: event.title,
        allDay: event.allDay,
        startMinutes: times?.startMinutes,
        endMinutes:
          times?.endMinutes === undefined
            ? undefined
            : Math.min(times.endMinutes, 1439),
        location: event.location,
        color: event.color,
        /** A tapped event shows its time, place and calendar (APP-656). */
        calendarName: event.calendarName,
      }
    })
}

/** Open tasks due today or before, as the phone's Today list has them. */
async function tasksDue(
  ctx: QueryCtx,
  caller: WatchCaller,
  today: string,
  now: number,
) {
  // A timed task is overdue once the Group's clock is past it (APP-1259).
  const clock = { today, time: clockIn(dueTimeZone(caller.group), now) }
  const { group, user } = caller
  const lists = await ctx.db
    .query('taskLists')
    .withIndex('by_group', (q) => q.eq('groupId', group._id))
    .collect()
  const scope = { today, me: user._id as string }
  const perList = await Promise.all(
    lists
      .filter((list) => list.provider === 'local')
      .map(async (list) => {
        const of = {
          kind: list.kind ?? ('plain' as const),
          grocery: isGroceryList(group, list),
        }
        const tasks = (await openGroceries(ctx, list))
          .filter((task) => inSmartList('today', task, of, scope))
          .sort(bySmartOrder)
        return { list, tasks }
      }),
  )
  const due = perList
    .flatMap(({ tasks, list }) => tasks.map((task) => ({ task, list })))
    .sort((a, b) => bySmartOrder(a.task, b.task))
    .slice(0, WATCH_ROWS)
  return {
    due,
    clock,
    taskLists: perList
      .filter(({ list }) => !isGroceryList(group, list))
      .sort((a, b) => a.list.order - b.list.order)
      .map(({ list, tasks }) => ({
        id: list._id,
        name: list.name,
        open: tasks.length,
        overdue: tasks.filter((task) => taskOverdue(task, clock)).length,
        first: tasks[0]?.title ?? null,
      })),
  }
}

/** What each Module holds, for the watch's start list. */
export const modules = internalQuery({
  args: dayArgs,
  handler: async (ctx, { keyHash, now }) => {
    const caller = await resolveWatch(ctx, keyHash)
    if (!caller.ok) return caller
    const list = await watchGroceryList(ctx, caller)
    const today = completionDay(undefined, caller.group.timeZone, now)
    const cards = await ctx.db
      .query('loyaltyCards')
      .withIndex('by_group', (q) => q.eq('groupId', caller.group._id))
      .take(WATCH_ROWS)
    return {
      ok: true as const,
      data: {
        version: 1,
        group: { name: caller.group.name },
        modules: [
          {
            id: 'groceries' as const,
            version: WATCH_MODULES.groceries,
            open: list ? (await onGroceryList(ctx, list, today)).length : 0,
          },
          {
            id: 'today' as const,
            version: WATCH_MODULES.today,
            events: (await eventsOn(ctx, caller, today)).length,
            tasks: (await tasksDue(ctx, caller, today, now)).due.length,
          },
          {
            id: 'cards' as const,
            version: WATCH_MODULES.cards,
            cards: cards.length,
          },
          {
            id: 'energy' as const,
            version: WATCH_MODULES.energy,
            /** Whether the Group has an address Energy can price. */
            address: (await primarySiteOf(ctx, caller.group._id)) !== null,
          },
        ],
      },
    }
  },
})

/** The watch's grocery list: open items by aisle, then what is in the basket. */
export const groceries = internalQuery({
  args: dayArgs,
  handler: async (ctx, { keyHash, now }) => {
    const caller = await resolveWatch(ctx, keyHash)
    if (!caller.ok) return caller
    const list = await watchGroceryList(ctx, caller)
    const today = completionDay(undefined, caller.group.timeZone, now)
    const open = list ? await onGroceryList(ctx, list, today) : []
    open.sort((a, b) => a.order - b.order)
    const checked = list ? await checkedGroceries(ctx, list) : []
    const item = (task: Doc<'tasks'>) => ({
      id: task._id,
      title: task.title,
      quantity: task.quantity ?? null,
      unit: task.unit ?? null,
      note: task.notes ?? null,
      // So an item put back from the basket offline returns to its aisle.
      aisle: aisleOf(task),
    })
    return {
      ok: true as const,
      data: {
        version: WATCH_MODULES.groceries,
        list: list ? { id: list._id, name: list.name } : null,
        /** Every aisle in the list's order, for an aisle the watch fills offline. */
        aisleOrder: aisleOrder(list?.aisleOrder),
        sections: aisleSections(open, list?.aisleOrder).map((section) => ({
          aisle: section.aisle,
          items: section.tasks.map(item),
        })),
        checked: checkedOncePerName([...open, ...checked], checked).map(item),
      },
    }
  },
})

/** Today: appointments, then tasks, then meals; and tomorrow's first. */
export const today = internalQuery({
  args: dayArgs,
  handler: async (ctx, { keyHash, now }) => {
    const caller = await resolveWatch(ctx, keyHash)
    if (!caller.ok) return caller
    const { group } = caller
    const date = completionDay(undefined, group.timeZone, now)
    const { due, taskLists, clock } = await tasksDue(ctx, caller, date, now)
    const nextDate = addDays(date, 1)
    const pins = await takeNotes(
      ctx.db
        .query('notes')
        .withIndex('by_group_and_pinned_and_deletedAt_and_updatedAt', (q) =>
          q
            .eq('groupId', group._id)
            .eq('pinned', true)
            .eq('deletedAt', undefined),
        )
        .order('desc'),
      { count: WATCH_ROWS, bytes: 2 * 1024 * 1024 },
    )
    const dinner = await ctx.db
      .query('plannedDinners')
      .withIndex('by_group_date', (q) =>
        q.eq('groupId', group._id).eq('date', nextDate),
      )
      .filter((q) => q.eq(q.field('slot'), 'dinner'))
      .first()
    const meals = await Promise.all(
      (
        await ctx.db
          .query('plannedDinners')
          .withIndex('by_group_date', (q) =>
            q.eq('groupId', group._id).eq('date', date),
          )
          .collect()
      // The watch draws no photo, so none is signed.
      ).map((meal) => withLiveRecipe(ctx, group._id, meal, async () => null)),
    )
    return {
      ok: true as const,
      data: {
        version: WATCH_MODULES.today,
        date,
        timeZone: group.timeZone ?? 'Europe/Amsterdam',
        events: await eventsOn(ctx, caller, date),
        taskLists,
        pinnedNotes: pins.map((note) => {
          const plain = noteMarkdownText(note.body)
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .join(', ')
          const chars = Array.from(plain)
          return {
            id: note._id,
            title: note.title,
            excerpt:
              chars.length > EXCERPT_MAX
                ? chars.slice(0, EXCERPT_MAX - 1).join('') + '…'
                : plain,
          }
        }),
        nextDinner: {
          date: nextDate,
          title: dinner
            ? (await withLiveRecipe(ctx, group._id, dinner, async () => null))
                .title
            : null,
        },
        tasks: due.map(({ task, list }) => ({
          id: task._id,
          title: task.title,
          listName: list.name,
          /** Sent back as `occurrence` with `task.done`. */
          dueDate: task.dueDate ?? null,
          /** HH:MM on the Group's clock, or null for all day (APP-1259). */
          dueTime: task.dueTime ?? null,
          overdue: taskOverdue(task, clock),
          repeats: task.repeat !== undefined,
          note: task.notes ?? null,
        })),
        meals: meals
          .sort(
            (a, b) => MEAL_SLOTS.indexOf(a.slot) - MEAL_SLOTS.indexOf(b.slot),
          )
          .map((meal) => ({
            id: meal._id,
            slot: meal.slot,
            title: meal.title,
          })),
        tomorrow: (await eventsOn(ctx, caller, nextDate))[0] ?? null,
      },
    }
  },
})

/** The Group's cards in its order; `lib/watchHttp.ts` adds the barcodes. */
export const cards = internalQuery({
  args,
  handler: async (ctx, { keyHash }) => {
    const caller = await resolveWatch(ctx, keyHash)
    if (!caller.ok) return caller
    const rows = await ctx.db
      .query('loyaltyCards')
      .withIndex('by_group', (q) => q.eq('groupId', caller.group._id))
      .take(WATCH_ROWS)
    return {
      ok: true as const,
      data: {
        version: WATCH_MODULES.cards,
        cards: rows.sort(compareLoyaltyCards).map((card) => ({
          id: card._id,
          storeName: card.storeName,
          catalogKey: card.catalogKey ?? null,
          /** The programme's card name for the widget (APP-1194), from core, not the Catalog. */
          cardName: retailerCardName(card.catalogKey),
          brandColor: card.brandColor ?? null,
          holder: card.holder ?? null,
          number: card.cardNumber,
          format: card.barcodeFormat,
        })),
      },
    }
  },
})

/**
 * One day of electricity prices as the watch's widgets draw it (APP-1102):
 * each hour with its judgement against the day's average, and the day's
 * cheapest block of hours. The watch makes one timeline entry per hour from
 * it, so the widget moves on without the network.
 */
function watchPriceDay(day: NonNullable<Awaited<ReturnType<typeof priceDay>>>) {
  const average = averageEnergyPrice(day.hours) ?? 0
  const cheapest = cheapestEnergyBlock(day.hours)
  return {
    day: day.day,
    average,
    cheapest: cheapest ? { start: cheapest.start, end: cheapest.end } : null,
    hours: day.hours.map((hour) => ({
      start: hour.start,
      price: hour.price,
      judgement: judgeEnergyPrice(hour.price, average).judgement,
    })),
  }
}

const HOUR_MS = 3_600_000

/**
 * Today's usage and costs so far as the watch's second Energy page draws them
 * (APP-1316): the phone's day (`lib/energyDay.ts`), hour by hour. Null without
 * an electricity meter, and then the watch has no such page. Of the source
 * only its label and last sync leave the server.
 */
async function watchUsageDay(
  ctx: QueryCtx,
  site: Doc<'energySites'>,
  day: string,
) {
  const { channels, hasHourly, days, hours } = await computeEnergyDay(
    ctx,
    site,
    day,
    day,
  )
  const total = days[0]
  if (!channels.gridImport || !total) return null
  // Part of today's use came in with another day's row (APP-1513): the day
  // has no total of its own, so the page is left out.
  if (total.usageCounted && !total.usageMeasured) return null
  const source = await importSourceOf(ctx, site)
  // Hours after the grid meter went silent have no use yet.
  const last = hours.filter((hour) => hour.usageMeasured).at(-1)
  return {
    day,
    /** False: typed meter readings only, which have no hours. */
    hasHourly,
    /** The end of the last hour with its use; null while today has none. */
    throughHour: last ? last.hourStart + HOUR_MS : null,
    channels: {
      solar: channels.solar,
      battery: channels.battery,
      gridExport: channels.gridExport,
      gas: channels.gas,
    },
    consumptionKwh: total.consumptionKwh,
    importKwh: total.importKwh,
    exportKwh: total.exportKwh,
    costCents:
      total.costStatus === 'ok' ? (total.cost?.totalCents ?? null) : null,
    costStatus: total.costStatus,
    hours: hours.map((hour) => ({
      start: hour.hourStart,
      // Never below zero, as the phone's chart draws it.
      consumptionKwh: hour.usageMeasured
        ? Math.max(0, hour.consumptionKwh)
        : null,
      solarKwh: hour.solarKwh,
    })),
    source: source?.label ?? null,
    updatedAt: source?.lastSyncedAt ?? null,
  }
}

/**
 * The address's electricity prices per hour today and tomorrow, as Prices
 * shows them (`lib/energyPriceDay.ts`): all-in with a dynamic contract, else
 * the market price. A day that is not complete is null; `address` is false
 * while the Group has none. Days are Amsterdam days, as every price is.
 * `usage` is today's usage so far.
 */
export const energy = internalQuery({
  args: dayArgs,
  handler: async (ctx, { keyHash, now }) => {
    const caller = await resolveWatch(ctx, keyHash)
    if (!caller.ok) return caller
    const site = await primarySiteOf(ctx, caller.group._id)
    if (!site)
      return {
        ok: true as const,
        data: {
          version: WATCH_MODULES.energy,
          address: false,
          basis: null,
          today: null,
          tomorrow: null,
          usage: null,
        },
      }
    const [feed, contracts] = await Promise.all([
      priceFeedOf(ctx, site._id),
      ctx.db
        .query('energyContracts')
        .withIndex('by_site_validFrom', (q) => q.eq('siteId', site._id))
        .collect(),
    ])
    const day = amsterdamDayOf(now)
    const [today, tomorrow, usage] = await Promise.all([
      priceDay(ctx, feed, contracts, day),
      priceDay(ctx, feed, contracts, addDays(day, 1)),
      watchUsageDay(ctx, site, day),
    ])
    return {
      ok: true as const,
      data: {
        version: WATCH_MODULES.energy,
        address: true,
        /** `market`: no dynamic contract, so a price excl. VAT and taxes. */
        basis: today?.basis ?? tomorrow?.basis ?? null,
        today: today ? watchPriceDay(today) : null,
        tomorrow: tomorrow ? watchPriceDay(tomorrow) : null,
        usage,
      },
    }
  },
})
