import { describe, expect, it } from 'vitest'

import {
  fewestTransfers,
  type PotSettlement,
  paymentLinkOrNull,
  potBalances,
  settledBalances,
  splitPotExpense,
} from '../pots'

const balances = (entries: Record<string, number>) =>
  new Map(Object.entries(entries))

/** Applies the transfers and returns what is left; all zero when they settle. */
function after(start: Map<string, number>, transfers: PotSettlement[]) {
  return [...settledBalances(start, transfers).values()]
}

describe('fewestTransfers', () => {
  it('has nothing to do when everyone is at zero', () => {
    expect(fewestTransfers(balances({ anne: 0, bram: 0 }))).toEqual([])
  })

  it('pays one creditor back from each debtor', () => {
    const start = balances({ anne: 6000, bram: -2000, sam: -4000 })
    expect(fewestTransfers(start)).toEqual([
      { from: 'sam', to: 'anne', amountCents: 4000 },
      { from: 'bram', to: 'anne', amountCents: 2000 },
    ])
  })

  it('uses one transfer per cancelling pair', () => {
    const start = balances({ a: -500, b: 500, c: -300, d: 300, e: -200, f: 200 })
    const transfers = fewestTransfers(start)
    expect(transfers).toHaveLength(3)
    expect(transfers).toContainEqual({ from: 'a', to: 'b', amountCents: 500 })
    expect(transfers).toContainEqual({ from: 'c', to: 'd', amountCents: 300 })
    expect(transfers).toContainEqual({ from: 'e', to: 'f', amountCents: 200 })
  })

  it('beats largest-first pairing when a pair cancels', () => {
    // Largest-first: a→c 5, a→d 2, b→d 1, b→e 2: four transfers. b's −3 and
    // d's +3 cancel, so three will do.
    const start = balances({ a: -700, b: -300, c: 500, d: 300, e: 200 })
    const transfers = fewestTransfers(start)
    expect(transfers).toHaveLength(3)
    expect(transfers).toContainEqual({ from: 'b', to: 'd', amountCents: 300 })
    expect(after(start, transfers).every((cents) => cents === 0)).toBe(true)
  })

  it('never needs more than one fewer than the people with a balance', () => {
    const start = balances({ a: -1234, b: -4321, c: 1500, d: 1555, e: 2500 })
    const transfers = fewestTransfers(start)
    expect(transfers.length).toBeLessThanOrEqual(4)
    expect(after(start, transfers).every((cents) => cents === 0)).toBe(true)
  })

  it('settles the design’s Texel weekend in three transfers', () => {
    // designs/shared-costs: Anne, Bram, Sam and the guest Noor.
    const people = ['anne', 'bram', 'sam', 'noor']
    const expense = (
      paidBy: string,
      amountCents: number,
      mode: 'equal' | 'shares' | 'exact',
      parts: { participantId: string; shares?: number; owedCents?: number }[],
    ) => {
      const owed = splitPotExpense({ amountCents, paidBy, mode, parts })
      return {
        paidBy,
        amountCents,
        parts: parts.map((part, index) => ({
          participantId: part.participantId,
          owedCents: owed[index],
        })),
      }
    }
    const all = people.map((participantId) => ({ participantId }))
    const start = potBalances(people, [
      expense('anne', 48_000, 'equal', all),
      expense('bram', 12_640, 'shares', [
        { participantId: 'anne', shares: 2 },
        { participantId: 'bram', shares: 1 },
        { participantId: 'sam', shares: 1 },
      ]),
      expense('sam', 9600, 'exact', [
        { participantId: 'anne', owedCents: 3600 },
        { participantId: 'bram', owedCents: 2400 },
        { participantId: 'sam', owedCents: 2400 },
        { participantId: 'noor', owedCents: 1200 },
      ]),
      expense('noor', 18_400, 'equal', all),
    ])
    const transfers = fewestTransfers(start)
    expect(transfers).toHaveLength(3)
    expect(after(start, transfers).every((cents) => cents === 0)).toBe(true)
  })

  it('falls back to pairing for a pot too large to search', () => {
    const entries: Record<string, number> = {}
    for (let i = 0; i < 20; i++) entries[`p${i}`] = i % 2 === 0 ? 100 + i : -(100 + i - 1)
    // Make the sum zero.
    const sum = Object.values(entries).reduce((s, c) => s + c, 0)
    entries.p19 -= sum
    const start = balances(entries)
    const transfers = fewestTransfers(start)
    expect(after(start, transfers).every((cents) => cents === 0)).toBe(true)
    expect(transfers.length).toBeLessThanOrEqual(19)
  })

  it('gives the same answer for the same balances', () => {
    const start = balances({ a: -9, b: -5, c: -3, d: 7, e: 6, f: 4 })
    expect(fewestTransfers(start)).toEqual(fewestTransfers(start))
  })

  it('matches a brute-force minimum on random small pots', () => {
    let seed = 7
    const random = () => {
      seed = (seed * 1_103_515_245 + 12_345) % 2 ** 31
      return seed / 2 ** 31
    }
    for (let round = 0; round < 200; round++) {
      const n = 2 + Math.floor(random() * 6)
      const values = Array.from({ length: n - 1 }, () =>
        Math.floor(random() * 21) - 10,
      )
      values.push(-values.reduce((s, c) => s + c, 0))
      const start = new Map(values.map((cents, i) => [`p${i}`, cents]))
      const transfers = fewestTransfers(start)
      expect(after(start, transfers).every((cents) => cents === 0)).toBe(true)
      expect(transfers.length).toBe(bruteForceMinimum(values))
    }
  })
})

/** n − the most disjoint zero-sum groups, by trying every partition. */
function bruteForceMinimum(values: number[]): number {
  const nonZero = values.filter((v) => v !== 0)
  const n = nonZero.length
  let most = 0
  const search = (left: number[], groups: number) => {
    if (left.length === 0) {
      most = Math.max(most, groups)
      return
    }
    const [first, ...rest] = left
    // Choose which of `rest` join `first` in its group.
    for (let mask = 0; mask < 1 << rest.length; mask++) {
      let sum = nonZero[first]
      const inGroup = new Set<number>()
      rest.forEach((index, bit) => {
        if (mask & (1 << bit)) {
          sum += nonZero[index]
          inGroup.add(index)
        }
      })
      if (sum === 0) search(rest.filter((i) => !inGroup.has(i)), groups + 1)
    }
  }
  search(
    nonZero.map((_, i) => i),
    0,
  )
  return n - most
}

describe('settledBalances', () => {
  it('moves the payer up and the person paid down', () => {
    expect(
      settledBalances(balances({ anne: 2340, bram: -2340 }), [
        { from: 'bram', to: 'anne', amountCents: 2340 },
      ]),
    ).toEqual(balances({ anne: 0, bram: 0 }))
  })
})

describe('paymentLinkOrNull', () => {
  it('keeps an https link, trimmed', () => {
    expect(paymentLinkOrNull('  https://tikkie.me/pay/Noor/7Hk2 ')).toBe(
      'https://tikkie.me/pay/Noor/7Hk2',
    )
    expect(paymentLinkOrNull('https://bunq.me/Anne/23.40')).toBe(
      'https://bunq.me/Anne/23.40',
    )
  })

  it('refuses anything that is not an https link', () => {
    for (const text of [
      '',
      'http://tikkie.me/pay/x',
      'tikkie.me/pay/x',
      'javascript:alert(1)',
      'https://localhost/pay',
      'https://user:pw@bank.nl/pay',
      'https://bank.nl/pay me',
      `https://bank.nl/${'x'.repeat(600)}`,
      // What a person reads must be the host that opens.
      'https://evil.com\\.tikkie.me/p',
      'https://tіkkie.me/pay', // a Cyrillic і
      'https://tikkie.me\u202e/em.live',
      'https://tikkie.me/pay\u200b/x',
      'https://tikkie.me/pay\u0007',
    ]) {
      expect(paymentLinkOrNull(text)).toBeNull()
    }
  })
})
