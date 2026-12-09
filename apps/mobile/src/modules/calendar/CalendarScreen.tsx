import type {
  AgendaRow,
  CalendarEvent,
  CalendarPerson,
  CalendarSubscriptionStatus,
  CalendarView,
} from '@gather/core/calendar'
import type {
  OverlayDay,
  OverlayMeal,
  OverlayTask,
} from '@gather/core/calendar-overlay'
import { Stack } from 'expo-router'
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { haptics } from '../../feedback/haptics'
import { useI18n } from '../../i18n'
import { moduleSettingsRoute } from '../../settings/module-pages'
import { RADIUS, TYPE, useTokens } from '../../theme/tokens'
import { ModuleHeaderButtons } from '../../ui/module-header-buttons'
import { CalendarAgenda } from './CalendarAgenda'
import { CalendarHeader } from './CalendarHeader'
import { monthTitle } from './calendarLabels'
import {
  agendaRangeAround,
  agendaRangeForJump,
  chooseHeader,
  extendAgendaRange,
  initialCalendarNavigation,
  pageActiveDate,
  selectCalendarDate,
  setCalendarView,
  settleHeader,
  toggleHeader,
} from './calendarNavigation'

export interface CalendarScreenData {
  calendars: {
    id: string
    name: string
    color?: CalendarEvent['color']
    /** A subscribed calendar (APP-332) is read-only. */
    subscription?: CalendarSubscriptionStatus
  }[]
  /** Normalized, with hidden calendars and the people filter already applied. */
  events: CalendarEvent[]
  people: CalendarPerson[]
  hiddenCalendarIds: string[]
  /**
   * Whether a month's events are all in, so its empty days really are empty.
   * Left out, every month counts as loaded.
   */
  monthLoaded?: (month: string) => boolean
  /** Each day's dinner and due tasks, when the Member shows them (APP-343). */
  overlay?: ReadonlyMap<string, OverlayDay>
}

export interface CalendarScreenProps {
  data: CalendarScreenData
  today: string
  /** Told whenever the visible date moves, so the events around it are loaded. */
  onActiveDate: (date: string) => void
  onEvent: (event: CalendarEvent) => void
  onDeleteEvent: (event: CalendarEvent) => void
  /** Pull to refresh, when the Group has subscriptions (APP-332). */
  onRefresh?: () => Promise<unknown>
  preferredView: CalendarView
  sourceNodes: ReactNode
  /**
   * Saves the view. `preferredView` must show the choice at once and keep it
   * until the save's own result is in, so an earlier save landing late never
   * brings back its view: `calendar.setPreferences` carries that optimistic
   * update (`showChosenView`). The promise rejects when the save is refused.
   */
  onViewChange: (view: CalendarView) => Promise<unknown>
  hasDraft: boolean
  onResumeDraft: () => void
  /** APP-343: open a meal or task in its own Module, or tick a task off. */
  onMeal?: (meal: OverlayMeal) => void
  onTask?: (task: OverlayTask) => void
  onToggleTask?: (task: OverlayTask) => void
  /** A day a notification opens on (APP-1261): each new one is jumped to. */
  openDate?: string
}

export function CalendarScreen({
  data,
  today,
  onActiveDate,
  onEvent,
  onDeleteEvent,
  onRefresh,
  preferredView,
  sourceNodes,
  onViewChange,
  hasDraft,
  onResumeDraft,
  onMeal,
  onTask,
  onToggleTask,
  openDate,
}: CalendarScreenProps) {
  const { t, locale } = useI18n()
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const listRef = useRef<FlatList<AgendaRow>>(null)
  const [navigation, setNavigation] = useState(() =>
    initialCalendarNavigation(today, preferredView),
  )
  // A refused save shows the saved view again: Convex rolls its optimistic
  // update back into `preferredView`.
  const saveView = (view: CalendarView) => {
    onViewChange(view).catch(() => haptics.actionFailed())
  }
  // `preferredView` already shows this root's pending choice (APP-1033), so
  // following it is safe however late this effect runs. It also brings back
  // a view picked in Calendar settings while this root stayed mounted under
  // it, keeping the date and scroll.
  useEffect(() => {
    setNavigation((current) =>
      current.preferredView === preferredView
        ? current
        : setCalendarView(current, preferredView),
    )
  }, [preferredView])
  /**
   * The date of the first agenda row while the person scrolls. It drives the
   * header (month, week, selection) and Add, but never moves the list: only a
   * deliberate jump does that, so scrolling cannot pull the list back.
   */
  const [scrolledDate, setScrolledDate] = useState<string | null>(null)
  /** Bumped on every deliberate jump, even to the date already selected. */
  const [jumpId, setJumpId] = useState(0)
  const shownDate = scrolledDate ?? navigation.activeDate
  /**
   * Empty days the person opened. Kept across months, not per selected
   * month: with one long list, a gap opened in one month stays open after a
   * jump to another.
   */
  const [expandedDates, setExpandedDates] = useState<readonly string[]>([])
  /** The whole months the agenda has loaded; scrolling grows it at either end. */
  const [range, setRange] = useState(() => agendaRangeAround(today))
  const overlayDates = useMemo(
    () => (data.overlay ? new Set(data.overlay.keys()) : undefined),
    [data.overlay],
  )

  // When `today` moves (a Group zone change or midnight rollover), a calendar
  // sitting on the previous today follows it; a date the person chose stays put.
  const [lastToday, setLastToday] = useState(today)
  if (lastToday !== today) {
    setLastToday(today)
    if (shownDate === lastToday) {
      setScrolledDate(null)
      setJumpId((id) => id + 1)
      setRange((current) => agendaRangeForJump(current, today))
      setNavigation((current) => selectCalendarDate(current, today))
    }
  }

  useEffect(() => {
    onActiveDate(shownDate)
  }, [shownDate, onActiveDate])

  const jumpToDate = useCallback((date: string) => {
    setScrolledDate(null)
    setJumpId((id) => id + 1)
    setRange((current) => agendaRangeForJump(current, date))
    setNavigation((current) => selectCalendarDate(current, date))
  }, [])

  useEffect(() => {
    if (openDate) jumpToDate(openDate)
  }, [openDate, jumpToDate])

  const settle = (next: typeof navigation) => {
    setNavigation(next)
    // The preference, not the presentation: after an automatic collapse the
    // header already shows Week, and a drag that keeps it there is a choice.
    if (next.preferredView !== navigation.preferredView)
      saveView(next.preferredView)
  }

  return (
    <>
      {/* The native bar every Module root has (APP-627): back, the visible
          month inline, then search and the gear. Today and the views sit in
          the row under it. */}
      <Stack.Screen
        options={{
          headerShown: true,
          title: monthTitle(shownDate, locale),
          headerLargeTitle: false,
          headerTransparent: false,
          headerShadowVisible: false,
          headerStyle: { backgroundColor: tokens.ground },
          headerRight: () => (
            <ModuleHeaderButtons
              testID="calendar"
              moduleLabel={t.modules.byId.calendar.label}
              search="calendar"
              settingsHref={moduleSettingsRoute('calendar', 'all')}
            />
          ),
        }}
      />
      <View
        testID="calendar-screen"
        style={[
          styles.screen,
          {
            backgroundColor: tokens.ground,
            paddingBottom: insets.bottom,
          },
        ]}
      >
        <CalendarHeader
          activeDate={shownDate}
          today={today}
          presentation={navigation.presentation}
          progress={navigation.headerProgress}
          events={data.events}
          people={data.people}
          overlayDates={overlayDates}
          onSelectDate={jumpToDate}
          onPage={(direction) =>
            jumpToDate(
              pageActiveDate({ ...navigation, activeDate: shownDate }, direction)
                .activeDate,
            )
          }
          onToggle={() => settle(toggleHeader(navigation))}
          onSettle={(progress, velocity) =>
            settle(chooseHeader(navigation, progress, velocity))
          }
          onView={(view: CalendarView) => {
            setNavigation((current) => setCalendarView(current, view))
            if (view !== navigation.preferredView) saveView(view)
          }}
        />
        {/* box-none: the row itself never takes a touch, but the draft pill does. */}
        <View style={styles.status} pointerEvents="box-none">
          {data.hiddenCalendarIds.length > 0 ? (
            <Text style={[styles.filterStatus, { color: tokens.accentText }]}>
              {t.calendar.filtersActive}
            </Text>
          ) : null}
          {hasDraft ? (
            <Pressable
              testID="calendar-resume-draft"
              accessibilityRole="button"
              onPress={onResumeDraft}
              hitSlop={8}
              style={({ pressed }) => [
                styles.draft,
                { backgroundColor: tokens.surface2 },
                pressed && { opacity: 0.6 },
              ]}
            >
              <Text style={[styles.draftText, { color: tokens.ink }]}>
                {t.calendar.resumeDraft}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {sourceNodes}
        <CalendarAgenda
          from={range.from}
          toExclusive={range.toExclusive}
          selectedDate={navigation.activeDate}
          shownDate={shownDate}
          jumpId={jumpId}
          today={today}
          events={data.events}
          people={data.people}
          monthLoaded={data.monthLoaded}
          overlay={data.overlay}
          onMeal={onMeal}
          onTask={onTask}
          onToggleTask={onToggleTask}
          expandedDates={expandedDates}
          onSelectDate={jumpToDate}
          onEvent={onEvent}
          onDeleteEvent={onDeleteEvent}
          onRefresh={onRefresh}
          onExpandGap={(dates) => {
            setExpandedDates((current) => [...new Set([...current, ...dates])])
            if (dates[0]) jumpToDate(dates[0])
          }}
          onVisibleDate={setScrolledDate}
          onDragUp={() => {
            // An automatic collapse: the list takes over the space, and the
            // saved preference stays whatever the person last chose. The
            // header springs to its new height by itself.
            if (navigation.presentation !== 'month') return
            setNavigation((current) => settleHeader(current, 0))
          }}
          onLoadEarlier={() =>
            setRange((current) => extendAgendaRange(current, -1))
          }
          onLoadLater={() =>
            setRange((current) => extendAgendaRange(current, 1))
          }
          listRef={listRef}
        />
      </View>
    </>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  // Its own row below the week strip, not a line squeezed into the strip's
  // bottom edge where the day initials already sit.
  status: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
    alignItems: 'center',
    gap: 6,
  },
  draft: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: RADIUS.pill,
  },
  draftText: { ...TYPE.bodyStrong },
  filterStatus: { ...TYPE.footnoteStrong },
})
