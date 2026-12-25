import { cronJobs } from 'convex/server'
import { internal } from './_generated/api'
import { PHOTO_ADDRESS_KEY_HOURS } from './lib/photoAddresses'

const crons = cronJobs()

// A new key for recipe photo addresses (APP-1039, `lib/photoAddresses.ts`).
// An interval cron first runs at deploy, so a fresh deployment has a key at
// once; an address lives one to two intervals.
crons.interval(
  'rotate photo address keys',
  { hours: PHOTO_ADDRESS_KEY_HOURS },
  internal.photoAddressKeys.rotate,
  {},
)

// Shared grocery aisle answers nothing backs any more (ADR-0049).
crons.daily(
  'prune grocery category cache',
  { hourUTC: 3, minuteUTC: 17 },
  internal.groceryCategories.prune,
  {},
)

// Checked grocery items beyond what Recent and the habits read (APP-404).
crons.daily(
  'prune checked groceries',
  { hourUTC: 3, minuteUTC: 47 },
  internal.groceryPrune.pruneCheckedGroceries,
  {},
)

// Avondoverzicht and Eten vanavond plan their next day as they send; this
// repairs a Member whose chain broke, from tomorrow on (APP-1261).
crons.daily(
  'plan daily pushes',
  { hourUTC: 2, minuteUTC: 23 },
  internal.notifications.planDailyPushes,
  {},
)

// Notes deleted more than 30 days ago leave Recently deleted for good (APP-346).
crons.daily(
  'purge deleted notes',
  { hourUTC: 4, minuteUTC: 7 },
  internal.notes.purgeExpired,
  {},
)

// Plan mijn week's proposals are kept for 24 hours (APP-319).
crons.hourly(
  'sweep expired meal plan drafts',
  { minuteUTC: 41 },
  internal.mealPlanDrafts.sweep,
  {},
)

// Home Assistant's hourly statistics, which it writes just after each hour
// (APP-495).
crons.hourly(
  'sync energy sources',
  { minuteUTC: 20 },
  internal.energySources.startSyncs,
  {},
)

// Home Assistant's corrections to hours already stored (APP-729), between two
// hourly syncs.
crons.daily(
  'pick up energy corrections',
  { hourUTC: 2, minuteUTC: 50 },
  internal.energySources.startSyncs,
  { lookback: true },
)

// Enelogic's meter readings (APP-497), every six hours: its free plan allows
// 500 API calls a month, and a sync costs one per measuring point.
crons.cron(
  'sync enelogic',
  '40 */6 * * *',
  internal.energySources.startSyncs,
  { kind: 'enelogic' },
)

// Day-ahead prices, published around 13:00 in Amsterdam (APP-493): 13:35 in
// summer, and in winter 12:35, whose retries carry on from there.
crons.daily(
  'fetch energy prices',
  { hourUTC: 11, minuteUTC: 35 },
  internal.energyPrices.startFetches,
  {},
)

// Subscribed calendars' iCal feeds (APP-332), about hourly.
crons.hourly(
  'refresh calendar subscriptions',
  { minuteUTC: 7 },
  internal.calendarSubscriptions.refreshAll,
  {},
)

// Recurring costs booked into a pot post their month (APP-327): the 1st,
// 05:23 or 06:23 in Amsterdam.
crons.monthly(
  'post recurring costs to pots',
  { day: 1, hourUTC: 4, minuteUTC: 23 },
  internal.recurringCosts.postDue,
  {},
)

export default crons
