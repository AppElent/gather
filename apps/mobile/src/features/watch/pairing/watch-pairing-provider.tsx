/**
 * Keeps this phone's Apple Watch paired (APP-658, `docs/contracts/watch-api.md`).
 *
 * Mounted inside the Group gate, so it always has a signed-in caller and a
 * Current Group. It reads the watch's state from `modules/watch-connectivity`
 * and runs `planWatchPairing` one step at a time: pair a watch that has
 * Gather and no key, hand the kept key over again on each launch, follow a
 * switch of the Current Group, and forget a key that ended elsewhere.
 * Settings › Apple Watch reads it through `useWatchPairing` to show the watch,
 * pick its Group and list, and unpair it.
 *
 * Nothing is asked of a phone without a watch: on Android, an iPad or a build
 * without the module the state is `supported: false` and no query runs.
 */
import { useAuth } from '@clerk/expo'
import { flattenModuleOrder } from '@gather/core/module-arrangement'
import { useConvexAuth, useMutation } from 'convex/react'
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'

import {
  addWatchStateListener,
  getWatchState,
  updateWatchContext,
  type WatchState,
} from '../../../../modules/watch-connectivity'
import { api, type Id } from '../../../convex/api'
import { useLiveQuery } from '../../../convex/queries'
import { useGroup } from '../../../group/GroupProvider'
import { useModuleArrangement } from '../../../prefs/moduleArrangement'
import { watchPairingContext, watchUnpairedContext } from './watch-pairing-context'
import {
  planWatchPairing,
  type StoredWatchPairing,
  type WatchPairingStep,
  watchModuleOrder,
} from './watch-pairing-plan'
import {
  clearOptedOut,
  clearPairing,
  loadPairing,
  readOptedOut,
  savePairing,
  watchInstallId,
  writeOptedOut,
} from './watch-pairing-store'

export type WatchDevice = {
  deviceId: string
  lastSeenAt: number | null
  createdAt: number
}

export type WatchPairingValue = {
  watch: WatchState
  /** The pairing this phone made; undefined while the Keychain answers. */
  pairing: StoredWatchPairing | null | undefined
  /** The server's row for it, with when the watch was last seen. */
  device: WatchDevice | null
  /** Ontkoppelen was pressed: the watch is not paired by itself. */
  optedOut: boolean
  /** A pairing, a choice or an unpairing is on its way. */
  busy: boolean
  /** The last step failed; nothing more is tried until `retry`. */
  failed: boolean
  /** What failed: Try again unpairs again after a failed Ontkoppelen. */
  failedAction: 'pair' | 'unpair' | null
  /** Move the watch to a Group and list, with a new key. */
  choose: (groupId: Id<'groups'>, groceryListId: Id<'taskLists'> | null) => Promise<void>
  /** Revoke the key, wipe the watch, and stop pairing by itself. */
  unpair: () => Promise<boolean>
  /** Pair again after Ontkoppelen, or after a failure. */
  retry: () => void
}

const WatchPairingContext = createContext<WatchPairingValue | null>(null)

export function useWatchPairing(): WatchPairingValue {
  const value = use(WatchPairingContext)
  if (!value) throw new Error('useWatchPairing must be used within WatchPairingProvider')
  return value
}

/**
 * Set by sign-out until the next provider mounts: the provider stays mounted
 * while Clerk ends the session, and must not pair the watch again meanwhile.
 */
let leaving = false

/**
 * Bumped by each sign-out: work already on its way when it happened (a
 * `watch.pair` in flight) checks it before keeping or handing over a key, so
 * the dead key never follows the wipe to the watch.
 */
let signOuts = 0

/**
 * Sign-out on this phone (`auth/useSignOut.ts`): the watch wipes its key and
 * copies, and the phone forgets the pairing. The server ends the key with the
 * session (`watch.forgetSession`). An Ontkoppelen stays: it is this account's.
 */
export function forgetWatchOnThisPhone() {
  leaving = true
  signOuts += 1
  updateWatchContext(watchUnpairedContext()).catch(() => {})
  void clearPairing()
}

/** What went to the watch: a change of any of it is sent again. */
function sentSignature(pairing: StoredWatchPairing, order: readonly string[]) {
  return JSON.stringify([pairing.key, pairing.groupName, order])
}

export function WatchPairingProvider({ children }: { children: ReactNode }) {
  const { group, groups } = useGroup()
  const { userId, sessionId } = useAuth()
  const pair = useMutation(api.watch.pair)
  const revoke = useMutation(api.watch.revoke)

  const [watch, setWatch] = useState<WatchState>(getWatchState)
  const [stored, setStored] = useState<StoredWatchPairing | null | undefined>(undefined)
  const [optedOut, setOptedOut] = useState(() => (userId ? readOptedOut(userId) : false))
  const [sent, setSent] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [failedAction, setFailedAction] = useState<'pair' | 'unpair' | null>(null)
  const failed = failedAction !== null
  // A Group or list picked on Settings that failed: Try again picks it again.
  const failedChoice = useRef<{ groupId: Id<'groups'>; groceryListId: Id<'taskLists'> | null } | null>(
    null,
  )
  const running = useRef(false)
  // A new mount is a new sign-in: read once, before the first plan.
  useState(() => {
    leaving = false
    return null
  })

  useEffect(() => {
    const subscription = addWatchStateListener(setWatch)
    setWatch(getWatchState())
    return () => subscription?.remove()
  }, [])

  useEffect(() => {
    let live = true
    void loadPairing().then((pairing) => {
      if (live) setStored(pairing)
    })
    return () => {
      live = false
    }
  }, [])

  // Skipped without a token, as in `GroupProvider`: asked anonymously the list
  // is `[]`, which would read as every key revoked and wipe the watch.
  const { isAuthenticated } = useConvexAuth()
  const devices = useLiveQuery(
    api.watch.devices,
    watch.supported && isAuthenticated ? {} : 'skip',
  )
  const deviceIds = useMemo(() => devices?.map((device) => device.deviceId as string), [devices])

  const watchGroup = groups.find((each) => each._id === stored?.groupId) ?? group
  const { arrangement } = useModuleArrangement(watchGroup.slug)
  const order = useMemo(
    () =>
      watchModuleOrder([
        ...arrangement.pinned.map((module) => module.id),
        ...flattenModuleOrder(arrangement.groups),
      ]),
    [arrangement],
  )

  /** Asks for a key for `groupId` and hands it over. */
  const pairWith = useCallback(
    async (groupId: string, groceryListId: string | null) => {
      const target = groups.find((each) => each._id === groupId)
      if (!target || !userId || !sessionId) return
      const since = signOuts
      const answer = await pair({
        groupSlug: target.slug,
        installId: watchInstallId(),
        sessionId,
        ...(groceryListId ? { groceryListId: groceryListId as Id<'taskLists'> } : {}),
      })
      const context = watchPairingContext(answer, { id: target._id, name: target.name }, order)
      const next: StoredWatchPairing = {
        userId,
        sessionId,
        deviceId: answer.deviceId,
        key: answer.key,
        siteUrl: context.siteUrl,
        groupId: target._id,
        groupName: target.name,
        followedGroupId: group._id,
        groceryListId,
      }
      if (since !== signOuts) return
      await savePairing(next)
      if (since !== signOuts) {
        await clearPairing()
        return
      }
      setStored(next)
      await updateWatchContext(context)
      setSent(sentSignature(next, order))
    },
    [groups, group._id, userId, sessionId, pair, order],
  )

  const run = useCallback(
    async (step: WatchPairingStep) => {
      if (running.current || step.kind === 'none') return
      running.current = true
      setBusy(true)
      try {
        if (step.kind === 'pair') await pairWith(step.groupId, step.groceryListId)
        else if (step.kind === 'send' && stored) {
          const context = watchPairingContext(
            { deviceId: stored.deviceId, key: stored.key, siteUrl: stored.siteUrl },
            { id: stored.groupId, name: stored.groupName },
            order,
          )
          await updateWatchContext(context)
          setSent(sentSignature(stored, order))
        } else if (step.kind === 'follow' && stored) {
          const next = { ...stored, followedGroupId: group._id }
          await savePairing(next)
          setStored(next)
        } else if (step.kind === 'forget') {
          await updateWatchContext(watchUnpairedContext()).catch(() => {})
          await clearPairing()
          setStored(null)
          setSent(null)
        }
      } catch {
        // No network, the rate limit, or WatchConnectivity refused: stop
        // here rather than loop, and let Settings › Apple Watch say so.
        setFailedAction('pair')
      } finally {
        running.current = false
        setBusy(false)
      }
    },
    [pairWith, stored, order, group._id],
  )

  const step: WatchPairingStep =
    stored === undefined || !userId || !sessionId || failed || leaving
      ? { kind: 'none' }
      : planWatchPairing({
          watch,
          stored,
          account: { userId, sessionId },
          currentGroupId: group._id,
          optedOut,
          deviceIds,
          sent: stored !== null && sent === sentSignature(stored, order),
        })
  const stepKey = JSON.stringify(step)

  // biome-ignore lint/correctness/useExhaustiveDependencies: `stepKey` stands for `step`, which is a new object every render.
  useEffect(() => {
    if (!busy) void run(step)
  }, [stepKey, busy, run])

  const choose = useCallback(
    async (groupId: Id<'groups'>, groceryListId: Id<'taskLists'> | null) => {
      if (running.current) return
      running.current = true
      setBusy(true)
      setFailedAction(null)
      failedChoice.current = null
      try {
        await pairWith(groupId, groceryListId)
      } catch {
        failedChoice.current = { groupId, groceryListId }
        setFailedAction('pair')
      } finally {
        running.current = false
        setBusy(false)
      }
    },
    [pairWith],
  )

  const unpair = useCallback(async () => {
    if (running.current || !stored) return false
    running.current = true
    setBusy(true)
    try {
      await revoke({ deviceId: stored.deviceId as Id<'watchDevices'> })
      // Before the pairing goes, so the plan does not pair again.
      writeOptedOut(stored.userId)
      setOptedOut(true)
      await updateWatchContext(watchUnpairedContext()).catch(() => {})
      await clearPairing()
      setStored(null)
      setSent(null)
      setFailedAction(null)
      return true
    } catch {
      setFailedAction('unpair')
      return false
    } finally {
      running.current = false
      setBusy(false)
    }
  }, [revoke, stored])

  const retry = useCallback(() => {
    const choice = failedChoice.current
    if (choice) {
      void choose(choice.groupId, choice.groceryListId)
      return
    }
    if (userId) clearOptedOut(userId)
    setOptedOut(false)
    setFailedAction(null)
  }, [userId, choose])

  const row = devices?.find((each) => each.deviceId === stored?.deviceId)
  const value = useMemo<WatchPairingValue>(
    () => ({
      watch,
      pairing: stored,
      device: row
        ? { deviceId: row.deviceId, lastSeenAt: row.lastSeenAt, createdAt: row.createdAt }
        : null,
      optedOut,
      busy,
      failed,
      failedAction,
      choose,
      unpair,
      retry,
    }),
    [watch, stored, row, optedOut, busy, failed, failedAction, choose, unpair, retry],
  )

  return <WatchPairingContext value={value}>{children}</WatchPairingContext>
}
