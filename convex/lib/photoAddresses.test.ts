/**
 * A signer imports its HMAC key once, however many files it signs (APP-1924):
 * a pot with many receipts, or a list with many recipe photos, signs every
 * address under the same imported key.
 */
import { afterEach, describe, expect, test, vi } from 'vitest'
import type { Id } from '../_generated/dataModel'
import {
  isPotReceiptSignature,
  newPhotoAddressSecret,
  potReceiptAddress,
  recipePhotoAddress,
} from './photoAddresses'

const key = {
  _id: 'key1' as Id<'photoAddressKeys'>,
  secret: newPhotoAddressSecret(),
}

afterEach(() => vi.restoreAllMocks())

describe('photo address signing', () => {
  test('many addresses under one key row import the key once', async () => {
    const importKey = vi.spyOn(crypto.subtle, 'importKey')
    const row = { ...key }
    for (let i = 0; i < 5; i++) {
      await potReceiptAddress(
        row,
        `expense${i}` as Id<'potExpenses'>,
        `file${i}` as Id<'_storage'>,
      )
      await recipePhotoAddress(row, `photo${i}` as Id<'_storage'>)
    }
    expect(importKey).toHaveBeenCalledTimes(1)
  })

  test('a cached key still signs what the route accepts', async () => {
    const row = { ...key }
    const expenseId = 'expense1' as Id<'potExpenses'>
    const storageId = 'file1' as Id<'_storage'>
    await potReceiptAddress(row, expenseId, storageId)
    const address = new URL(
      await potReceiptAddress(row, expenseId, storageId),
      'https://site.test',
    )
    const signature = address.searchParams.get('s') ?? ''
    expect(
      await isPotReceiptSignature(row.secret, expenseId, storageId, signature),
    ).toBe(true)
    expect(
      await isPotReceiptSignature(row.secret, expenseId, 'file2', signature),
    ).toBe(false)
  })
})
