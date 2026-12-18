/**
 * Today's timed things on one time axis (`components/TodayRail`): what
 * happened, where now is, and what is still coming (APP-1253).
 *
 * - **Grid:** a time column (at least 44 wide, `footnote`, tabular,
 *   right-aligned), the `tile-s` column with a 1.5 pt `hair` spine through it,
 *   then the content.
 * - **Past items:** a `surface-2` tile with a `muted` glyph at full opacity,
 *   and `subhead` `muted` text. Never a faded row.
 * - **Now:** an `ink` capsule with `on-ink` text, centred on the spine.
 *   Decorative for VoiceOver: the header's date already says when this is.
 * - **Upcoming items:** the group-fill tile and the title in `ink` 600.
 * - **Calendar events** sit on their calendar's colour as a bar in place of a
 *   tile, with their place on a second line, and open the event.
 * - **All-day events** are one line of chips above the axis.
 * - **Accessibility sizes:** the time stacks above its line.
 */
import type { CalendarColor } from '@gather/core/calendar'
import { splitAtNow } from '@gather/core/home-day'
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'

import type { Glyph } from '../theme/glyph'
import {
  type ModuleGroup,
  RADIUS,
  SIZE,
  SPACE,
  TABULAR,
  TYPE,
  useTokens,
} from '../theme/tokens'
import { ModuleTile } from './module-tile'
import { isAccessibilityTextSize } from './text-scale'

export interface RailItem {
  id: string
  /** Minutes after midnight in the Group's zone: where it sits. */
  minutes: number
  /** `HH:MM`, 24-hour. */
  time: string
  /** One line: "Bottle · 120 ml · Sanne", or an event's title. */
  title: string
  /** An event's place, under the title. */
  detail?: string
  /** A logged entry's Module tile. */
  tile?: { group: ModuleGroup; glyph: Glyph }
  /** An event's calendar colour, drawn as a bar in place of a tile. */
  bar?: CalendarColor
  /** Opens the item: an event's page. */
  onPress?: () => void
}

export interface AllDayItem {
  id: string
  title: string
  /** What VoiceOver reads: "All day: Bin day". */
  label: string
  bar: CalendarColor
  onPress: () => void
}

/** The time column's minimum width; it grows with the text. */
const TIME_MIN_WIDTH = 44
/** The spine's width. */
const SPINE = 1.5
/** A calendar event's colour bar. */
const BAR_WIDTH = 4

export function TodayRail({
  items,
  nowMinutes,
  now,
  allDay = [],
  testID,
}: {
  items: readonly RailItem[]
  /** Minutes after midnight, as `RailItem.minutes`. */
  nowMinutes: number
  /** The capsule's words: "Now · 11:32". */
  now: string
  allDay?: readonly AllDayItem[]
  testID?: string
}) {
  const tokens = useTokens()
  const { fontScale } = useWindowDimensions()
  const stacked = isAccessibilityTextSize(fontScale)
  const { past, upcoming } = splitAtNow(items, nowMinutes)

  const spine = (first: boolean, last: boolean) => (
    <View
      style={[
        styles.spine,
        {
          backgroundColor: tokens.hair,
          top: first ? '50%' : 0,
          bottom: last ? '50%' : 0,
        },
      ]}
    />
  )

  const time = (text: string, hidden = false) => (
    <Text
      style={[
        styles.time,
        stacked ? styles.timeStacked : styles.timeColumn,
        { color: tokens.muted },
        hidden && styles.hidden,
      ]}
    >
      {text}
    </Text>
  )

  const row = (item: RailItem, index: number, isPast: boolean) => {
    const first = isPast && index === 0
    const last = !isPast && index === upcoming.length - 1
    const label = [item.time, item.title, item.detail].filter(Boolean).join(', ')
    const body = (
      <>
        {stacked ? null : time(item.time)}
        <View style={styles.tileColumn}>
          {spine(first, last)}
          {item.bar ? (
            <View
              style={[
                styles.bar,
                { backgroundColor: tokens.tintOf(item.bar).fill },
              ]}
            />
          ) : item.tile ? (
            <ModuleTile
              group={item.tile.group}
              glyph={item.tile.glyph}
              size="s"
              past={isPast}
            />
          ) : null}
        </View>
        <View style={styles.content}>
          {stacked ? time(item.time) : null}
          <Text
            style={[
              isPast ? styles.title : styles.titleUpcoming,
              { color: isPast ? tokens.muted : tokens.ink },
            ]}
          >
            {item.title}
          </Text>
          {item.detail ? (
            <Text style={[styles.detail, { color: tokens.muted }]}>
              {item.detail}
            </Text>
          ) : null}
        </View>
      </>
    )
    if (!item.onPress) {
      return (
        <View
          key={item.id}
          testID={`${testID}-item-${item.id}`}
          accessible
          accessibilityLabel={label}
          style={styles.row}
        >
          {body}
        </View>
      )
    }
    return (
      <Pressable
        key={item.id}
        testID={`${testID}-item-${item.id}`}
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={item.onPress}
        style={({ pressed }) => [
          styles.row,
          pressed &&
            Platform.OS !== 'android' && { backgroundColor: tokens.surface2 },
        ]}
      >
        {body}
      </Pressable>
    )
  }

  return (
    <View testID={testID}>
      {allDay.length > 0 ? (
        <View testID={`${testID}-all-day`} style={styles.allDay}>
          {allDay.map((event) => (
            <Pressable
              key={event.id}
              accessibilityRole="button"
              accessibilityLabel={event.label}
              onPress={event.onPress}
              hitSlop={{ top: 8, bottom: 8 }}
              style={({ pressed }) => [
                styles.chip,
                { backgroundColor: pressed ? tokens.surface2 : tokens.surface },
              ]}
            >
              <View
                style={[
                  styles.chipBar,
                  { backgroundColor: tokens.tintOf(event.bar).fill },
                ]}
              />
              <Text style={[styles.chipText, { color: tokens.ink }]}>
                {event.title}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {past.map((item, index) => row(item, index, true))}
      <View
        testID={`${testID}-now`}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={[styles.row, styles.nowRow]}
      >
        {/* An invisible time keeps the capsule on the same spine as the rows
            above, however wide Dynamic Type has made the time column. */}
        {stacked ? null : time('00:00', true)}
        <View style={styles.nowColumn}>
          <View style={styles.nowSpine}>
            {spine(past.length === 0, upcoming.length === 0)}
          </View>
          <View style={[styles.capsule, { backgroundColor: tokens.ink }]}>
            <Text style={[styles.capsuleText, { color: tokens.onInk }]}>
              {now}
            </Text>
          </View>
        </View>
      </View>
      {upcoming.map((item, index) => row(item, index, false))}
    </View>
  )
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    columnGap: SPACE[3],
    minHeight: SIZE.hitMin,
  },
  time: { ...TYPE.footnote, ...TABULAR },
  timeColumn: {
    minWidth: TIME_MIN_WIDTH,
    textAlign: 'right',
    alignSelf: 'center',
  },
  timeStacked: { paddingTop: SPACE[2] },
  hidden: { opacity: 0 },
  tileColumn: {
    width: SIZE.tileS,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spine: {
    position: 'absolute',
    width: SPINE,
    left: (SIZE.tileS - SPINE) / 2,
  },
  bar: {
    width: BAR_WIDTH,
    height: SIZE.tileS,
    borderRadius: RADIUS.pill,
  },
  content: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: SPACE[2],
  },
  title: { ...TYPE.subhead },
  titleUpcoming: { ...TYPE.subhead, fontWeight: '600' },
  detail: { ...TYPE.footnote },
  allDay: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACE[2],
    paddingBottom: SPACE[2],
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[2],
    minHeight: 32,
    maxWidth: '100%',
    borderRadius: RADIUS.pill,
    paddingLeft: SPACE[2],
    paddingRight: SPACE[3],
  },
  chipBar: { width: BAR_WIDTH, height: 16, borderRadius: RADIUS.pill },
  chipText: { ...TYPE.subhead, flexShrink: 1 },
  nowRow: { minHeight: 40 },
  nowColumn: { flex: 1, justifyContent: 'center' },
  nowSpine: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    left: 0,
    width: SIZE.tileS,
  },
  capsule: {
    alignSelf: 'flex-start',
    // Starts just left of the spine, as the design draws it.
    marginLeft: -SPACE[2],
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE[3],
    paddingVertical: 5,
  },
  capsuleText: { ...TYPE.footnoteStrong, ...TABULAR, fontWeight: '700' },
})
