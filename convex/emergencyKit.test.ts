import { kitStock } from '@gather/core/emergency-kit'
import type { FunctionArgs } from 'convex/server'
import { afterEach, expect, test, vi } from 'vitest'
import {
  alice,
  bob,
  carol,
  seedGroup,
  seedMember,
  testConvexWithLimits,
} from '../test/convexHarness'
import { api } from './_generated/api'

const kit = api.emergencyKit
const groupSlug = 'home'
type Command = FunctionArgs<typeof kit.save>['command']
const create = {
  kind: 'create',
  name: 'Water',
  unit: 'l',
  targetMilli: 12000,
} as const
const defaults = {
  groupSlug,
  leadDays: 2,
  reminders: false,
  expectedLeadDays: 7,
  expectedReminders: false,
}

async function setup() {
  const t = testConvexWithLimits()
  const ids = await t.run(async (ctx) => {
    const home = await seedGroup(ctx, {
      slug: groupSlug,
      name: 'Home',
      timeZone: 'Europe/Amsterdam',
    })
    const away = await seedGroup(ctx, { slug: 'away', name: 'Away' })
    for (const who of [alice, bob, carol]) {
      const userId = await ctx.db.insert('users', {
        clerkId: who.subject,
        name: who.name,
        email: who.email,
      })
      await seedMember(ctx, who === carol ? away : home, userId)
      if (who === alice) await seedMember(ctx, away, userId)
    }
    const list = (groupId: typeof home, kind?: 'groceries') =>
      ctx.db.insert('taskLists', {
        groupId,
        name: 'List',
        order: 0,
        provider: 'local',
        kind,
      })
    return {
      home,
      awayId: away,
      listId: await list(home, 'groceries'),
      foreign: await list(away, 'groceries'),
      chores: await list(home),
    }
  })
  const a = t.withIdentity(alice)
  const save = (
    command: Command,
    requestId: string = crypto.randomUUID(),
    client = a,
  ) =>
    client.mutation(kit.save, {
      groupSlug,
      expectedGroupId: ids.home,
      requestId,
      command,
    })
  const read = () =>
    a.query(kit.overview, { groupSlug, expectedGroupId: ids.home })
  return {
    t,
    a,
    save,
    read,
    prefs: { ...defaults, expectedGroupId: ids.home },
    ...ids,
  }
}
afterEach(() => vi.useRealTimers())

test('two water batches, lost replies, one confirmed grocery line and a new shortage after recovery', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-12T10:00:00Z'))
  const { t, save, read, listId } = await setup()
  expect((await read()).items).toHaveLength(0)
  const { itemId } = await save(create)
  const add = {
    kind: 'add',
    itemId,
    quantityMilli: 6000,
    dateKind: 'bestBefore',
    labelDay: '2026-12-18',
  } as const
  const first = await save({ ...add, place: 'Trapkast' })
  await save({ ...add, labelDay: '2027-04-04' })
  const stock = async () => {
    const { items, batches } = await read()
    return { ...kitStock(items[0], batches), item: items[0] }
  }
  expect((await stock()).onHandMilli).toBe(12000)
  const take = {
    kind: 'take',
    deviceZone: 'America/Los_Angeles',
    batchId: first.batchId!,
    revision: 1,
    quantityMilli: 2000,
  } as const
  const id = crypto.randomUUID()
  const receipt = await save(take, id)
  expect(await save(take, id)).toEqual(receipt)
  await expect(save({ ...take, quantityMilli: 1000 }, id)).rejects.toThrow(
    'kitConflict',
  )
  await expect(
    save(take, crypto.randomUUID(), t.withIdentity(bob)),
  ).rejects.toThrow('kitConflict')
  const { item, missingMilli } = await stock()
  expect(missingMilli).toBe(2000)
  expect(await t.run((ctx) => ctx.db.query('tasks').first())).toBeNull()
  const list = {
    kind: 'list',
    itemId,
    revision: item.revision,
    listId,
    shortageId: item.shortageId!,
  } as const
  const key = crypto.randomUUID()
  const ordered = await save(list, key)
  expect(await save(list, key)).toEqual(ordered)
  await expect(save({ ...list, revision: ordered.revision })).rejects.toThrow(
    'kitConflict',
  )
  await t.run(async (ctx) => {
    const lines = await ctx.db.query('tasks').take(2)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({
      title: 'Water',
      quantity: 2,
      unit: 'l',
      listId,
    })
    await ctx.db.patch(lines[0]._id, { done: true })
  })
  expect((await stock()).onHandMilli).toBe(10000)
  await save({ ...add, quantityMilli: 2000, labelDay: '2027-10-20' })
  expect((await stock()).item.shortageId).toBeUndefined()
  expect(
    (await read()).batches.map((b) => [b.quantityMilli, b.labelDay]),
  ).toEqual([
    [4000, '2026-12-18'],
    [6000, '2027-04-04'],
    [2000, '2027-10-20'],
  ])
  await save({ ...take, revision: 2 })
  const again = await stock()
  expect(again.item.shortageId).not.toBe(item.shortageId)
  await save({
    ...list,
    revision: again.item.revision,
    shortageId: again.item.shortageId!,
  })
  expect(await t.run((ctx) => ctx.db.query('tasks').take(3))).toHaveLength(2)
})

test('membership, same names across households and fixed unit boundaries', async () => {
  const { t, a, save, read, foreign, chores, listId, prefs, awayId } =
    await setup()
  for (const client of [t, t.withIdentity(carol)]) {
    await expect(
      client.query(kit.overview, {
        groupSlug,
        expectedGroupId: prefs.expectedGroupId,
      }),
    ).rejects.toThrow()
    await expect(
      client.mutation(kit.save, {
        groupSlug,
        expectedGroupId: prefs.expectedGroupId,
        command: create,
        requestId: crypto.randomUUID(),
      }),
    ).rejects.toThrow()
    await expect(client.mutation(kit.settings, prefs)).rejects.toThrow()
  }
  const { itemId } = await save(create)
  await expect(save({ ...create, name: ' WATER ' })).rejects.toThrow(
    'kitDuplicate',
  )
  await save({ ...create, unit: 'fles' })
  const away = (command: Command) =>
    a.mutation(kit.save, {
      expectedGroupId: awayId,
      groupSlug: 'away',
      command,
      requestId: crypto.randomUUID(),
    })
  await away(create)
  const add = {
    kind: 'add',
    itemId,
    dateKind: 'unknown',
    quantityMilli: 1000,
  } as const
  await expect(away(add)).rejects.toThrow('kitMissing')
  const item = (await read()).items[0]
  expect((await read()).lists.map((l) => l._id)).toEqual([listId])
  for (const id of [foreign, chores])
    await expect(
      save({
        kind: 'list',
        itemId,
        listId: id,
        revision: 1,
        shortageId: item.shortageId!,
      }),
    ).rejects.toThrow()
  const batch = await save(add)
  await expect(
    away({
      kind: 'take',
      deviceZone: 'America/Los_Angeles',
      batchId: batch.batchId!,
      revision: 1,
      quantityMilli: 1000,
    }),
  ).rejects.toThrow('kitMissing')
  const data = await read()
  expect(kitStock(data.items[1], data.batches).onHandMilli).toBe(0)
  expect(
    (
      await a.query(kit.overview, {
        expectedGroupId: awayId,
        groupSlug: 'away',
      })
    ).batches,
  ).toHaveLength(0)
})

test('calendar boundary, corrections and settings protect physical inventory', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2028-02-29T23:01:00Z'))
  const { a, save, read, prefs, awayId } = await setup()
  const { itemId } = await save(create)
  const add = {
    kind: 'add',
    itemId,
    quantityMilli: 500,
    dateKind: 'useBy',
    labelDay: '2028-02-29',
  } as const
  for (const invalid of [
    { ...add, labelDay: '2027-02-29' },
    { ...add, quantityMilli: 0 },
    { ...add, dateKind: 'none' as const },
    { ...add, quantityMilli: 0.1 },
    { ...add, quantityMilli: -1 },
  ])
    await expect(save(invalid)).rejects.toThrow('kitInvalid')
  const first = await save(add)
  const batchId = first.batchId!
  await expect(
    save({
      kind: 'take',
      deviceZone: 'America/Los_Angeles',
      batchId,
      revision: 1,
      quantityMilli: 100,
    }),
  ).rejects.toThrow('kitInvalid')
  expect((await read()).batches[0].quantityMilli).toBe(500)
  await save({
    kind: 'correct',
    batchId,
    revision: 1,
    dateKind: 'none',
    quantityMilli: 0,
  })
  expect((await read()).batches[0].labelDay).toBeUndefined()
  await save({ kind: 'target', itemId, revision: 3, targetMilli: 5000 })
  expect((await read()).items[0].targetMilli).toBe(5000)
  await a.mutation(kit.settings, prefs)
  await a.mutation(kit.settings, prefs)
  expect((await read()).leadDays).toBe(2)
  await expect(
    a.mutation(kit.settings, { ...prefs, leadDays: 3 }),
  ).rejects.toThrow('kitConflict')
  await expect(
    a.mutation(kit.settings, { ...prefs, leadDays: 366 }),
  ).rejects.toThrow('kitInvalid')
  await expect(
    a.mutation(kit.settings, {
      ...prefs,
      expectedGroupId: awayId,
      groupSlug: 'away',
      reminders: true,
    }),
  ).rejects.toThrow('kitZone')
})

test('a shortage beyond the grocery line limit stays unlisted', async () => {
  const { save, read, listId } = await setup()
  const { itemId } = await save({ ...create, targetMilli: 10000001 })
  const item = (await read()).items[0]
  await expect(
    save({
      kind: 'list',
      itemId,
      listId,
      revision: 1,
      shortageId: item.shortageId!,
    }),
  ).rejects.toThrow('kitLimit')
  expect((await read()).items[0].listedShortageId).toBeUndefined()
})

test('a queued request cannot follow a recycled slug to another household', async () => {
  const { t, a, home, awayId, read, save, prefs } = await setup()
  await t.run(async (ctx) => {
    await ctx.db.patch(home, { slug: 'renamed' })
    await ctx.db.patch(awayId, { slug: groupSlug })
  })
  await expect(read()).rejects.toThrow('kitMissing')
  await expect(save(create)).rejects.toThrow('kitMissing')
  await expect(a.mutation(kit.settings, prefs)).rejects.toThrow('kitMissing')
})

test('without a group zone the original device zone resolves midnight and zero closes the batch', async () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2028-03-01T01:00:00Z'))
  const { t, home, save } = await setup()
  await t.run((ctx) => ctx.db.patch(home, { timeZone: undefined }))
  const { itemId } = await save(create)
  const { batchId } = await save({
    kind: 'add',
    itemId,
    quantityMilli: 1000,
    dateKind: 'bestBefore',
    labelDay: '2028-02-29',
  })
  const take = {
    kind: 'take',
    batchId: batchId!,
    revision: 1,
    quantityMilli: 1000,
    deviceZone: 'Asia/Tokyo',
  } as const
  await expect(save(take)).rejects.toThrow('kitInvalid')
  await save({ ...take, deviceZone: 'America/Los_Angeles' })
  await expect(
    save({
      kind: 'correct',
      batchId: batchId!,
      revision: 2,
      quantityMilli: 1000,
      dateKind: 'none',
    }),
  ).rejects.toThrow('kitMissing')
})
