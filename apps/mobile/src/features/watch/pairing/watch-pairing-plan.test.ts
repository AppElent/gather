/**
 * What the phone does next for its watch (APP-658): pair a watch with Gather
 * and no key, hand the kept key over once per launch, follow a switch of the
 * Current Group, forget a key that ended, and stay unpaired after Ontkoppelen.
 */
import { describe, expect, test } from 'vitest'

import type { WatchState } from '../../../../modules/watch-connectivity'
import {
  planWatchPairing,
  type StoredWatchPairing,
  type WatchPairingInput,
  watchModuleOrder,
  watchReady,
} from './watch-pairing-plan'

const ready: WatchState = {
  supported: true,
  activated: true,
  paired: true,
  watchAppInstalled: true,
  pending: false,
}

const stored: StoredWatchPairing = {
  userId: 'user_1',
  sessionId: 'sess_1',
  deviceId: 'device_1',
  key: `gw_${'a'.repeat(64)}`,
  siteUrl: 'https://example.convex.site',
  groupId: 'group_home',
  groupName: 'Home',
  followedGroupId: 'group_home',
  groceryListId: null,
}

function input(over: Partial<WatchPairingInput> = {}): WatchPairingInput {
  return {
    watch: ready,
    stored,
    account: { userId: 'user_1', sessionId: 'sess_1' },
    currentGroupId: 'group_home',
    optedOut: false,
    deviceIds: ['device_1'],
    sent: true,
    ...over,
  }
}

describe('planWatchPairing', () => {
  test('pairs a watch that has Gather and no key, in the Current Group', () => {
    expect(planWatchPairing(input({ stored: null, deviceIds: [] }))).toEqual({
      kind: 'pair',
      groupId: 'group_home',
      groceryListId: null,
    })
  })

  test('waits for the watch list before pairing, and asks nothing of a watch that cannot take a key', () => {
    expect(planWatchPairing(input({ stored: null, deviceIds: undefined }))).toEqual({ kind: 'none' })
    for (const watch of [
      { supported: false } as const,
      { ...ready, activated: false },
      { ...ready, paired: false },
      { ...ready, watchAppInstalled: false },
    ]) {
      expect(watchReady(watch)).toBe(false)
      expect(planWatchPairing(input({ stored: null, deviceIds: [], watch }))).toEqual({ kind: 'none' })
    }
  })

  test('stays unpaired after Ontkoppelen', () => {
    expect(planWatchPairing(input({ stored: null, deviceIds: [], optedOut: true }))).toEqual({
      kind: 'none',
    })
  })

  test('hands the kept key over again until it went, then does nothing', () => {
    expect(planWatchPairing(input({ sent: false }))).toEqual({ kind: 'send' })
    expect(planWatchPairing(input())).toEqual({ kind: 'none' })
  })

  test('follows a switch of the Current Group with a new key and the Group’s own list', () => {
    expect(
      planWatchPairing(
        input({ stored: { ...stored, groceryListId: 'list_1' }, currentGroupId: 'group_club' }),
      ),
    ).toEqual({ kind: 'pair', groupId: 'group_club', groceryListId: null })
  })

  test('only follows, with the same key, when the phone switches to the Group the watch shows', () => {
    const picked = { ...stored, groupId: 'group_club', followedGroupId: 'group_home', groceryListId: 'list_1' }
    expect(planWatchPairing(input({ stored: picked, currentGroupId: 'group_club' }))).toEqual({
      kind: 'follow',
    })
  })

  test('keeps a Group picked for the watch while the Current Group stays', () => {
    const picked = { ...stored, groupId: 'group_club', followedGroupId: 'group_home' }
    expect(planWatchPairing(input({ stored: picked }))).toEqual({ kind: 'none' })
  })

  test('forgets a key revoked elsewhere, or made under another account or session', () => {
    expect(planWatchPairing(input({ deviceIds: ['device_2'] }))).toEqual({ kind: 'forget' })
    expect(planWatchPairing(input({ account: { userId: 'user_2', sessionId: 'sess_1' } }))).toEqual({
      kind: 'forget',
    })
    expect(planWatchPairing(input({ account: { userId: 'user_1', sessionId: 'sess_2' } }))).toEqual({
      kind: 'forget',
    })
    // Even with the watch out of reach: the context waits for it.
    expect(planWatchPairing(input({ deviceIds: [], watch: { ...ready, paired: false } }))).toEqual({
      kind: 'forget',
    })
  })

  test('does not take a key for revoked while the watch list loads', () => {
    expect(planWatchPairing(input({ deviceIds: undefined }))).toEqual({ kind: 'none' })
  })
})

describe('watchModuleOrder', () => {
  test('puts each watch Module where the first phone Module it stands for is', () => {
    expect(watchModuleOrder(['loyalty-cards', 'recipes', 'tasks', 'groceries', 'calendar'])).toEqual([
      'cards',
      'today',
      'groceries',
    ])
  })

  test('leaves out what the phone does not place, so the watch keeps its own order', () => {
    expect(watchModuleOrder(['recipes', 'notes'])).toEqual([])
    expect(watchModuleOrder(['groceries'])).toEqual(['groceries'])
  })
})
