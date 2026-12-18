import { describe, expect, test } from 'vitest'
import type { Id } from '../../../convex/_generated/dataModel'
import {
  amountText,
  EMPTY_DRAFT,
  outcomeOf,
  type Person,
  peopleOf,
  type SplitDraft,
  savePayload,
} from './splitDraft'

const member = (id: string, name: string): Person => ({
  id,
  name,
  userId: id as Id<'users'>,
})
const NORA = member('n', 'Nora')
const SAM = member('s', 'Sam')
const MEMBERS = [NORA, SAM]

const draft = (more: Partial<SplitDraft> = {}): SplitDraft => ({
  ...EMPTY_DRAFT,
  payments: [{ key: 1, personId: 's', amountCents: 1001 }],
  names: { s: 'Sam' },
  ...more,
})

describe('outcomeOf', () => {
  test('null participants are everybody, to the cent', () => {
    const { participantIds, result, balances } = outcomeOf(draft(), MEMBERS)
    expect(participantIds).toEqual(['n', 's'])
    expect([...result.owedCents.values()]).toEqual([501, 500])
    expect(balances).toBe(true)
  })

  test.each([
    ['5,01', '5', true],
    ['5', '5', false],
    ['x', '10,01', false],
    ['-1', '11,01', false],
    ['', '10.01', true],
  ])('custom %s and %s: usable is %s', (n, s, usable) => {
    const custom = draft({ mode: 'custom', customAmounts: { n, s } })
    expect(outcomeOf(custom, MEMBERS).balances).toBe(usable)
  })
})

test('a payer who leaves mid-calculation keeps their name and their payment', () => {
  const left = draft()
  const people = peopleOf([NORA], left)
  const payload = savePayload('g', 'Trip', left, outcomeOf(left, people), people)
  expect(payload.payments[0].party).toEqual({ userId: undefined, name: 'Sam' })
  expect(payload.totalCents).toBe(1001)
})

test('a participant who leaves mid-calculation keeps their part', () => {
  const chosen = draft({
    participantIds: ['n', 's'],
    names: { n: 'Nora', s: 'Sam' },
  })
  const { result } = outcomeOf(chosen, peopleOf([SAM], chosen))
  expect([...result.owedCents.values()]).toEqual([501, 500])
})


test('an amount is typed back in the reader’s decimal mark, without grouping', () => {
  expect(amountText(123456, 'nl')).toBe('1234,56')
  expect(amountText(123456, 'en')).toBe('1234.56')
  expect(amountText(42000, 'en')).toBe('420')
})
