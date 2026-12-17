import { expect, test, vi } from 'vitest'
import { Route } from './_app/energy/costs'

vi.mock('@tanstack/react-router', () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}))
vi.mock('../components/energy/EnergyCostsPage', () => ({
  EnergyCostsPage: () => null,
}))

const validate = Route.options.validateSearch as (
  search: Record<string, unknown>,
) => { month?: string }

test('keeps a month that exists', () => {
  expect(validate({ month: '2026-10' })).toEqual({ month: '2026-10' })
})

test.each([
  undefined,
  '',
  '2026-13',
  '2026-1',
  '2026-10-01',
  '0000-01',
  202610,
  ['2026-10'],
])('drops %j, so Costs opens on this month', (month) => {
  expect(validate({ month })).toEqual({})
})
