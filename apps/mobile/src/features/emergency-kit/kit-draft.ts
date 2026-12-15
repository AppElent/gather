import { isIsoDate } from '@gather/core/civil-date'
import { kitStock, parseKitAmount } from '@gather/core/emergency-kit'
import {
  GROCERY_QUANTITY_MAX,
  GROCERY_UNITS,
  type GroceryUnit,
} from '@gather/core/groceries'
import type { FunctionArgs } from 'convex/server'
import { randomUUID } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import type { api, Id } from '../../convex/api'
import type { Batch, Item, Overview } from './kit-page'

type Command = FunctionArgs<typeof api.emergencyKit.save>['command']
export type Kind = Command['kind'] | 'water' | 'settings'
export type Context = {
  kind: Kind
  item?: Item
  batch?: Batch
  data: Overview
  today: string
}
export type Fields = {
  name: string
  amount: string
  unit: GroceryUnit
  dateKind: Batch['dateKind']
  labelDay: string
  place: string
  listId?: Id<'taskLists'>
  reminders: boolean
}
export interface Draft extends Fields {
  revision: number
  shortageId?: string
  expectedLeadDays: number
  expectedReminders: boolean
  // A transport failure may happen *after* the transaction commits. Keep
  // the exact original intention until a receipt or a refusal is received.
  sent?: { requestId: string; command: Command }
}
export function freshDraft(
  { kind, item, batch, data }: Context,
  number: (n: number) => string,
  water: string,
): Draft {
  const value =
    kind === 'target'
      ? item?.targetMilli
      : kind === 'correct'
        ? batch?.quantityMilli
        : undefined
  return {
    name: item?.name ?? (kind === 'water' ? water : ''),
    unit: item?.unit ?? (kind === 'water' ? 'l' : 'stuks'),
    amount:
      kind === 'settings'
        ? String(data.leadDays)
        : value !== undefined
          ? number(value)
          : '',
    dateKind: batch?.dateKind ?? 'unknown',
    labelDay: batch?.labelDay ?? '',
    place: batch?.place ?? '',
    reminders: data.reminders,
    revision: batch?.revision ?? item?.revision ?? 0,
    shortageId: item?.shortageId,
    expectedLeadDays: data.leadDays,
    expectedReminders: data.reminders,
  }
}

export function changedElsewhere(
  { item, batch, kind, data }: Context,
  draft: Draft,
) {
  if (draft.sent) return false
  if (kind === 'settings')
    return (
      draft.expectedLeadDays !== data.leadDays ||
      draft.expectedReminders !== data.reminders
    )
  if (kind === 'add') return false
  return (batch?.revision ?? item?.revision ?? 0) !== draft.revision
}

export function submission(
  { kind, item, batch, data, today }: Context,
  d: Draft,
) {
  if (d.sent) return { command: d.sent.command }
  if (batch?.quantityMilli === 0) return { error: 'kitMissing' } as const
  if (kind === 'settings') {
    const leadDays = Number(d.amount)
    if (!/^\d{1,3}$/.test(d.amount.trim()) || leadDays > 365)
      return { error: 'invalidDays' } as const
    if (d.reminders && !data.timeZone) return { error: 'kitZone' } as const
    return {
      settings: {
        leadDays,
        reminders: d.reminders,
        expectedLeadDays: d.expectedLeadDays,
        expectedReminders: d.expectedReminders,
      },
    }
  }
  if (kind === 'list') {
    if (
      !item ||
      !d.shortageId ||
      item.shortageId !== d.shortageId ||
      item.listedShortageId === d.shortageId
    )
      return { error: 'kitMissing' } as const
    if (kitStock(item, data.batches).missingMilli > GROCERY_QUANTITY_MAX * 1000)
      return { error: 'kitLimit' } as const
    if (!d.listId) return { error: 'list' } as const
    if (!data.lists.some((l) => l._id === d.listId))
      return { error: 'kitMissing' } as const
    return {
      command: {
        kind,
        itemId: item._id,
        listId: d.listId,
        revision: d.revision,
        shortageId: d.shortageId,
      } satisfies Command,
    }
  }
  if ((kind === 'create' || kind === 'water') && !d.name.trim())
    return { error: 'invalidName' } as const
  const quantityMilli = parseKitAmount(d.amount, item?.unit ?? d.unit)
  if (quantityMilli === null || (!quantityMilli && kind !== 'correct'))
    return { error: 'invalidAmount' } as const
  if (kind === 'water' || kind === 'create')
    return {
      command: {
        kind: 'create',
        name: d.name.trim(),
        unit: d.unit,
        targetMilli: quantityMilli,
      } satisfies Command,
    }
  if (!item) return { error: 'kitMissing' } as const
  if (kind === 'target')
    return {
      command: {
        kind,
        itemId: item._id,
        targetMilli: quantityMilli,
        revision: d.revision,
      } satisfies Command,
    }
  if (kind === 'take') {
    if (!batch || (batch.labelDay && batch.labelDay < today))
      return { error: 'passed' } as const
    if (quantityMilli > batch.quantityMilli)
      return { error: 'tooMuch' } as const
    return {
      command: {
        kind,
        batchId: batch._id,
        deviceZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        revision: d.revision,
        quantityMilli,
      } satisfies Command,
    }
  }
  const dated = d.dateKind === 'bestBefore' || d.dateKind === 'useBy'
  if (dated && (!isIsoDate(d.labelDay) || d.labelDay < '1000-01-01'))
    return { error: 'invalidDate' } as const
  const contents = {
    quantityMilli,
    dateKind: d.dateKind,
    ...(dated ? { labelDay: d.labelDay } : {}),
    ...(d.place.trim() ? { place: d.place.trim() } : {}),
  }
  if (kind === 'add')
    return {
      command: { kind, itemId: item._id, ...contents } satisfies Command,
    }
  if (!batch) return { error: 'kitMissing' } as const
  return {
    command: {
      kind,
      batchId: batch._id,
      revision: d.revision,
      ...contents,
    } satisfies Command,
  }
}

export function toSend(draft: Draft, command: Command) {
  return draft.sent ?? { command, requestId: randomUUID() }
}

export function draftKey(
  account: string,
  group: string,
  { kind, item, batch }: Context,
) {
  return [
    'kit',
    'v1',
    account,
    group,
    kind,
    batch?._id ?? item?._id ?? 'new',
  ].join('.')
}

const options = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
}

// Only an empty key means a new edit. A damaged entry or locked keychain
// could hide an unconfirmed request, so require recovery or explicit discard.
export function readDraft(key: string): Draft | undefined | null {
  try {
    const raw = SecureStore.getItem(key, options)
    if (!raw) return undefined
    const d: Draft = JSON.parse(raw)
    if (
      !d ||
      typeof d.amount !== 'string' ||
      typeof d.name !== 'string' ||
      typeof d.place !== 'string' ||
      !GROCERY_UNITS.includes(d.unit) ||
      !['bestBefore', 'useBy', 'unknown', 'none'].includes(d.dateKind) ||
      typeof d.labelDay !== 'string' ||
      (d.labelDay !== '' && !isIsoDate(d.labelDay)) ||
      !Number.isInteger(d.revision) ||
      typeof d.reminders !== 'boolean' ||
      typeof d.expectedReminders !== 'boolean' ||
      !Number.isInteger(d.expectedLeadDays) ||
      ('sent' in d && (!d.sent?.requestId || !d.sent.command?.kind))
    )
      return null
    return d
  } catch {
    return null
  }
}

export function keepDraft(key: string, value: Draft | null) {
  try {
    // Synchronous so that a late cleanup cannot erase a newly opened draft.
    SecureStore.setItem(key, value ? JSON.stringify(value) : '', options)
    return true
  } catch {
    return false
  }
}
