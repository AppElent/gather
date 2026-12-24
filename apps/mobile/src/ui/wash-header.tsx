/**
 * The top of a Module screen with no photo (`components/WashHeader`): the
 * group's wash behind the native large title, then the Module's `tile-l` and
 * a one-line summary, with an optional muted line under it.
 *
 * It is the first thing *inside* the screen's scroll view, never above it: the
 * scroll view has to stay the screen's first subview for the large title to
 * collapse. The wash itself is an absolutely positioned view that reaches far
 * above its box (`WASH_OVERSCROLL`), so it sits behind the transparent header
 * and runs into the pull-down overscroll. The screen sets
 * `washScreenOptions(title)`; the title, back button and bar buttons are the
 * system's.
 *
 * Text on the wash is `ink` and `muted` only, never a group's `text`.
 */
import type { ReactNode } from 'react'
import { StyleSheet, Text, View } from 'react-native'

import type { Glyph } from '../theme/glyph'
import {
  type ModuleGroup,
  SPACE,
  TABULAR,
  TYPE,
  useTokens,
} from '../theme/tokens'
import { ModuleTile } from './module-tile'
import { WASH_OVERSCROLL } from './screen-header'

export interface WashSummary {
  /** The count, in `ink` 700: "4 open", "12 recipes". */
  count: string
  /** What the count is of, in `muted`: the Group, a list, a child. */
  scope?: string
  /**
   * A muted line under the summary, one step smaller: where the count comes
   * from when that is not the screen itself ("From all lists" on a smart list).
   */
  sub?: string
  /** Before the count: the done state's check (`ui/done-state`, APP-1260). */
  icon?: ReactNode
}

export function WashHeader({
  group,
  glyph,
  summary,
  accessory,
  tile,
  compact = false,
}: {
  group: ModuleGroup
  glyph: Glyph
  summary: WashSummary
  /** In place of the Module's tile: a recipe's letter (APP-1258). */
  tile?: ReactNode
  /** Under the summary: the grocery list's store pill (APP-313). */
  accessory?: ReactNode
  /** On a short phone: the summary alone, without the tile (APP-2123). */
  compact?: boolean
}) {
  const tokens = useTokens()
  const tint = tokens.tintOf(group)

  return (
    <View style={[styles.wrap, compact && styles.wrapCompact]}>
      <View
        pointerEvents="none"
        style={[styles.wash, { backgroundColor: tint.wash }]}
      />
      <View style={styles.row}>
        {compact ? null : (tile ?? <ModuleTile group={group} glyph={glyph} size="l" />)}
        <View style={styles.side}>
          <View style={styles.lines}>
            <View style={styles.summaryRow}>
              {summary.icon}
              <Text
                testID="wash-summary"
                // On a short phone the summary grows less with the text size,
                // so the screen's own content keeps the room (APP-2174).
                maxFontSizeMultiplier={compact ? COMPACT_SUMMARY_TEXT : undefined}
                style={[styles.summary, { color: tokens.ink }]}
              >
                <Text style={styles.count}>{summary.count}</Text>
                {summary.scope ? (
                  <Text style={{ color: tokens.muted }}>{` · ${summary.scope}`}</Text>
                ) : null}
              </Text>
            </View>
            {summary.sub ? (
              <Text
                testID="wash-sub"
                style={[styles.sub, { color: tokens.muted }]}
              >
                {summary.sub}
              </Text>
            ) : null}
          </View>
          {accessory}
        </View>
      </View>
    </View>
  )
}

/** How far a compact summary grows with the text size. */
const COMPACT_SUMMARY_TEXT = 1.15

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: SPACE[4],
    paddingTop: SPACE[3],
    paddingBottom: SPACE[5],
    // Lists start `space-4` below the wash, on `ground`.
    marginBottom: SPACE[4],
  },
  wrapCompact: {
    paddingTop: 0,
    paddingBottom: SPACE[2],
    marginBottom: SPACE[2],
  },
  wash: {
    position: 'absolute',
    top: -WASH_OVERSCROLL,
    left: 0,
    right: 0,
    bottom: 0,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: SPACE[3] },
  // The summary lines, then the accessory under them (APP-313's store pill).
  side: { flex: 1, gap: SPACE[1], alignItems: 'flex-start' },
  lines: { alignSelf: 'stretch' },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE[1] },
  summary: { ...TYPE.subhead, flexShrink: 1 },
  sub: { ...TYPE.footnote },
  count: { ...TABULAR, fontWeight: '700' },
})
