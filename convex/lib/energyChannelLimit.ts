/**
 * How many channels one Home Assistant connection may have (APP-724).
 */
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import { measuredSpan } from './energyUsage'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

/** How far back a history import reads, from when it was asked for. */
export const HISTORY_MS = 365 * DAY_MS
/** How long after that it may still be running. */
export const IMPORT_MS = 15 * DAY_MS
/** The longest month, with the hour the clock goes back. */
const MONTH_MS = 31 * DAY_MS + HOUR_MS

/**
 * Channels with hours in any one month. A query scans at most 32,000
 * documents and reads 4,096 index ranges
 * (https://docs.convex.dev/production/state/limits). The most a month
 * (`computeEnergyRange`) scans:
 *
 *   intervals   30 channels × 745 hours                          22,350
 *   prices      (market + account) × 745 × 4 quarters + gas 745   6,705
 *   channels    330, each one's first hour and the hours on
 *               either side of the month's end                    1,320
 *   solar       first hour of each solar and battery channel,
 *               twice for solar (`energySolar.month`); a month of
 *               usage reads each solar one's first hour once, to
 *               tell when solar was measured (APP-1439)              120
 *                                                          total 30,495
 *
 * 330 is every channel a connection can ever have: a choice takes up a retired
 * channel of its kind and tariff before one is added, so each of the 11 kinds
 * and tariffs stays at 30. They cost four index ranges each, about 1,300,
 * and solar's first hours one each, 120 more. A document is some 200 bytes,
 * so this is about 6 of the 16 MiB allowed. The rest (typed readings,
 * contracts, the manual source, solar assets, the Group) has no hard bound
 * and the 1,505 left, far more than a household types. `day` and `week`
 * (its days in one month) read their month or themselves, never both and never
 * two months; looking up where the data starts for an empty one reads one row
 * per channel more, 330. A realistic site, seven channels and one price feed,
 * scans about 9,000.
 *
 * Whether the other meters count while the grid meter is silent (`gridUsage`,
 * APP-1513) reads the row on either side of the range for each of the 90
 * import channels (three tariffs), 180 rows and as many index ranges, out of
 * the 1,505 left. A week whose first day a gap of the grid meter runs into
 * reads from where that gap started, still in its month (`gridGapStart`): 90
 * rows more. A HomeWizard import channel reads up to 168 later rows or
 * its latest reading (`homeWizardZeroHours`): at most 2,704 for its 8 meters
 * with two tariffs each. HomeWizard measures the import only where no other
 * source does, so that sum and Home Assistant's 22,350 for the import's
 * channels do not meet in a month.
 *
 * Payback reads one `energySolar.paybackMonth` per past month (APP-921,
 * APP-962). None of them reads the Home Assistant source the hourly sync
 * patches (`siteChannels`) or a channel's newest hour (`measuredSpan`), so an
 * hourly sync leaves past months be, and none reads the assets, so editing
 * one does too.
 */
export const MAX_CHANNELS = 30

/**
 * The most channels that can have hours in one month, whichever month it is.
 *
 * A retired channel is given no more hours, so it has those between its first
 * and last. A channel in use may be given any from where its sync or a history
 * import can start, on until it is retired. Call it after every change to a
 * connection's channels: nothing between two of them widens these spans.
 */
export async function mostChannelsInAMonth(
  ctx: QueryCtx,
  channels: readonly Doc<'energyChannels'>[],
  now: number,
): Promise<number> {
  // An import may have been asked for `IMPORT_MS` ago; a day of slack covers
  // its baseline hour and the rounding to whole hours.
  const importFrom = now - HISTORY_MS - IMPORT_MS - DAY_MS
  const spans = (
    await Promise.all(
      channels.map(async (channel) => {
        const measured = await measuredSpan(ctx, channel._id)
        if (channel.retiredAt !== undefined) return measured
        return {
          from: Math.min(
            measured?.from ?? Number.POSITIVE_INFINITY,
            // Without hours yet, a sync starts where the channel was made.
            channel._creationTime - 2 * HOUR_MS,
            importFrom,
          ),
          to: Number.POSITIVE_INFINITY,
        }
      }),
    )
  ).filter((span) => span !== null)
  // Spans that touch one month share a moment once each lasts a month longer,
  // and most of them do at the moment one of them starts.
  return Math.max(
    0,
    ...spans.map(
      ({ from }) =>
        spans.filter((each) => each.from <= from && from < each.to + MONTH_MS)
          .length,
    ),
  )
}
