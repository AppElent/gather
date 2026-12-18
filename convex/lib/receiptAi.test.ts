import { describe, expect, test, vi } from 'vitest'
import {
  isCalendarDate,
  readReceiptWithAi,
  receiptReadingOf,
  toBase64,
} from './receiptAi'

function answer(input: unknown, ok = true): Response {
  return {
    ok,
    json: async () => ({
      content: [{ type: 'tool_use', name: 'read_receipt', input }],
    }),
  } as Response
}

const image = { data: 'aGk=', mediaType: 'image/jpeg' as const }

describe('readReceiptWithAi', () => {
  test('reads the total in cents, the date and the shop', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(
        answer({
          total: 126.4,
          date: '2026-11-14',
          shop: 'Albert Heijn Den Burg',
          category: 'groceries',
        }),
      )
    expect(await readReceiptWithAi(image, 'key', fetchImpl)).toEqual({
      amountCents: 12640,
      date: '2026-11-14',
      shop: 'Albert Heijn Den Burg',
      category: 'groceries',
    })
  })

  test('sends the photo as an image block with the tool forced', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({ total: 1 }))
    await readReceiptWithAi(image, 'key', fetchImpl)
    const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
    expect(body.tool_choice).toEqual({ type: 'tool', name: 'read_receipt' })
    expect(body.messages[0].content[0]).toEqual({
      type: 'image',
      source: { type: 'base64', media_type: 'image/jpeg', data: 'aGk=' },
    })
  })

  test('is null when no answer came', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(answer({}, false))
    expect(await readReceiptWithAi(image, 'key', fetchImpl)).toBeNull()
    const failing = vi.fn().mockRejectedValue(new Error('offline'))
    expect(await readReceiptWithAi(image, 'key', failing)).toBeNull()
  })
})

describe('receiptReadingOf', () => {
  test('drops what is not plausible', () => {
    expect(
      receiptReadingOf({ total: -3, date: '2026-02-30', shop: '   ' }),
    ).toEqual({ category: 'other' })
    expect(receiptReadingOf({ total: '12', date: 20261114, shop: 7 })).toEqual(
      { category: 'other' },
    )
    expect(receiptReadingOf({ total: 1e12 })).toEqual({ category: 'other' })
  })

  test('rounds to whole cents and tidies the shop name', () => {
    expect(
      receiptReadingOf({ total: 0.1 + 0.2, shop: ' Jumbo\n Texel\u0007 ' }),
    ).toEqual({ amountCents: 30, shop: 'Jumbo Texel', category: 'other' })
  })

  test('keeps a known category', () => {
    expect(receiptReadingOf({ category: 'food' }).category).toBe('food')
    expect(receiptReadingOf({ category: 'stay' }).category).toBe('stay')
  })

  test('a missing or unknown category is other', () => {
    expect(receiptReadingOf({}).category).toBe('other')
    expect(receiptReadingOf({ category: 'fuel' }).category).toBe('other')
    expect(receiptReadingOf({ category: 42 }).category).toBe('other')
  })

  test('cuts a long shop name to a description', () => {
    expect(receiptReadingOf({ shop: 'x'.repeat(500) }).shop).toHaveLength(200)
  })
})

test('isCalendarDate', () => {
  expect(isCalendarDate('2026-11-14')).toBe(true)
  expect(isCalendarDate('2024-02-29')).toBe(true)
  expect(isCalendarDate('2026-02-29')).toBe(false)
  expect(isCalendarDate('14-11-2026')).toBe(false)
  expect(isCalendarDate('1999-01-01')).toBe(false)
})

test('toBase64 matches btoa over the bytes', () => {
  const bytes = new Uint8Array(70_000).map((_, i) => i % 256)
  expect(atob(toBase64(bytes)).length).toBe(70_000)
  expect(toBase64(new TextEncoder().encode('hi'))).toBe('aGk=')
})
