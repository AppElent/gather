import { SAMPLE_GROUP_NAME } from '@gather/core/groups'
import { MODULES, type ModuleId } from '@gather/core/modules'
import type { TastingKind } from '@gather/core/tastings'
import { describe, expect, test } from 'vitest'
import { seedNote, testConvex } from '../test/convexHarness'
import { api } from './_generated/api'
import type { Doc, Id } from './_generated/dataModel'
import type { MutationCtx } from './_generated/server'
import type { GroupScopedTable } from './lib/groupAccess'
import { applySample, ensureSeedUser, resetSample } from './lib/seed/apply'

/**
 * The Sample household, built against the Group boundary.
 *
 * A compiler catches a shape error in the seed; these cover the part it
 * cannot: that the household it builds obeys the same rules a real one does.
 */

const owner = { clerkId: 'clerk_owner', name: 'Owner', email: 'o@example.test' }

async function buildSample(t: ReturnType<typeof testConvex>) {
  return await t.run(async (ctx) => {
    const ownerId = await ensureSeedUser(
      ctx,
      owner.clerkId,
      owner.name,
      owner.email,
    )
    await applySample(ctx, ownerId, Date.now())
    return ownerId
  })
}

async function sampleGroup(t: ReturnType<typeof testConvex>) {
  return await t.run(async (ctx) => {
    const groups = await ctx.db.query('groups').collect()
    return groups.find((g) => g.name === SAMPLE_GROUP_NAME) ?? null
  })
}

describe('the Sample household', () => {
  test('stamps when each checked task was checked, in the past (APP-403)', async () => {
    const t = testConvex()
    const before = Date.now()
    await buildSample(t)
    const tasks = await t.run((ctx) => ctx.db.query('tasks').collect())
    const checked = tasks.filter((task) => task.done)
    expect(checked.length).toBeGreaterThan(0)
    for (const task of checked) {
      expect(task.doneAt).toEqual(expect.any(Number))
      expect(task.doneAt).toBeLessThanOrEqual(Date.now())
    }
    expect(tasks.filter((task) => !task.done && task.doneAt)).toEqual([])
    // Recent shows them on more than one day.
    expect(
      checked.some((task) => (task.doneAt ?? before) < before - 86_400_000),
    ).toBe(true)
  })

  test('looks like a household that uses the app (APP-1262)', async () => {
    const t = testConvex()
    await buildSample(t)
    const group = await sampleGroup(t)
    if (!group) throw new Error('no sample group')
    const groupId = group._id
    const { lists, tasks, notes } = await t.run(async (ctx) => {
      const lists = await ctx.db
        .query('taskLists')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .collect()
      const tasks = (
        await Promise.all(
          lists.map((list) =>
            ctx.db
              .query('tasks')
              .withIndex('by_list', (q) => q.eq('listId', list._id))
              .collect(),
          ),
        )
      ).flat()
      const notes = await ctx.db
        .query('notes')
        .withIndex('by_group', (q) => q.eq('groupId', groupId))
        .collect()
      return { lists, tasks, notes }
    })

    // Every task list carries the kind it was made as.
    expect(lists.filter((list) => list.kind === undefined)).toEqual([])
    expect(lists.find((list) => list._id === group.groceryListId)?.kind).toBe(
      'groceries',
    )
    expect(new Set(lists.map((list) => list.kind)).size).toBeGreaterThan(1)

    // Every grocery item has its aisle.
    const groceries = tasks.filter(
      (task) => task.listId === group.groceryListId,
    )
    expect(groceries.length).toBeGreaterThan(0)
    expect(groceries.filter((task) => task.category === undefined)).toEqual([])

    // Note titles are unique.
    const titles = notes.map((note) => note.title)
    expect(new Set(titles).size).toBe(titles.length)
  })

  test.each([0, 1, 2, 3, 4, 5, 6])(
    'plans at least four dinners in the week it runs, %i days after a Monday',
    async (offset) => {
      // 2026-12-21 is a Monday.
      const now = Date.UTC(2026, 11, 21 + offset, 12)
      const t = testConvex()
      await t.run(async (ctx) => {
        const ownerId = await ensureSeedUser(
          ctx,
          owner.clerkId,
          owner.name,
          owner.email,
        )
        await applySample(ctx, ownerId, now)
      })
      const dates = await t.run(async (ctx) =>
        (await ctx.db.query('plannedDinners').collect()).map((d) => d.date),
      )
      const monday = new Date(Date.UTC(2026, 11, 21)).toISOString().slice(0, 10)
      const sunday = new Date(Date.UTC(2026, 11, 27)).toISOString().slice(0, 10)
      expect(
        dates.filter((date) => date >= monday && date <= sunday).length,
      ).toBeGreaterThanOrEqual(4)
    },
  )

  test('is an ordinary Group with an allocated slug', async () => {
    const t = testConvex()
    await buildSample(t)

    const group = await sampleGroup(t)
    expect(group).not.toBeNull()
    // Allocated rather than hand-written, so it cannot collide with a Group
    // somebody actually made.
    expect(group?.slug).toBe('willow-street')
  })

  test('makes its owner an admin, and the housemates members', async () => {
    const t = testConvex()
    const ownerId = await buildSample(t)
    const group = await sampleGroup(t)

    const roles = await t.run(async (ctx) => {
      const memberships = await ctx.db
        .query('memberships')
        .withIndex('by_group', (q) =>
          q.eq('groupId', group?._id ?? ('' as never)),
        )
        .collect()
      return memberships.map((m) => ({
        isOwner: m.userId === ownerId,
        role: m.role,
      }))
    })

    expect(roles.find((r) => r.isOwner)?.role).toBe('admin')
    expect(
      roles.filter((r) => !r.isOwner).every((r) => r.role === 'member'),
    ).toBe(true)
    // The whole point of the housemates: somebody else's name in the stream.
    expect(roles.length).toBeGreaterThan(1)
  })

  /**
   * A recipe lives in a Group and records who added it; the two are different
   * facts (GLOSSARY.md). The fixtures give recipes varied authors precisely so
   * Home's activity stream has more than one name in it — which only works if
   * the attribution is kept while the Group does the owning.
   */
  test('puts its recipes in the Group and attributes them to people', async () => {
    const t = testConvex()
    await buildSample(t)
    const group = await sampleGroup(t)

    const recipes = await t.run(async (ctx) =>
      ctx.db.query('recipes').collect(),
    )

    expect(recipes.length).toBeGreaterThan(0)
    expect(recipes.every((r) => r.groupId === group?._id)).toBe(true)
    // Shared *into* nowhere else: it already lives where it belongs.
    expect(recipes.every((r) => r.sharedGroupIds.length === 0)).toBe(true)
    expect(new Set(recipes.map((r) => r.createdByUserId)).size).toBeGreaterThan(
      1,
    )
  })

  test('anchors emergency stock to the local day and removes even later receipts on reset', async () => {
    const t = testConvex()
    const { groupId } = await t.run(async (ctx) => {
      const user = await ensureSeedUser(ctx, owner.clerkId, owner.name, owner.email)
      // Already 12 December in Amsterdam.
      return applySample(ctx, user, Date.parse('2026-12-11T23:30:00Z'))
    })
    await t.run(async (ctx) => {
      const items = await ctx.db.query('kitItems').collect()
      const water = items.find((item) => item.name === 'Water')
      const member = await ctx.db.query('memberships').first()
      if (!water || !member) throw new Error('Missing household fixture')
      expect(water.targetMilli).toBe(12_000)
      expect(items.filter((item) => item.shortageId).map((item) => item.name)).toEqual(['Beans'])
      const batches = await ctx.db.query('kitBatches').collect()
      const lots = batches.filter((batch) => batch.itemId === water._id)
      expect(lots).toMatchObject([
        { quantityMilli: 6000, labelDay: '2026-12-18' },
        { quantityMilli: 6000, labelDay: '2027-04-04' },
      ])
      expect(batches.map((b) => b.dateKind)).toContain('unknown')
      expect(batches.map((b) => b.dateKind)).toContain('none')
      expect(await ctx.db.query('scheduledNotifications').collect()).toEqual([])
      await ctx.db.insert('kitCommands', {
        groupId, itemId: water._id, revision: 1, requestId: 'later', fingerprint: 'hash',
      })
      await ctx.db.insert('kitNotices', {
        groupId, membershipId: member._id, batchId: lots[0]._id,
        labelDay: '2026-12-18', queuedAt: 1,
      })
    })
    await t.run(resetSample)
    for (const table of ['kitCommands', 'kitNotices', 'kitItems', 'kitBatches'] as const) {
      expect(await t.run((ctx) => ctx.db.query(table).collect())).toEqual([])
    }
  })

  test('takes its recipes with it when it is reset', async () => {
    const t = testConvex()
    await buildSample(t)

    await t.run(async (ctx) => await resetSample(ctx))

    const left = await t.run(async (ctx) => ({
      groups: (await ctx.db.query('groups').collect()).filter(
        (g) => g.name === SAMPLE_GROUP_NAME,
      ).length,
      // A recipe whose home Group has gone is reachable by nobody, so the reset
      // takes it too.
      recipes: (await ctx.db.query('recipes').collect()).length,
    }))

    expect(left.groups).toBe(0)
    expect(left.recipes).toBe(0)
  })

  test('takes what the app added inside it with it when it is reset', async () => {
    const t = testConvex()
    const ownerId = await buildSample(t)
    const group = await sampleGroup(t)
    if (!group) throw new Error('no sample group')

    await t.run(async (ctx) => {
      await seedNote(ctx, {
        groupId: group._id,
        title: 'Added later',
        body: '',
        createdBy: ownerId,
        updatedAt: 0,
      })
      await ctx.db.insert('recurringCosts', {
        groupId: group._id,
        createdByUserId: ownerId,
        order: 0,
        name: 'Added later',
        amountCents: 100,
        frequency: 'monthly',
        category: 'utilities',
      })
      await ctx.db.insert('netWorthEntries', {
        groupId: group._id,
        createdByUserId: ownerId,
        order: 0,
        label: 'Added later',
        kind: 'asset',
        amountCents: 100,
      })
    })

    await t.run(async (ctx) => await resetSample(ctx))

    const left = await t.run(async (ctx) => ({
      notes: await ctx.db.query('notes').collect(),
      costs: await ctx.db.query('recurringCosts').collect(),
      worth: await ctx.db.query('netWorthEntries').collect(),
    }))
    expect(left).toEqual({ notes: [], costs: [], worth: [] })
  })

  test('contains a representative immutable Shared costs scenario', async () => {
    const t = testConvex()
    await buildSample(t)

    const scenarios = await t.run(async (ctx) =>
      ctx.db.query('splitScenarios').collect(),
    )

    expect(scenarios).toHaveLength(1)
    expect(scenarios[0].payments).toHaveLength(2)
    expect(scenarios[0].participants).toHaveLength(3)
    expect(scenarios[0].transfers).toHaveLength(2)
    expect(scenarios[0].totalCents).toBe(450_00)
  })

  test('shows its saved split as a closed pot, settled to zero (APP-328)', async () => {
    const t = testConvex()
    await buildSample(t)

    const { scenario, pot, expenses, settlements } = await t.run(
      async (ctx) => {
        const scenario = (await ctx.db.query('splitScenarios').first())!
        const potId = scenario.potId!
        const pot = await ctx.db.get(potId)
        return {
          scenario,
          pot,
          expenses: (await ctx.db.query('potExpenses').collect()).filter(
            (e) => e.potId === potId,
          ),
          settlements: await ctx.db
            .query('potSettlements')
            .withIndex('by_pot', (q) => q.eq('potId', potId))
            .collect(),
        }
      },
    )
    expect(pot).toMatchObject({ name: scenario.name, status: 'closed' })
    expect(expenses).toHaveLength(scenario.payments.length)
    expect(settlements).toHaveLength(scenario.transfers.length)
  })

  test('contains an open pot with an expense in each split mode (APP-324)', async () => {
    const t = testConvex()
    await buildSample(t)

    const expenses = await t.run(async (ctx) => {
      const open = await ctx.db
        .query('expensePots')
        .filter((q) => q.eq(q.field('status'), 'open'))
        .collect()
      return (await ctx.db.query('potExpenses').collect()).filter((e) =>
        open.some((pot) => pot._id === e.potId),
      )
    })
    expect(expenses.map((e) => e.split.mode).sort()).toEqual([
      'equal',
      'exact',
      'shares',
    ])
    for (const e of expenses) {
      const owed = e.split.parts.reduce((sum, p) => sum + p.owedCents, 0)
      expect(owed).toBe(e.amountCents)
    }
  })

  test('reads its meters every month for two years, and Usage costs them (APP-494)', async () => {
    const t = testConvex()
    await buildSample(t)
    const group = await sampleGroup(t)
    if (!group) throw new Error('no sample group')
    const now = Date.now()

    const { channels, readings, contracts } = await t.run(async (ctx) => ({
      channels: await groupRows(ctx, 'energyChannels', group._id),
      readings: (await groupRows(
        ctx,
        'energyReadings',
        group._id,
      )) as Doc<'energyReadings'>[],
      contracts: (await groupRows(
        ctx,
        'energyContracts',
        group._id,
      )) as Doc<'energyContracts'>[],
    }))
    expect(channels).toHaveLength(5)
    expect(readings).toHaveLength(5 * 24)
    for (const channel of channels as Doc<'energyChannels'>[]) {
      const counts = readings
        .filter((reading) => reading.channelId === channel._id)
        .sort((a, b) => a.at - b.at)
      expect(counts).toHaveLength(24)
      for (let index = 1; index < counts.length; index++) {
        expect(counts[index]?.value).toBeGreaterThan(counts[index - 1]?.value ?? 0)
      }
      // Up to two days ago, from about 23 months before that.
      const last = counts.at(-1)?.at ?? 0
      expect(now - last).toBeGreaterThan(1.4 * 86_400_000)
      expect(now - last).toBeLessThan(2.6 * 86_400_000)
      expect(last - (counts[0]?.at ?? 0)).toBeGreaterThan(690 * 86_400_000)
    }
    const firstDay = new Date(Math.min(...readings.map((r) => r.at)))
    expect(contracts).toEqual([
      expect.objectContaining({ kind: 'fixed', supplierName: 'Eneco' }),
    ])
    expect(contracts[0]?.validFrom.slice(0, 7)).toBe(
      firstDay.toISOString().slice(0, 7),
    )

    // A month a year ago has a whole month of estimated usage and costs.
    const ago = new Date(now)
    const month = `${ago.getUTCFullYear() - 1}-${String(ago.getUTCMonth() + 1).padStart(2, '0')}`
    const usage = await t
      .withIdentity({ subject: owner.clerkId, name: owner.name, email: owner.email })
      .query(api.energyUsage.month, {
        groupSlug: group.slug,
        month,
        today: new Date(now).toISOString().slice(0, 10),
      })
    expect(usage?.totals.daysWithData).toBeGreaterThanOrEqual(28)
    expect(usage?.totals.estimated).toBe(true)
    expect(usage?.totals.costStatus).toBe('ok')
    expect(usage?.totals.importKwh).toBeGreaterThan(100)
  })
})

/** The Sample household's rows that make one Module look used. */
type SampleContent = (
  ctx: MutationCtx,
  sample: { group: Doc<'groups'>; ownerId: Id<'users'> },
) => Promise<unknown[]>

async function groupRows(
  ctx: MutationCtx,
  table: GroupScopedTable,
  groupId: Id<'groups'>,
) {
  const rows: { groupId: Id<'groups'> }[] = await ctx.db.query(table).collect()
  return rows.filter((row) => row.groupId === groupId)
}

const inGroup =
  (table: GroupScopedTable): SampleContent =>
  (ctx, { group }) =>
    groupRows(ctx, table, group._id)

const subjectsOf =
  (kind: TastingKind): SampleContent =>
  async (ctx, { group }) =>
    (
      (await groupRows(
        ctx,
        'tastingSubjects',
        group._id,
      )) as Doc<'tastingSubjects'>[]
    ).filter((subject) => subject.kind === kind)

/**
 * Where each Module's sample content lives. Keyed by every Module, so a new
 * one fails `pnpm typecheck` here until it names its rows, and the test below
 * fails until the seed writes some.
 */
const SAMPLE_CONTENT: Record<ModuleId, SampleContent> = {
  emergencyKit: inGroup('kitItems'),
  recipes: inGroup('recipes'),
  'meal-planner': inGroup('plannedDinners'),
  groceries: async (ctx, sample) => {
    const listId = sample.group.groceryListId
    if (!listId) return []
    const items = (await ctx.db.query('tasks').collect()).filter(
      (task) => task.listId === listId,
    )
    // In stock (APP-314) is part of Groceries: both must have rows.
    const staples = await inGroup('groceryStaples')(ctx, sample)
    return items.length > 0 && staples.length > 0 ? [...items, ...staples] : []
  },
  'recurring-costs': inGroup('recurringCosts'),
  'shared-costs': inGroup('expensePots'),
  'savings-goals': inGroup('savingsGoals'),
  tasks: inGroup('taskLists'),
  // Chores (APP-1089): a chores list with a chore that takes turns.
  chores: async (ctx, sample) => {
    const lists = (await inGroup('taskLists')(ctx, sample)) as Doc<'taskLists'>[]
    const chores = new Set(
      lists.filter((list) => list.kind === 'chores').map((list) => list._id),
    )
    return (await ctx.db.query('tasks').collect()).filter(
      (task) => chores.has(task.listId) && (task.rotation?.length ?? 0) > 1,
    )
  },
  'baby-log': inGroup('babies'),
  calendar: inGroup('calendars'),
  notes: inGroup('notes'),
  'loyalty-cards': inGroup('loyaltyCards'),
  energy: inGroup('energySites'),
  cheeses: subjectsOf('cheese'),
  wines: subjectsOf('wine'),
  beers: subjectsOf('beer'),
}

describe('every Module in the Sample household', () => {
  test.each(MODULES.map((module) => module.id))(
    '%s has sample content',
    async (moduleId) => {
      const t = testConvex()
      const ownerId = await buildSample(t)
      const group = await sampleGroup(t)
      if (!group) throw new Error('no sample group')

      const rows = await t.run((ctx) =>
        SAMPLE_CONTENT[moduleId](ctx, { group, ownerId }),
      )
      expect(rows.length).toBeGreaterThan(0)
    },
  )
})
