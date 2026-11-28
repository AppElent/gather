import { describe, expect, test } from 'vitest'
import { alice, bob, carol } from '../test/convexHarness'
import {
  DYNAMIC_TERMS,
  FIXED_TERMS,
  HOME,
  insertContract,
  insertSite,
  seedEnergyGroups,
} from '../test/energyUsageFixture'
import { api, internal } from './_generated/api'

/**
 * Energy contracts (APP-494): new tariffs are a new contract from their own
 * day, and only the latest contract may change.
 */

async function seedSite() {
  const seeded = await seedEnergyGroups()
  const siteId = await seeded.t.run((ctx) =>
    insertSite(ctx, seeded.homeId, seeded.aliceId),
  )
  return { ...seeded, siteId }
}

describe('save', () => {
  test('saves a new contract, trimming the supplier', async () => {
    const { t, homeId, siteId } = await seedSite()
    const id = await t.withIdentity(bob).mutation(api.energyContracts.save, {
      ...HOME,
      terms: { ...FIXED_TERMS, supplierName: '  Eneco  ' },
    })
    const row = await t.run((ctx) => ctx.db.get(id))
    expect(row).toMatchObject({
      groupId: homeId,
      siteId,
      ...FIXED_TERMS,
      supplierName: 'Eneco',
    })
  })

  test('edits the latest contract in place', async () => {
    const { t } = await seedSite()
    const as = t.withIdentity(bob)
    const id = await as.mutation(api.energyContracts.save, {
      ...HOME,
      terms: FIXED_TERMS,
    })
    const again = await as.mutation(api.energyContracts.save, {
      ...HOME,
      contractId: id,
      terms: { ...FIXED_TERMS, supplierName: '', vatPercent: 9 },
    })
    expect(again).toBe(id)
    const rows = await t.run((ctx) => ctx.db.query('energyContracts').collect())
    expect(rows).toHaveLength(1)
    expect(rows[0]?.vatPercent).toBe(9)
    expect(rows[0]?.supplierName).toBeUndefined()
  })

  test('refuses to edit an earlier contract, or move the latest before another', async () => {
    const { t, homeId, siteId } = await seedSite()
    const { earlier, latest } = await t.run(async (ctx) => ({
      earlier: await insertContract(ctx, homeId, siteId, FIXED_TERMS),
      latest: await insertContract(ctx, homeId, siteId, {
        ...FIXED_TERMS,
        validFrom: '2026-07-01',
      }),
    }))
    const as = t.withIdentity(bob)
    await expect(
      as.mutation(api.energyContracts.save, {
        ...HOME,
        contractId: earlier,
        terms: { ...FIXED_TERMS, vatPercent: 9 },
      }),
    ).rejects.toThrow('energy:notFound')
    await expect(
      as.mutation(api.energyContracts.save, {
        ...HOME,
        contractId: latest,
        terms: { ...FIXED_TERMS, validFrom: '2025-12-01' },
      }),
    ).rejects.toThrow('energy:notFound')
    const rows = await t.run((ctx) => ctx.db.query('energyContracts').collect())
    expect(rows.map((row) => [row.validFrom, row.vatPercent])).toEqual([
      ['2026-01-01', 21],
      ['2026-07-01', 21],
    ])
  })

  test('refuses a second contract from the same day', async () => {
    const { t } = await seedSite()
    const as = t.withIdentity(bob)
    await as.mutation(api.energyContracts.save, { ...HOME, terms: FIXED_TERMS })
    await expect(
      as.mutation(api.energyContracts.save, { ...HOME, terms: DYNAMIC_TERMS }),
    ).rejects.toThrow('energy:contractDateTaken')
  })

  test('refuses an invalid date or amount, or a fixed contract without tariffs', async () => {
    const { t } = await seedSite()
    const as = t.withIdentity(bob)
    for (const terms of [
      { ...FIXED_TERMS, validFrom: '1 januari' },
      { ...FIXED_TERMS, vatPercent: 121 },
      { ...FIXED_TERMS, energyTaxEurPerKwh: -0.1 },
      { ...FIXED_TERMS, monthlyFixedCents: -1 },
      { ...FIXED_TERMS, fixedTariffs: undefined },
    ]) {
      await expect(
        as.mutation(api.energyContracts.save, { ...HOME, terms }),
      ).rejects.toThrow('energy:contractInvalid')
    }
    expect(
      await t.run((ctx) => ctx.db.query('energyContracts').collect()),
    ).toEqual([])
  })

  test('drops fixed tariffs from a dynamic contract, and rounds cents', async () => {
    const { t } = await seedSite()
    const id = await t.withIdentity(bob).mutation(api.energyContracts.save, {
      ...HOME,
      terms: {
        ...DYNAMIC_TERMS,
        fixedTariffs: FIXED_TERMS.fixedTariffs,
        monthlyFixedCents: 2804.6,
        yearlyTaxCreditCents: 52494.6,
      },
    })
    const row = await t.run((ctx) => ctx.db.get(id))
    expect(row?.kind).toBe('dynamic')
    expect(row?.fixedTariffs).toBeUndefined()
    expect(row?.monthlyFixedCents).toBe(2805)
    expect(row?.yearlyTaxCreditCents).toBe(52495)
  })

  test('refuses without an address, a contract of another Group, outsiders and the signed out', async () => {
    const empty = await seedEnergyGroups()
    await expect(
      empty.t
        .withIdentity(alice)
        .mutation(api.energyContracts.save, { ...HOME, terms: FIXED_TERMS }),
    ).rejects.toThrow('energy:notFound')

    const { t, otherId, carolId } = await seedSite()
    const theirs = await t.run(async (ctx) => {
      const site = await insertSite(ctx, otherId, carolId)
      return insertContract(ctx, otherId, site, FIXED_TERMS)
    })
    await expect(
      t.withIdentity(bob).mutation(api.energyContracts.save, {
        ...HOME,
        contractId: theirs,
        terms: { ...FIXED_TERMS, validFrom: '2026-02-01' },
      }),
    ).rejects.toThrow('energy:notFound')
    expect((await t.run((ctx) => ctx.db.get(theirs)))?.validFrom).toBe(
      '2026-01-01',
    )
    await expect(
      t
        .withIdentity(carol)
        .mutation(api.energyContracts.save, { ...HOME, terms: FIXED_TERMS }),
    ).rejects.toThrow()
    await expect(
      t.mutation(api.energyContracts.save, { ...HOME, terms: FIXED_TERMS }),
    ).rejects.toThrow()
  })
})

describe('save, export credit and charge (APP-634)', () => {
  test('stores both and writes the fee as credit minus charge', async () => {
    const { t } = await seedSite()
    const id = await t.withIdentity(bob).mutation(api.energyContracts.save, {
      ...HOME,
      terms: {
        ...DYNAMIC_TERMS,
        exportFeeEurPerKwh: 0,
        exportCreditEurPerKwh: 0.07,
        exportChargeEurPerKwh: 0.115,
      },
    })
    const row = await t.run((ctx) => ctx.db.get(id))
    expect(row).toMatchObject({
      exportCreditEurPerKwh: 0.07,
      exportChargeEurPerKwh: 0.115,
      exportFeeEurPerKwh: -0.045,
    })
  })

  test('a phone from before the split sends a fee: its sign picks credit or charge', async () => {
    const { t } = await seedSite()
    const as = t.withIdentity(bob)
    const costs = await as.mutation(api.energyContracts.save, {
      ...HOME,
      terms: { ...DYNAMIC_TERMS, exportFeeEurPerKwh: -0.02 },
    })
    expect(await t.run((ctx) => ctx.db.get(costs))).toMatchObject({
      exportCreditEurPerKwh: 0,
      exportChargeEurPerKwh: 0.02,
      exportFeeEurPerKwh: -0.02,
    })
    const earns = await as.mutation(api.energyContracts.save, {
      ...HOME,
      terms: { ...DYNAMIC_TERMS, validFrom: '2026-06-01', exportFeeEurPerKwh: 0.03 },
    })
    expect(await t.run((ctx) => ctx.db.get(earns))).toMatchObject({
      exportCreditEurPerKwh: 0.03,
      exportChargeEurPerKwh: 0,
      exportFeeEurPerKwh: 0.03,
    })
  })

  test('an old phone editing a split contract keeps the split while the fee is unchanged', async () => {
    const { t } = await seedSite()
    const as = t.withIdentity(bob)
    const split = {
      ...DYNAMIC_TERMS,
      exportFeeEurPerKwh: -0.045,
      exportCreditEurPerKwh: 0.07,
      exportChargeEurPerKwh: 0.115,
    }
    const id = await as.mutation(api.energyContracts.save, { ...HOME, terms: split })
    // The old phone sends what it read back, without the two fields.
    const { exportCreditEurPerKwh, exportChargeEurPerKwh, ...old } = split
    await as.mutation(api.energyContracts.save, {
      ...HOME,
      contractId: id,
      terms: { ...old, vatPercent: 9 },
    })
    expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
      vatPercent: 9,
      exportCreditEurPerKwh: 0.07,
      exportChargeEurPerKwh: 0.115,
      exportFeeEurPerKwh: -0.045,
    })
    // A changed fee replaces the split.
    await as.mutation(api.energyContracts.save, {
      ...HOME,
      contractId: id,
      terms: { ...old, exportFeeEurPerKwh: 0.01 },
    })
    expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
      exportCreditEurPerKwh: 0.01,
      exportChargeEurPerKwh: 0,
      exportFeeEurPerKwh: 0.01,
    })
  })

  test('an old phone starting a new contract from a split one keeps its split', async () => {
    const { t } = await seedSite()
    const as = t.withIdentity(bob)
    const split = {
      ...DYNAMIC_TERMS,
      exportFeeEurPerKwh: -0.045,
      exportCreditEurPerKwh: 0.07,
      exportChargeEurPerKwh: 0.115,
    }
    await as.mutation(api.energyContracts.save, { ...HOME, terms: split })
    const { exportCreditEurPerKwh, exportChargeEurPerKwh, ...old } = split
    const id = await as.mutation(api.energyContracts.save, {
      ...HOME,
      terms: { ...old, validFrom: '2026-07-01' },
    })
    expect(await t.run((ctx) => ctx.db.get(id))).toMatchObject({
      exportCreditEurPerKwh: 0.07,
      exportChargeEurPerKwh: 0.115,
    })
  })

  test('refuses a negative credit or charge', async () => {
    const { t } = await seedSite()
    for (const terms of [
      { ...DYNAMIC_TERMS, exportCreditEurPerKwh: -0.01, exportChargeEurPerKwh: 0 },
      { ...DYNAMIC_TERMS, exportCreditEurPerKwh: 0, exportChargeEurPerKwh: -0.01 },
    ]) {
      await expect(
        t.withIdentity(bob).mutation(api.energyContracts.save, { ...HOME, terms }),
      ).rejects.toThrow(/contractInvalid/)
    }
  })
})

describe('list', () => {
  test('newest first, with the terms and without owner fields', async () => {
    const { t, homeId, siteId } = await seedSite()
    await t.run(async (ctx) => {
      await insertContract(ctx, homeId, siteId, FIXED_TERMS)
      await insertContract(ctx, homeId, siteId, {
        ...DYNAMIC_TERMS,
        validFrom: '2026-09-01',
      })
      await insertContract(ctx, homeId, siteId, {
        ...FIXED_TERMS,
        validFrom: '2026-04-01',
      })
    })
    const list = await t
      .withIdentity(bob)
      .query(api.energyContracts.list, HOME)
    expect(list?.map((each) => each.terms.validFrom)).toEqual([
      '2026-09-01',
      '2026-04-01',
      '2026-01-01',
    ])
    // DYNAMIC_TERMS predates the split: its fee −0.01 is listed as the charge.
    expect(list?.[0]?.terms).toEqual({
      ...DYNAMIC_TERMS,
      validFrom: '2026-09-01',
      exportCreditEurPerKwh: 0,
      exportChargeEurPerKwh: 0.01,
    })
    expect(list?.[0]?.terms).not.toHaveProperty('groupId')
  })

  test('is null without an address, and refused outside the Group', async () => {
    const empty = await seedEnergyGroups()
    expect(
      await empty.t.withIdentity(bob).query(api.energyContracts.list, HOME),
    ).toBeNull()
    const { t } = await seedSite()
    await expect(
      t.withIdentity(carol).query(api.energyContracts.list, HOME),
    ).rejects.toThrow()
    await expect(t.query(api.energyContracts.list, HOME)).rejects.toThrow()
  })
})

describe('backfillExportCreditCharge (APP-634)', () => {
  test('splits each old fee by its sign, dry first, and leaves split contracts alone', async () => {
    const { t, homeId, siteId } = await seedSite()
    const ids = await t.run(async (ctx) => ({
      earns: await insertContract(ctx, homeId, siteId, {
        ...DYNAMIC_TERMS,
        exportFeeEurPerKwh: 0.03,
      }),
      costs: await insertContract(ctx, homeId, siteId, {
        ...DYNAMIC_TERMS,
        validFrom: '2026-03-01',
        exportFeeEurPerKwh: -0.01,
      }),
      none: await insertContract(ctx, homeId, siteId, {
        ...FIXED_TERMS,
        validFrom: '2026-05-01',
      }),
      split: await insertContract(ctx, homeId, siteId, {
        ...DYNAMIC_TERMS,
        validFrom: '2026-07-01',
        exportFeeEurPerKwh: -0.045,
        exportCreditEurPerKwh: 0.07,
        exportChargeEurPerKwh: 0.115,
      }),
    }))
    const run = internal.maintenance.backfillExportCreditCharge

    const dry = await t.mutation(run, {})
    expect(dry).toMatchObject({ apply: false, scanned: 4, missing: 3, more: false })
    const untouched = await t.run((ctx) => ctx.db.get(ids.earns))
    expect(untouched?.exportCreditEurPerKwh).toBeUndefined()

    // Pages by cursor.
    let cursor: string | null = null
    let more = true
    while (more) {
      const page: { more: boolean; cursor: string } = await t.mutation(run, {
        apply: true,
        cursor,
        batch: 2,
      })
      more = page.more
      cursor = page.cursor
    }

    const rows = await t.run(async (ctx) => ({
      earns: await ctx.db.get(ids.earns),
      costs: await ctx.db.get(ids.costs),
      none: await ctx.db.get(ids.none),
      split: await ctx.db.get(ids.split),
    }))
    expect(rows.earns).toMatchObject({
      exportFeeEurPerKwh: 0.03,
      exportCreditEurPerKwh: 0.03,
      exportChargeEurPerKwh: 0,
    })
    expect(rows.costs).toMatchObject({
      exportFeeEurPerKwh: -0.01,
      exportCreditEurPerKwh: 0,
      exportChargeEurPerKwh: 0.01,
    })
    expect(rows.none).toMatchObject({
      exportFeeEurPerKwh: 0,
      exportCreditEurPerKwh: 0,
      exportChargeEurPerKwh: 0,
    })
    expect(rows.split).toMatchObject({
      exportCreditEurPerKwh: 0.07,
      exportChargeEurPerKwh: 0.115,
    })
    expect(await t.mutation(run, {})).toMatchObject({ missing: 0 })
  })
})
