/**
 * When a channel was off (APP-1009): each earlier stretch it was retired and
 * switched on again, and the one it is off now, from its `retiredAt`. A
 * channel retired before `offPeriods` existed has that open one only.
 */
import type { Doc } from '../_generated/dataModel'

type Period = { from: number; to: number }
type Channel = Pick<Doc<'energyChannels'>, 'retiredAt' | 'offPeriods'>

/** Every stretch `channel` was off, oldest first; the open one never ends. */
export function channelOffPeriods(channel: Channel): Period[] {
  return [
    ...(channel.offPeriods ?? []),
    ...(channel.retiredAt === undefined
      ? []
      : [{ from: channel.retiredAt, to: Number.POSITIVE_INFINITY }]),
  ]
}

/** Whether `channel` was off in the hour that starts at `at`. */
export function channelOffAt(channel: Channel, at: number): boolean {
  return channelOffPeriods(channel).some(({ from, to }) => from <= at && at < to)
}

/** `span` without the stretches `channel` was off. */
export function channelOnWithin(channel: Channel, span: Period): Period[] {
  const on: Period[] = []
  let from = span.from
  for (const off of channelOffPeriods(channel)) {
    if (off.to <= from) continue
    if (off.from >= span.to) break
    if (off.from > from) on.push({ from, to: off.from })
    from = Math.max(from, off.to)
  }
  if (from < span.to) on.push({ from, to: span.to })
  return on
}

/**
 * The patch that switches a retired `channel` on again at `now`, keeping the
 * stretch it was off; one in use gets none.
 */
export function switchOnPatch(
  channel: Channel,
  now: number,
): Pick<Doc<'energyChannels'>, 'retiredAt' | 'offPeriods'> | null {
  if (channel.retiredAt === undefined) return null
  return {
    retiredAt: undefined,
    offPeriods: [
      ...(channel.offPeriods ?? []),
      { from: channel.retiredAt, to: Math.max(now, channel.retiredAt) },
    ],
  }
}
