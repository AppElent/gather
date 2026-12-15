import { afterEach, expect, test, vi } from 'vitest'
import { bob, carol } from '../test/convexHarness'
import { HOME, seedEnergyGroups } from '../test/energyUsageFixture'
import { api } from './_generated/api'

afterEach(() => {
  vi.unstubAllGlobals()
})
const args = { ...HOME, id: 'zonneplan' }
test('only members can fetch supplier data, with no writes', async () => {
  const { t } = await seedEnergyGroups()
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ providers: [{ id: 'zonneplan', name: 'Zonneplan' }] }),
    )
    .mockResolvedValueOnce(
      Response.json({
        provider_charge: 0.02,
        energy_tax: 0.11085,
        spot_coefficient: 1,
      }),
    )
  vi.stubGlobal('fetch', request)
  for (const client of [t, t.withIdentity(carol)]) {
    await expect(client.action(api.energySuppliers.list, HOME)).rejects.toThrow()
    await expect(client.action(api.energySuppliers.rates, args)).rejects.toThrow()
  }
  expect(request).not.toHaveBeenCalled()
  const member = t.withIdentity(bob)
  expect(await member.action(api.energySuppliers.list, HOME)).toEqual([
    { id: 'zonneplan', name: 'Zonneplan' },
  ])
  expect(await member.action(api.energySuppliers.rates, args)).toMatchObject({
    rates: { markup: 0.01653, tax: 0.09161 },
  })
  expect(await t.run((ctx) => ctx.db.query('energyContracts').collect())).toEqual([])
})
test('upstream failure and invalid payloads leave manual entry available', async () => {
  const { t } = await seedEnergyGroups()
  const member = t.withIdentity(bob)
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockRejectedValueOnce(Error())
      .mockResolvedValueOnce(new Response('<html>')),
  )
  expect(await member.action(api.energySuppliers.list, HOME)).toEqual({
    problem: 'unavailable',
  })
  expect(await member.action(api.energySuppliers.rates, args)).toEqual({
    problem: 'invalid',
  })
})
