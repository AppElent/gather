import {
  type AgendaRow,
  agendaRows,
  type CalendarEvent,
  type CalendarPerson,
  spanPosition,
  timesOnDate,
} from '@gather/core/calendar'
import type {
  OverlayDay,
  OverlayMeal,
  OverlayTask,
} from '@gather/core/calendar-overlay'
import { addMonths, minutesToClock } from '@gather/core/civil-date'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type AccessibilityActionEvent,
  FlatList,
  type FlatListProps,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native'

import { NativeContextMenu } from '../../components/NativeContextMenu'
import { SwipeableRow } from '../../components/SwipeableRow'
import { fmt, useI18n } from '../../i18n'
import { RADIUS, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { CalendarOverlayCard } from './CalendarOverlayCard'
import { headingCase } from './calendarLabels'
import { agendaMonths } from './calendarNavigation'

export interface CalendarAgendaProps {
  /** The first loaded month's first day. */
  from: string
  /** The first day after the last loaded month. */
  toExclusive: string
  /** The date a deliberate jump asked for; kept visible even inside a gap. */
  selectedDate: string
  /** The date the header shows, which follows scrolling. */
  shownDate?: string
  /** Changes on every deliberate jump, so jumping to the same date scrolls too. */
  jumpId?: number
  today: string
  events: readonly CalendarEvent[]
  /**
   * Whether a month's events are all in. A month still loading says so
   * instead of "No events". Left out, every month counts as loaded.
   */
  monthLoaded?: (month: string) => boolean
  people: readonly CalendarPerson[]
  onSelectDate: (date: string) => void
  onEvent: (event: CalendarEvent) => void
  onDeleteEvent?: (event: CalendarEvent) => void
  /** Pull to refresh: fetches the subscribed calendars again (APP-332). */
  onRefresh?: () => Promise<unknown>
  onExpandGap?: (dates: readonly string[]) => void
  expandedDates?: readonly string[]
  listRef?: React.RefObject<FlatList<AgendaRow> | null>
  /**
   * The first row's date while the person scrolls the list. Never after a
   * jump until they touch the list again: a jump near the end of the loaded
   * rows cannot bring its day to the top, and the row above it is not the
   * date they chose.
   */
  onVisibleDate?: (date: string) => void
  /** The person dragged the list upward, toward later dates. */
  onDragUp?: () => void
  /**
   * Each day's dinner and due tasks the Member chose to see (APP-343). A day
   * with only these still gets its own row, not a "No events" gap.
   */
  overlay?: ReadonlyMap<string, OverlayDay>
  onMeal?: (meal: OverlayMeal) => void
  onTask?: (task: OverlayTask) => void
  onToggleTask?: (task: OverlayTask) => void
  /** The person scrolled near the first loaded day: load the month before. */
  onLoadEarlier?: () => void
  /** The list came near its last loaded day: load the month after. */
  onLoadLater?: () => void
}

/** Points the list must travel up in one drag before the header collapses. */
const COLLAPSE_AFTER = 16

/** An agenda row, marked when its month's events have not all arrived yet. */
type AgendaListRow = AgendaRow & { loading?: boolean }

type ViewableChange = Parameters<
  NonNullable<FlatListProps<AgendaListRow>['onViewableItemsChanged']>
>[0]

function rowDate(row: AgendaRow) {
  return row.kind === 'gap' ? row.from : row.date
}

function minutes(value?: number) {
  return value == null ? '' : minutesToClock(value)
}

export function CalendarAgenda({
  from,
  toExclusive,
  selectedDate,
  shownDate = selectedDate,
  jumpId = 0,
  today,
  events,
  monthLoaded,
  people,
  onSelectDate,
  onEvent,
  onDeleteEvent,
  onRefresh,
  onExpandGap,
  expandedDates = [],
  listRef,
  onVisibleDate,
  onDragUp,
  onLoadEarlier,
  onLoadLater,
  overlay,
  onMeal,
  onTask,
  onToggleTask,
}: CalendarAgendaProps) {
  const { t, locale } = useI18n()
  const tokens = useTokens('home')
  // Month by month, so an empty run never spans two months: a month added at
  // either end then leaves every row already on screen, and its key, alone,
  // which is what lets the list hold its place while it grows.
  const rows = useMemo(() => {
    const shownDates = overlay
      ? [...expandedDates, ...overlay.keys()]
      : expandedDates
    return agendaMonths({ from, toExclusive }).flatMap(
      (month): AgendaListRow[] => {
        const monthRows = agendaRows(
          events,
          month,
          addMonths(month, 1),
          today,
          selectedDate,
          shownDates,
        )
        // Same rows and keys either way, so a month whose events land holds
        // its place in the list; only the empty rows' words change.
        if (!monthLoaded || monthLoaded(month)) return monthRows
        return monthRows.map((row) => ({ ...row, loading: true }))
      },
    )
  }, [
    events,
    expandedDates,
    from,
    monthLoaded,
    overlay,
    selectedDate,
    toExclusive,
    today,
  ])
  const peopleById = useMemo(
    () => new Map(people.map((person) => [person.id, person.name])),
    [people],
  )

  /**
   * A jump stays "current" until the person touches the list: while it is,
   * rows arriving above the target (a month loading) re-aim it, and the rows
   * it scrolls past do not move the header. Touching the list ends it, so a
   * late load never pulls the list back from under a finger.
   */
  const pendingJump = useRef(true)
  /** The jump the person last dragged the list after; null before any drag. */
  const draggedSince = useRef<number | null>(null)
  const dragStart = useRef<number | null>(null)
  const latest = useRef({ onVisibleDate, onDragUp, jumpId })
  latest.current = { onVisibleDate, onDragUp, jumpId }

  const lastJump = useRef<number | null>(null)

  useEffect(() => {
    if (lastJump.current !== jumpId) {
      lastJump.current = jumpId
      pendingJump.current = true
    }
    if (!pendingJump.current) return
    const index = rows.findIndex(
      (row) => row.kind === 'day' && row.date === selectedDate,
    )
    if (index < 0) return
    listRef?.current?.scrollToIndex({
      index,
      animated: true,
      viewPosition: 0,
    })
  }, [jumpId, listRef, rows, selectedDate])

  const onViewableItemsChanged = useRef(
    ({ viewableItems }: ViewableChange) => {
      // Only a person scrolling moves the header; a jump, its scroll and the
      // layout after it keep the date they chose.
      if (draggedSince.current !== latest.current.jumpId) return
      const first = viewableItems.find((token) => token.isViewable)
      if (first?.item) latest.current.onVisibleDate?.(rowDate(first.item))
    },
  ).current

  /** The list's own height, for the checks below. */
  const viewport = useRef(0)
  /** The rows a month was last asked for, so each set of rows asks once. */
  const askedEarlierFor = useRef<AgendaListRow[] | null>(null)
  const askedLaterFor = useRef<AgendaListRow[] | null>(null)
  /** Where the list stood when it last asked for a month in each direction. */
  const askedEarlierAt = useRef<number | null>(null)
  const askedLaterAt = useRef<number | null>(null)
  const lastOffset = useRef(0)
  const lastContentHeight = useRef(0)

  /**
   * Within reach of either end, ask for one more month that way. Only for a
   * scroll the person makes, and at most one month per screen they travel.
   *
   * Not `onEndReached` or `onStartReached`: a month with no events is a
   * single short row, so the month that lands is still inside the threshold
   * and the list asks again by itself, month after month, and dropping the
   * far month (`AGENDA_MAX_MONTHS`) keeps it there. That chain is what sent
   * the agenda racing through years (APP-662). `onStartReached` also stalled
   * at the very top, waiting for a scroll event `maintainVisibleContentPosition`
   * owed it.
   */
  const maybeLoadMore = (offset: number, moved: number, height: number) => {
    // Not while a jump is under way: it is aiming at a row, and the list
    // sits at its very start until the first layout.
    if (pendingJump.current || !viewport.current || moved === 0) return
    const screen = viewport.current
    if (moved < 0) {
      if (offset > screen || askedEarlierFor.current === rows) return
      if (askedEarlierAt.current !== null && askedEarlierAt.current - offset < screen)
        return
      askedEarlierFor.current = rows
      askedEarlierAt.current = offset
      onLoadEarlier?.()
      return
    }
    if (offset + 2 * screen < height || askedLaterFor.current === rows) return
    if (askedLaterAt.current !== null && offset - askedLaterAt.current < screen)
      return
    askedLaterFor.current = rows
    askedLaterAt.current = offset
    onLoadLater?.()
  }

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offset = event.nativeEvent.contentOffset.y
    const height = event.nativeEvent.contentSize.height
    const grew = height - lastContentHeight.current
    const moved = offset - lastOffset.current
    lastContentHeight.current = height
    lastOffset.current = offset
    if (grew !== 0) {
      // Rows that grow or go above the visible ones (a month landing or
      // dropped, events arriving for one, cells measured late) move the
      // offset by their height. That is the list holding its place, not the
      // finger: every mark of where the finger was moves with it, and it
      // asks for nothing.
      if (askedEarlierAt.current !== null) askedEarlierAt.current += moved
      if (askedLaterAt.current !== null) askedLaterAt.current += moved
      if (dragStart.current !== null && grew > 0 && moved > 0)
        dragStart.current += Math.min(grew, moved)
    } else {
      maybeLoadMore(offset, moved, height)
    }
    if (dragStart.current === null) return
    if (offset - dragStart.current > COLLAPSE_AFTER) {
      dragStart.current = null
      latest.current.onDragUp?.()
    }
  }

  const [refreshing, setRefreshing] = useState(false)

  function renderEvent(event: CalendarEvent, date: string) {
    const who = event.assigneeIds
      .map((id) => peopleById.get(id) ?? t.calendar.formerMember)
      .join(', ')
    // A night shift runs to midnight on its first day and from it on the
    // next; each day says its own part (APP-331).
    const times = timesOnDate(event, date)
    const when = times
      ? `${minutes(times.startMinutes)}–${minutes(times.endMinutes % 1440)}`
      : t.calendar.allDay
    const span = spanPosition(event, date)
    const badge = span ? fmt(t.calendar.dayOfSpan, span) : null
    const card = (
      <Pressable
        testID={`calendar-event-${event.id}`}
        accessibilityRole="button"
        accessibilityLabel={[
          event.title,
          when,
          badge,
          event.repeat ? t.calendar.repeats : null,
        ]
          .filter(Boolean)
          .join(', ')}
        // The swiped-open Delete is hidden from VoiceOver while the card is
        // closed, so the card offers it (APP-1793).
        accessibilityActions={
          event.readOnly
            ? undefined
            : [{ name: 'delete', label: t.calendar.deleteEvent }]
        }
        onAccessibilityAction={(action: AccessibilityActionEvent) => {
          if (action.nativeEvent.actionName === 'delete') onDeleteEvent?.(event)
        }}
        onPress={() => onEvent(event)}
        style={({ pressed }) => [
          styles.event,
          { backgroundColor: tokens.surface, borderColor: tokens.hair },
          pressed && styles.pressed,
        ]}
      >
        <View
          style={[
            styles.colorBar,
            { backgroundColor: tokens.tintOf(event.color).fill },
          ]}
        />
        <View style={styles.eventBody}>
          <View style={styles.eventTop}>
            <Text style={[styles.when, { color: tokens.muted }]}>
              {when}
            </Text>
            <Text style={[styles.calendar, { color: tokens.muted }]}>
              {event.calendarName ?? event.calendarId}
            </Text>
          </View>
          <View style={styles.titleRow}>
            <Text
              style={[styles.eventTitle, { color: tokens.ink }]}
              numberOfLines={2}
            >
              {event.title}
              {event.repeat ? (
                <Text style={{ color: tokens.muted }}> ↻</Text>
              ) : null}
            </Text>
            {badge ? (
              <Text
                testID={`calendar-span-${event.id}-${date}`}
                style={[
                  styles.badge,
                  { backgroundColor: tokens.tintOf('home').wash, color: tokens.ink },
                ]}
              >
                {badge}
              </Text>
            ) : null}
          </View>
          {who ? (
            <Text style={[styles.meta, { color: tokens.muted }]}>
              {who}
            </Text>
          ) : null}
          {event.location ? (
            <Text style={[styles.meta, { color: tokens.muted }]}>
              {event.location}
            </Text>
          ) : null}
        </View>
      </Pressable>
    )
    // A subscribed calendar's event (APP-332) opens to be read; it has no
    // Edit, Duplicate or Delete here.
    if (event.readOnly)
      return (
        <View key={`${event.id}:${date}`} style={styles.eventClip}>
          {card}
        </View>
      )
    return (
      <NativeContextMenu
        key={`${event.id}:${date}`}
        actions={[
          { id: 'edit', title: t.calendar.edit },
          { id: 'duplicate', title: t.calendar.duplicate },
          {
            id: 'delete',
            title: t.calendar.deleteEvent,
            attributes: { destructive: true },
          },
        ]}
        onAction={(action) => {
          if (action === 'delete') onDeleteEvent?.(event)
          else onEvent(event)
        }}
      >
        {/* Clipped to the card's own corners, so the Delete action behind
            the row shows only when the row is swiped. */}
        <View style={styles.eventClip}>
        <SwipeableRow
          deleteLabel={t.calendar.deleteEvent}
          onDelete={() => onDeleteEvent?.(event)}
        >
          {card}
        </SwipeableRow>
        </View>
      </NativeContextMenu>
    )
  }

  const shortDay = (iso: string) =>
    new Date(`${iso}T12:00:00`).toLocaleDateString(locale, {
      day: 'numeric',
      month: 'short',
    })

  function renderRow({ item }: { item: AgendaListRow }) {
    if (item.kind === 'gap' && item.loading) {
      return (
        <View
          testID={`calendar-gap-${item.from}`}
          style={[styles.gap, { borderColor: tokens.hair }]}
        >
          <Text style={[styles.gapText, { color: tokens.muted }]}>
            {t.calendar.loadingEvents}
          </Text>
        </View>
      )
    }
    if (item.kind === 'gap') {
      return (
        <Pressable
          testID={`calendar-gap-${item.from}`}
          onPress={() => onExpandGap?.(item.dates)}
          style={[styles.gap, { borderColor: tokens.hair }]}
          accessibilityRole="button"
        >
          <Text style={[styles.gapText, { color: tokens.muted }]}>
            {fmt(t.calendar.noEventsRange, {
              from: shortDay(item.from),
              to: shortDay(item.to),
            })}
          </Text>
        </Pressable>
      )
    }
    const extras = overlay?.get(item.date)
    const label = headingCase(
      new Date(`${item.date}T12:00:00`).toLocaleDateString(locale, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
      locale,
    )
    return (
      <View testID={`calendar-agenda-day-${item.date}`}>
        <Pressable
          onPress={() => {
            onSelectDate(item.date)
          }}
          style={styles.dayHeading}
          accessibilityRole="header"
        >
          {/* The selected day is set in ink and the others in muted; the long
              label already says which day it is, so there is no second, ISO
              copy of it. */}
          <Text
            style={[
              styles.dayTitle,
              { color: item.date === shownDate ? tokens.ink : tokens.muted },
            ]}
          >
            {item.date === today ? `${t.calendar.today} · ${label}` : label}
          </Text>
        </Pressable>
        {item.events.length === 0 && !extras ? (
          <Text style={[styles.empty, { color: tokens.muted }]}>
            {item.loading
              ? t.calendar.loadingEvents
              : t.calendar.nothingPlanned}
          </Text>
        ) : (
          item.events.map((event) => renderEvent(event, item.date))
        )}
        {extras ? (
          <CalendarOverlayCard
            date={item.date}
            day={extras}
            onMeal={(meal) => onMeal?.(meal)}
            onTask={(task) => onTask?.(task)}
            onToggleTask={(task) => onToggleTask?.(task)}
          />
        ) : null}
      </View>
    )
  }

  return (
    <FlatList
      ref={listRef}
      refreshControl={
        onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true)
              void onRefresh().finally(() => setRefreshing(false))
            }}
            tintColor={tokens.muted}
          />
        ) : undefined
      }
      testID="calendar-agenda"
      data={rows}
      keyExtractor={(row) => row.key}
      renderItem={renderRow}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
      viewabilityConfig={VIEWABILITY}
      onViewableItemsChanged={onViewableItemsChanged}
      scrollEventThrottle={16}
      onScroll={onScroll}
      // Rows added above the first visible one (an earlier month, or events
      // arriving for one) push the content down by exactly their height, so
      // the row under the finger stays put.
      maintainVisibleContentPosition={MAINTAIN_POSITION}
      onLayout={(event) => {
        viewport.current = event.nativeEvent.layout.height
      }}
      onScrollBeginDrag={(event) => {
        pendingJump.current = false
        draggedSince.current = jumpId
        dragStart.current = event.nativeEvent.contentOffset.y
      }}
      onScrollEndDrag={() => {
        dragStart.current = null
      }}
      onScrollToIndexFailed={(info) => {
        // Variable-height rows: land near the estimate, then re-aim once the
        // rows on the way are measured. The jump is still pending, so the
        // next layout of `rows` retries it; a finger on the list cancels it.
        listRef?.current?.scrollToOffset({
          offset: info.averageItemLength * info.index,
          animated: false,
        })
        requestAnimationFrame(() => {
          if (!pendingJump.current) return
          listRef?.current?.scrollToIndex({
            index: info.index,
            animated: false,
            viewPosition: 0,
          })
        })
      }}
    />
  )
}

const MAINTAIN_POSITION = { minIndexForVisible: 0 }

/** A row counts as "the first row" once half of it is on screen. */
const VIEWABILITY = { itemVisiblePercentThreshold: 50 }

const styles = StyleSheet.create({
  content: { paddingHorizontal: 12, paddingBottom: 120 },
  dayHeading: {
    minHeight: 50,
    paddingHorizontal: 4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  dayTitle: { ...TYPE.bodyStrong },
  empty: { ...TYPE.footnote, paddingHorizontal: 8, paddingBottom: 12 },
  event: {
    minHeight: 68,
    flexDirection: 'row',
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  eventClip: {
    marginBottom: 8,
    borderRadius: RADIUS.card,
    overflow: 'hidden',
  },
  colorBar: { width: 4 },
  eventBody: { flex: 1, paddingHorizontal: 12, paddingVertical: 10, gap: 3 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: {
    ...TYPE.footnoteStrong,
    paddingHorizontal: 7,
    paddingVertical: 1,
    borderRadius: RADIUS.pill,
    overflow: 'hidden',
  },
  eventTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  when: { ...TYPE.footnoteStrong, ...TABULAR },
  calendar: { ...TYPE.footnote, flexShrink: 1 },
  eventTitle: { ...TYPE.bodyStrong },
  meta: { ...TYPE.footnote },
  gap: {
    minHeight: 48,
    justifyContent: 'center',
    paddingHorizontal: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    marginVertical: 8,
  },
  gapText: { ...TYPE.footnote },
  pressed: { opacity: 0.7 },
})
