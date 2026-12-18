import { collectExport, type GatherExport } from '@gather/core/data-export'
import { describe, expect, test } from 'vitest'

import {
  alice,
  bob,
  carol,
  runMigration,
  seedGroup,
  seedMember,
  testConvex,
} from '../test/convexHarness'
import { api, internal } from './_generated/api'
import type { Id } from './_generated/dataModel'

/**
 * Saved scenarios become closed pots (APP-328, ADR-0048): the migration, the
 * save that makes the pot at once, the phone's `pots.saveSplit`, and the
 * export before and after.
 */

type Harness = ReturnType<typeof testConvex>

/**
 * Alice and Carol share the Jansen household; Dirk was in it and left. Bob is
 * in another Group, with a scenario of his own.
 */
async function seed() {
  const t = testConvex()
  const ids = await t.run(async (ctx) => {
    const user = (clerkId: string, name: string, email: string) =>
      ctx.db.insert('users', { clerkId, name, email })
    const aliceId = await user(alice.subject, 'Alice', alice.email)
    const bobId = await user(bob.subject, 'Bob', bob.email)
    const carolId = await user(carol.subject, 'Carol', carol.email)
    const dirkId = await user('clerk_dirk', 'Dirk', 'dirk@example.com')
    const jansen = await seedGroup(ctx, {
      name: 'Jansen Household',
      slug: 'jansen',
      inviteCode: 'jansen',
    })
    const devries = await seedGroup(ctx, {
      name: 'De Vries Household',
      slug: 'de-vries',
      inviteCode: 'devries',
    })
    await seedMember(ctx, jansen, aliceId, 'admin')
    await seedMember(ctx, jansen, carolId, 'member')
    await seedMember(ctx, devries, bobId, 'admin')

    const a = { userId: aliceId, name: 'Alice' }
    const c = { userId: carolId, name: 'Carol' }
    // Dirk left the Group; his name was saved as it was then.
    const d = { userId: dirkId, name: 'Dirk (old name)' }
    const weekend = await ctx.db.insert('splitScenarios', {
      groupId: jansen,
      createdByUserId: aliceId,
      createdAt: Date.UTC(2026, 5, 14, 10),
      name: 'Weekend Texel',
      payments: [
        { party: a, amountCents: 30_000, label: 'Cottage' },
        { party: d, amountCents: 1_501, label: 'Ferry' },
      ],
      participants: [a, c, d],
      mode: 'equal',
      owed: [
        { party: a, amountCents: 10_501 },
        { party: c, amountCents: 10_500 },
        { party: d, amountCents: 10_500 },
      ],
      transfers: [
        { from: c, to: a, amountCents: 10_500 },
        { from: d, to: a, amountCents: 8_999 },
      ],
      totalCents: 31_501,
    })
    const dinner = await ctx.db.insert('splitScenarios', {
      groupId: jansen,
      createdByUserId: carolId,
      createdAt: Date.UTC(2026, 6, 1, 19),
      name: 'Dinner',
      payments: [{ party: c, amountCents: 9_000 }],
      participants: [a, c],
      mode: 'custom',
      owed: [
        { party: a, amountCents: 6_000 },
        { party: c, amountCents: 3_000 },
      ],
      transfers: [{ from: a, to: c, amountCents: 6_000 }],
      totalCents: 9_000,
    })
    const b = { userId: bobId, name: 'Bob' }
    const bobs = await ctx.db.insert('splitScenarios', {
      groupId: devries,
      createdByUserId: bobId,
      createdAt: Date.UTC(2026, 6, 2),
      name: 'Bob alone',
      payments: [{ party: b, amountCents: 500 }],
      participants: [b],
      mode: 'equal',
      owed: [{ party: b, amountCents: 500 }],
      transfers: [],
      totalCents: 500,
    })
    return { aliceId, carolId, dirkId, jansen, weekend, dinner, bobs }
  })
  return { t, ...ids }
}

/** One saved split a batch by default, so the run resumes from its cursor. */
function migrateAll(t: Harness, batchSize = 1) {
  return runMigration(t, internal.migrations.migrateSplitScenarios, batchSize)
}

/** Every row the migration writes or reads. */
function snapshot(t: Harness) {
  return t.run(async (ctx) => ({
    scenarios: await ctx.db.query('splitScenarios').collect(),
    pots: await ctx.db.query('expensePots').collect(),
    participants: await ctx.db.query('potParticipants').collect(),
    expenses: await ctx.db.query('potExpenses').collect(),
    settlements: await ctx.db.query('potSettlements').collect(),
  }))
}

async function potOf(t: Harness, scenarioId: Id<'splitScenarios'>) {
  const scenario = await t.run((ctx) => ctx.db.get(scenarioId))
  if (!scenario?.potId) throw new Error('not migrated')
  const pot = await t
    .withIdentity(alice)
    .query(api.pots.get, { groupSlug: 'jansen', potId: scenario.potId })
  if (!pot) throw new Error('no pot')
  return pot
}

function exportFor(t: Harness) {
  const as = t.withIdentity(alice)
  return collectExport(
    {
      manifest: () => as.query(api.dataExport.manifest, {}),
      page: (request) => as.query(api.dataExport.page, request),
    },
    { now: new Date('2026-11-29T12:00:00Z') },
  ) as Promise<GatherExport>
}

describe('migrateSplitScenarios', () => {
  test('converts each scenario once, and a second run changes nothing', async () => {
    const { t } = await seed()
    const before = await snapshot(t)
    expect(before.pots).toHaveLength(0)
    expect(before.scenarios.every((s) => s.potId === undefined)).toBe(true)

    expect(await migrateAll(t)).toBe(3)
    const once = await snapshot(t)
    expect(once.pots).toHaveLength(3)
    expect(once.expenses.length).toBeGreaterThan(0)
    expect(once.scenarios.every((s) => s.potId !== undefined)).toBe(true)

    await migrateAll(t, 50)
    expect(await snapshot(t)).toEqual(once)
  })

  test('the report counts saved splits whose figures never added up', async () => {
    const { t, weekend } = await seed()
    const unbalanced = async () =>
      (await t.query(internal.migrations.report, {})).find(
        (row) => row.count === 'unbalanced',
      )?.value
    expect(await unbalanced()).toBe(0)
    await t.run(async (ctx) => {
      await ctx.db.patch(weekend, { transfers: [] })
    })
    await migrateAll(t)
    expect(await unbalanced()).toBe(1)
  })

  test('makes a closed pot with the payments as expenses and the frozen result', async () => {
    const { t, weekend, aliceId, carolId, dirkId } = await seed()
    await migrateAll(t)
    const pot = await potOf(t, weekend)

    expect(pot).toMatchObject({
      name: 'Weekend Texel',
      status: 'closed',
      createdAt: Date.UTC(2026, 5, 14, 10),
      totalCents: 31_501,
    })
    // Member snapshots by name survive, Dirk's too, though he left.
    expect(
      pot.participants.map((p) => [p.name, p.userId, p.balanceCents]),
    ).toEqual([
      ['Alice', aliceId, 0],
      ['Carol', carolId, 0],
      ['Dirk (old name)', dirkId, 0],
    ])
    const [a, c, d] = pot.participants.map((p) => p._id)
    const byDescription = new Map(pot.expenses.map((e) => [e.description, e]))
    expect(byDescription.get('Cottage')).toMatchObject({
      amountCents: 30_000,
      paidBy: a,
      date: '2026-06-14',
      category: 'other',
    })
    expect(byDescription.get('Ferry')).toMatchObject({
      amountCents: 1_501,
      paidBy: d,
    })
    // Equal stays equal where it gives the frozen parts; the Ferry's extra cent
    // went to Alice, not to its payer, so it is kept as exact amounts.
    expect(byDescription.get('Cottage')?.split.mode).toBe('equal')
    expect(byDescription.get('Ferry')?.split.mode).toBe('exact')
    const owed = new Map<string, number>()
    for (const e of pot.expenses) {
      for (const part of e.split.parts)
        owed.set(part.participantId, (owed.get(part.participantId) ?? 0) + part.owedCents)
    }
    expect([owed.get(a), owed.get(c), owed.get(d)]).toEqual([10_501, 10_500, 10_500])
    // The frozen transfers are recorded settlements, so nothing is left to settle.
    expect(
      pot.settlements.map((s) => [s.from, s.to, s.amountCents]).sort(),
    ).toEqual(
      [
        [c, a, 10_500],
        [d, a, 8_999],
      ].sort(),
    )
    expect(pot.transfers).toEqual([])
  })

  test('keeps a custom split as exact amounts', async () => {
    const { t, dinner } = await seed()
    await migrateAll(t)
    const pot = await potOf(t, dinner)
    expect(pot.expenses).toHaveLength(1)
    expect(pot.expenses[0].description).toBe('Dinner')
    expect(pot.expenses[0].split.mode).toBe('exact')
    expect(pot.expenses[0].split.parts.map((p) => p.owedCents)).toEqual([6_000, 3_000])
  })

  test('puts each pot in its own Group', async () => {
    const { t, bobs } = await seed()
    await migrateAll(t)
    const scenario = await t.run((ctx) => ctx.db.get(bobs))
    const pot = await t
      .withIdentity(alice)
      .query(api.pots.get, { groupSlug: 'jansen', potId: scenario!.potId! })
    expect(pot).toBeNull()
    const own = await t
      .withIdentity(bob)
      .query(api.pots.list, { groupSlug: 'de-vries' })
    expect(own.map((p) => [p.name, p.status])).toEqual([['Bob alone', 'closed']])
  })

  test('leaves the saved splits readable to installed phones', async () => {
    const { t } = await seed()
    await migrateAll(t)
    const saved = await t
      .withIdentity(alice)
      .query(api.splitScenarios.list, { groupSlug: 'jansen' })
    expect(saved.map((s) => s.name)).toEqual(['Dinner', 'Weekend Texel'])
  })

  test('exports the same information before and after', async () => {
    const { t } = await seed()
    const before = await exportFor(t)
    await migrateAll(t)
    const after = await exportFor(t)

    const tables = (data: GatherExport) =>
      data.groups.find((g) => g.slug === 'jansen')!.tables as Record<
        string,
        Record<string, unknown>[]
      >
    // Every saved split is still there, unchanged but for its pot.
    const strip = (rows: Record<string, unknown>[]) =>
      rows.map(({ potId: _, ...row }) => row)
    expect(strip(tables(after).splitScenarios)).toEqual(
      strip(tables(before).splitScenarios),
    )
    // And its pot carries the same names, payments and figures.
    const pots = tables(after).expensePots
    const expenses = tables(after).potExpenses
    const participants = tables(after).potParticipants
    const settlements = tables(after).potSettlements
    for (const scenario of tables(before).splitScenarios as {
      name: string
      payments: { amountCents: number; party: { name: string } }[]
      transfers: { amountCents: number }[]
      participants: { name: string }[]
    }[]) {
      const pot = pots.find((p) => p.name === scenario.name)!
      expect(pot.status).toBe('closed')
      const mine = <R extends Record<string, unknown>>(rows: R[]) =>
        rows.filter((r) => r.potId === pot.id)
      expect(
        mine(expenses)
          .map((e) => e.amountCents)
          .sort(),
      ).toEqual(scenario.payments.map((p) => p.amountCents).sort())
      expect(mine(settlements).map((s) => s.amountCents).sort()).toEqual(
        scenario.transfers.map((s) => s.amountCents).sort(),
      )
      const names = mine(participants).map(
        (p) => (p.party as { name: string }).name,
      )
      for (const party of scenario.participants)
        expect(names).toContain(party.name)
    }
  })
})

describe('saving a split', () => {
  const split = (aliceId: Id<'users'>, carolId: Id<'users'>) => ({
    groupSlug: 'jansen',
    name: 'Pizza',
    payments: [
      { party: { userId: aliceId, name: 'Alice' }, amountCents: 3_000 },
    ],
    participants: [
      { userId: aliceId, name: 'Alice' },
      { userId: carolId, name: 'Carol' },
    ],
    mode: 'equal' as const,
    owed: [
      { party: { userId: aliceId, name: 'Alice' }, amountCents: 1_500 },
      { party: { userId: carolId, name: 'Carol' }, amountCents: 1_500 },
    ],
    transfers: [
      {
        from: { userId: carolId, name: 'Carol' },
        to: { userId: aliceId, name: 'Alice' },
        amountCents: 1_500,
      },
    ],
    totalCents: 3_000,
  })

  test('through splitScenarios.save also makes its closed pot', async () => {
    const { t, aliceId, carolId } = await seed()
    const id = await t
      .withIdentity(alice)
      .mutation(api.splitScenarios.save, split(aliceId, carolId))
    const pot = await potOf(t, id)
    expect(pot).toMatchObject({ name: 'Pizza', status: 'closed' })
    // The three seeded scenarios remain unconverted; the one just saved has its pot.
    const scenarios = await t.run((ctx) => ctx.db.query('splitScenarios').collect())
    expect(scenarios.filter((s) => s.potId === undefined)).toHaveLength(3)
  })

  test('through pots.saveSplit makes only the pot, with names from the accounts', async () => {
    const { t, aliceId, carolId } = await seed()
    const input = split(aliceId, carolId)
    input.participants[1].name = 'Someone else'
    const potId = await t.withIdentity(alice).mutation(api.pots.saveSplit, input)
    const pot = await t
      .withIdentity(carol)
      .query(api.pots.get, { groupSlug: 'jansen', potId })
    expect(pot?.status).toBe('closed')
    expect(pot?.participants.map((p) => p.name)).toEqual(['Alice', 'Carol'])
    expect(pot?.transfers).toEqual([])
    const scenarios = await t.run((ctx) => ctx.db.query('splitScenarios').collect())
    expect(scenarios).toHaveLength(3)
  })

  test('pots.saveSplit refuses a split that does not add up, or names an outsider', async () => {
    const { t, aliceId, carolId } = await seed()
    const bobId = await t.run(
      async (ctx) =>
        (await ctx.db
          .query('users')
          .filter((q) => q.eq(q.field('clerkId'), bob.subject))
          .first())!._id,
    )
    const off = split(aliceId, carolId)
    off.owed[0].amountCents = 1_000
    await expect(
      t.withIdentity(alice).mutation(api.pots.saveSplit, off),
    ).rejects.toThrow(/add up/)
    const free = split(aliceId, carolId)
    free.payments.push({
      party: { userId: carolId, name: 'Carol' },
      amountCents: 0,
    })
    await expect(
      t.withIdentity(alice).mutation(api.pots.saveSplit, free),
    ).rejects.toThrow(/zero/)
    const unsettled = split(aliceId, carolId)
    unsettled.transfers = []
    await expect(
      t.withIdentity(alice).mutation(api.pots.saveSplit, unsettled),
    ).rejects.toThrow(/settle everyone/)
    const outsider = split(aliceId, bobId)
    await expect(
      t.withIdentity(alice).mutation(api.pots.saveSplit, outsider),
    ).rejects.toThrow(/Only Members/)
    await expect(
      t.withIdentity(bob).mutation(api.pots.saveSplit, split(aliceId, carolId)),
    ).rejects.toThrow()
  })
})
