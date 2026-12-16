import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import {
  alice,
  seedGroup,
  seedMember,
  testConvexWithLimits,
} from '../test/convexHarness'
import { api } from './_generated/api'
import { clearKitMember, syncKitBatch, syncKitGroup } from './lib/kitReminders'
import { fireScheduled } from './lib/notifications'
import { SAMPLE_LABEL } from './lib/seed/sampleRun'

const DAY = '2027-04-04'
// Clocks go forward on 28 March. 09:00 Amsterdam is 07:00 UTC.
const DUE = Date.parse('2027-03-28T07:00:00Z')
const sent: { title: string; body: string; data: { url: string } }[] = []

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(Date.parse('2027-03-26T06:00:00Z'))
  sent.length = 0
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
    if (url.endsWith('/push/getReceipts')) return Response.json({ data: {} })
    const messages = JSON.parse(String(init.body)) as typeof sent
    sent.push(...messages)
    return Response.json({
      data: messages.map((_, i) => ({ status: 'ok', id: 'ticket' + i })),
    })
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

async function world() {
  const t = testConvexWithLimits()
  const ids = await t.run(async (ctx) => {
    const userId = await ctx.db.insert('users', {
      clerkId: alice.subject,
      name: alice.name,
      email: alice.email,
    })
    const groupId = await seedGroup(ctx, {
      name: 'Private household',
      slug: 'home',
      timeZone: 'Europe/Amsterdam',
    })
    const memberId = await seedMember(ctx, groupId, userId, 'admin')
    await ctx.db.patch(memberId, { kitReminders: true })
    const device = await ctx.db.insert('pushDevices', {
      userId,
      token: 'ExponentPushToken[test]',
      platform: 'ios',
      locale: 'nl',
      updatedAt: Date.now(),
    })
    const itemId = await ctx.db.insert('kitItems', {
      groupId,
      name: 'Private item',
      unit: 'l',
      targetMilli: 12000,
      revision: 1,
    })
    const batch = {
      groupId,
      itemId,
      dateKind: 'bestBefore' as const,
      labelDay: DAY,
      quantityMilli: 6000,
      place: 'Private place',
      revision: 1,
    }
    const batchId = await ctx.db.insert('kitBatches', batch)
    await syncKitBatch(ctx, batchId)
    return { userId, memberId, device, groupId, itemId, batchId, batch }
  })
  const jobs = () =>
    t.run((ctx) => ctx.db.query('scheduledNotifications').collect())
  const receipts = () => t.run((ctx) => ctx.db.query('kitNotices').collect())
  async function advance(at: number) {
    await vi.advanceTimersByTimeAsync(at - Date.now())
    await t.finishInProgressScheduledFunctions()
    await vi.advanceTimersByTimeAsync(1)
    await t.finishInProgressScheduledFunctions()
  }
  return { t, ...ids, jobs, receipts, advance }
}

test('09:00 local across DST, partial use, retry and restoring the same date deliver once', async () => {
  const { t, batchId, jobs, receipts, advance, groupId } = await world()
  const pending = await jobs()
  expect(pending).toMatchObject([{ at: DUE }])
  await t.run(async (ctx) => {
    await ctx.db.patch(batchId, { quantityMilli: 4000 })
    await syncKitBatch(ctx, batchId)
  })
  expect(await jobs()).toEqual(pending)
  await advance(DUE)
  expect(sent).toEqual([
    expect.objectContaining({
      title: 'Noodpakket',
      data: { url: `/g/home/emergency-kit/batch/${batchId}` },
    }),
  ])
  expect(JSON.stringify(sent)).not.toContain('Private')
  expect(await receipts()).toMatchObject([{ batchId, labelDay: DAY }])
  await t.run(async (ctx) => {
    const row = pending[0]
    if (!row) throw new Error('missing original schedule')
    expect(await fireScheduled(ctx, row._id, row.generation)).toBe(0)
    await ctx.db.patch(groupId, { kitLeadDays: 3 })
    await ctx.db.patch(batchId, { labelDay: '2027-04-05' })
    await syncKitBatch(ctx, batchId)
  })
  expect(await jobs()).toHaveLength(1)
  await t.run(async (ctx) => {
    await ctx.db.patch(batchId, { labelDay: DAY })
    await syncKitBatch(ctx, batchId)
  })
  expect(await jobs()).toHaveLength(0)
  expect(sent).toHaveLength(1)
})

test('changing zone or lead time replaces the same job; removing the zone cancels it', async () => {
  const { t, jobs, groupId } = await world()
  const actor = t.withIdentity(alice)
  await actor.mutation(api.emergencyKit.settings, {
    expectedGroupId:groupId,
    groupSlug: 'home',
    leadDays: 8,
    expectedLeadDays: 7,
    reminders: true,
    expectedReminders: true,
  })
  expect(await jobs()).toMatchObject([
    { generation: 1, at: Date.parse('2027-03-27T08:00:00Z') },
  ])
  await actor.mutation(api.groups.setTimeZone, {
    groupId,
    timeZone: 'America/New_York',
  })
  expect(await jobs()).toMatchObject([
    { generation: 2, at: Date.parse('2027-03-27T13:00:00Z') },
  ])
  await actor.mutation(api.groups.setTimeZone, { groupId, timeZone: null })
  expect(await jobs()).toEqual([])
})

test.each(['zero', 'unknown', 'none', 'opt-out', 'leave', 'past'])(
  'cancel pending reminders on %s',
  async (reason) => {
    const { t, batchId, memberId, advance, jobs } = await world()
    await t.run(async (ctx) => {
      if (reason === 'leave') {
        await clearKitMember(ctx, memberId)
        await ctx.db.delete(memberId)
        return
      }
      if (reason === 'opt-out')
        await ctx.db.patch(memberId, { kitReminders: false })
      if (reason === 'zero') await ctx.db.patch(batchId, { quantityMilli: 0 })
      if (reason === 'unknown' || reason === 'none')
        await ctx.db.patch(batchId, { dateKind: reason, labelDay: undefined })
      if (reason === 'past')
        await ctx.db.patch(batchId, { labelDay: '2027-03-17' })
      await syncKitBatch(ctx, batchId)
    })
    expect(await jobs()).toHaveLength(0)
    await advance(DUE)
    expect(sent).toEqual([])
  },
)

test.each([
  'mute',
  'leave',
  'opt-out',
  'date',
  'lead',
  'zone',
  'empty',
  'sample',
  'device',
  'foreign',
])(
  'recheck %s at the time of dispatch, even before a reschedule runs',
  async (reason) => {
    const { t, batchId, groupId, memberId, device, itemId, advance, receipts } =
      await world()
    await t.run(async (ctx) => {
      if (reason === 'mute')
        await ctx.db.patch(memberId, { notificationsMuted: true })
      if (reason === 'leave') await ctx.db.delete(memberId)
      if (reason === 'opt-out')
        await ctx.db.patch(memberId, { kitReminders: false })
      if (reason === 'date')
        await ctx.db.patch(batchId, { labelDay: '2027-04-05' })
      if (reason === 'lead') await ctx.db.patch(groupId, { kitLeadDays: 6 })
      if (reason === 'zone')
        await ctx.db.patch(groupId, { timeZone: 'Europe/London' })
      if (reason === 'empty') await ctx.db.patch(batchId, { quantityMilli: 0 })
      if (reason === 'sample')
        await ctx.db.insert('seedRuns', {
          label: SAMPLE_LABEL,
          createdAt: Date.now(),
          documentIds: [groupId],
        })
      if (reason === 'device') await ctx.db.delete(device)
      if (reason === 'foreign')
        await ctx.db.patch(itemId, {
          groupId: await seedGroup(ctx, { slug: 'other', name: 'Other' }),
        })
    })
    await advance(DUE)
    expect(sent).toEqual([])
    expect(await receipts()).toEqual([])
  },
)

test('a broad settings refresh crosses both pagination boundaries and rechecks opt-in', async () => {
  const { t, groupId, batch, jobs, advance } = await world()
  await t.run(async (ctx) => {
    for (let i = 0; i < 12; i++) {
      await ctx.db.insert('kitBatches', batch)
      const userId = await ctx.db.insert('users', {
        clerkId: 'clerk' + i,
        name: 'Sam',
        email: 's@example.com',
      })
      const id = await seedMember(ctx, groupId, userId)
      if (i === 11) await ctx.db.patch(id, { kitReminders: true })
    }
    await syncKitGroup(ctx, groupId)
  })
  // Two pages of batches, each scheduling two pages of Members.
  for (let page = 0; page < 4; page++) await advance(Date.now() + 1)
  expect(await jobs()).toHaveLength(26)
})

test('a replaced generation cannot consume the new schedule and the next date sends once', async () => {
  const { t, jobs, batchId, advance, receipts } = await world()
  const [old] = await jobs()
  if (!old) throw new Error('missing original schedule')
  await t.run(async (ctx) => {
    await ctx.db.patch(batchId, { labelDay: '2027-04-05' })
    await syncKitBatch(ctx, batchId)
    expect(await fireScheduled(ctx, old._id, old.generation)).toBe(0)
  })
  await advance(DUE)
  expect(sent).toEqual([])
  expect(await jobs()).toMatchObject([{ _id: old._id, generation: 1 }])
  await advance(Date.parse('2027-03-29T07:00:00Z'))
  expect(sent).toHaveLength(1)
  expect(await receipts()).toMatchObject([{ batchId, labelDay: '2027-04-05' }])
})

test('leaving a large kit clears the remaining jobs after membership deletion', async () => {
  const { t, memberId, jobs, advance, batch } = await world()
  await t.run(async (ctx) => {
    for (let i = 0; i < 100; i++) {
      const id = await ctx.db.insert('kitBatches', batch)
      await syncKitBatch(ctx, id)
    }
  })
  expect(await jobs()).toHaveLength(101)
  await t.run(async (ctx) => {
    await clearKitMember(ctx, memberId)
    await ctx.db.delete(memberId)
  })
  await advance(Date.now() + 1)
  expect(await jobs()).toEqual([])
})

test('two phones receive their own language and leave a single delivery receipt', async () => {
  const { t, userId, advance, receipts } = await world()
  await t.run(async (ctx) => {
    await ctx.db.insert('pushDevices', {
      userId,
      token: 'ExponentPushToken[second]',
      platform: 'android',
      locale: 'en',
      updatedAt: Date.now(),
    })
  })
  await advance(DUE)
  expect(sent.map((message) => message.title).sort()).toEqual([
    'Emergency kit',
    'Noodpakket',
  ])
  expect(await receipts()).toHaveLength(1)
})
