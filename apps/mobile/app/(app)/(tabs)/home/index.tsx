/**
 * Home: "Today" (Tiles & Today). It answers "what now" before "where is my
 * stuff", and builds only what has data (the Step 0 inventory):
 *
 * - **Header.** The Group's name is the native large title, with the date and
 *   the Member count under it. Switch Group and Settings are bar buttons, so
 *   the platform draws them in glass.
 * - **Setup card,** for a new Group's first 14 days until its steps are done
 *   or this Member hides it (APP-1253).
 * - **Now card,** only while a local task is past its due date.
 * - **Tonight:** the planned dinner, or "Choose dinner". Absent when the
 *   Group's week has no dinner slot.
 * - **Today rail:** today's events and baby log entries around the Now
 *   capsule, all-day events on one line above it.
 * - **Anytime today:** local tasks due today, tickable where they stand.
 * - **Groceries:** one row with what is still on the grocery lists. It
 *   opens the list it names when only one has open items (APP-1840).
 * - **Pinned:** this phone's Pins (ADR-0033), as group-fill cards.
 *
 * A part with nothing to show is absent, never an empty state; a day with
 * nothing on it says so in one sentence. The daily-push offer waits until
 * the setup card has gone, so a new Group is never offered both at once.
 *
 * ADR-0015 still holds: there is no Group line in chrome, so naming the Group
 * and switching it are Home's job. The switch is a bar button now that the
 * name is the system's title, and it opens the same ephemeral sheet.
 *
 * It also hides the splash: on a cold start with a retained session this is the
 * first screen mounted.
 */

import { minutesToClock } from '@gather/core/civil-date'
import {
  clockMinutes,
  groceriesLine,
  SETUP_STEPS,
  type SetupSteps,
  setupDone,
  splitDayEvents,
  tonightMeta,
} from '@gather/core/home-day'
import {
  clockTime,
  overdueListCount,
  overdueListId,
  spelledDate,
} from '@gather/core/home-today'
import { moduleText } from '@gather/core/modules'
import { useMutation } from 'convex/react'
import { router, Stack } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useAvailability } from '../../../../src/availability/AvailabilityProvider'
import { api } from '../../../../src/convex/api'
import { DailyPushOfferCard } from '../../../../src/features/notifications/daily-push-offer-card'
import { ReleaseNoticeSheet } from '../../../../src/features/whats-new/release-notice-sheet'
import { useGroup } from '../../../../src/group/GroupProvider'
import { useShareInvite } from '../../../../src/group/useShareInvite'
import {
  SetupCard,
  TonightCard,
  TonightEmpty,
} from '../../../../src/home/day-cards'
import { railNow, STORE_CLOCK } from '../../../../src/home/store-clock'
import { useToday } from '../../../../src/home/use-today'
import { fmt, plural, useI18n } from '../../../../src/i18n'
import { EVENT_ICONS } from '../../../../src/modules/baby/icons'
import { plannerDayParams } from '../../../../src/modules/kitchen/meal-planner/day-link'
import {
  moduleDestination,
  moduleHref,
} from '../../../../src/modules/moduleDestination'
import { TaskRow } from '../../../../src/modules/tasks/TaskRow'
import { useTaskSheets } from '../../../../src/modules/tasks/taskMenu'
import { useModuleArrangement } from '../../../../src/prefs/moduleArrangement'
import { GroupSwitcherSheet } from '../../../../src/shell/GroupSwitcherSheet'
import { UI_ICONS } from '../../../../src/theme/icons'
import { SPACE, TYPE, useTokens } from '../../../../src/theme/tokens'
import { HeaderIconButton } from '../../../../src/ui/header-icon-button'
import { InsetList, InsetRow } from '../../../../src/ui/inset-list'
import { ModuleTile, moduleTile } from '../../../../src/ui/module-tile'
import { NowCard } from '../../../../src/ui/now-card'
import { PinnedCard, PinnedRow } from '../../../../src/ui/pinned-card'
import { washScreenOptions } from '../../../../src/ui/screen-header'
import { type RailItem, TodayRail } from '../../../../src/ui/today-rail'
import { useHideSplash } from '../../../../src/useHideSplash'

export default function Home() {
  const tokens = useTokens()
  const { t, locale } = useI18n()
  const insets = useSafeAreaInsets()
  const { group } = useGroup()
  const { serviceActionsEnabled } = useAvailability()
  const onLayout = useHideSplash()
  const [switching, setSwitching] = useState(false)
  const today = useToday()
  const arrangement = useModuleArrangement(group.slug)
  const taskSheets = useTaskSheets({ tasks: today.tasks })
  const words = t.shell.home.today

  const listOf = (id: string) => today.lists.find((list) => list.id === id)
  const tasksTile = moduleTile('tasks')
  const babyTile = moduleTile('baby-log')
  const groceriesTile = moduleTile('groceries')
  const home = today.day
  const date = home?.date
  const hideSetup = useMutation(api.home.hideSetup).withOptimisticUpdate(
    (store, args) => {
      if (!date) return
      const current = store.getQuery(api.home.day, {
        groupSlug: args.groupSlug,
        date,
      })
      if (current)
        store.setQuery(
          api.home.day,
          { groupSlug: args.groupSlug, date },
          { ...current, setup: null },
        )
    },
  )

  const byline = [
    spelledDate(today.today, locale, words.date),
    today.memberCount === undefined
      ? null
      : plural(locale, today.memberCount, words.members),
  ]
    .filter(Boolean)
    .join(' · ')

  const nowCard = (() => {
    if (today.overdue.length === 0 || !tasksTile) return null
    const listId = overdueListId(today.overdue)
    const list = listId ? listOf(listId) : undefined
    return (
      <NowCard
        testID="home-now"
        group={tasksTile.group}
        glyph={tasksTile.glyph}
        caption={words.overdue.caption}
        value={String(today.overdue.length)}
        detail={
          list
            ? fmt(words.overdue.inList, { list: list.name })
            : fmt(words.overdue.acrossLists, {
                count: overdueListCount(today.overdue),
              })
        }
        action={{
          testID: 'home-now-action',
          label: list
            ? fmt(words.overdue.openList, { list: list.name })
            : words.overdue.openTasks,
          // With the All index beneath it, so it has a back button (APP-458).
          onPress: () =>
            router.push(
              list
                ? { pathname: '/all/tasks/[listId]', params: { listId: list.id } }
                : moduleDestination('tasks'),
              { withAnchor: true },
            ),
        }}
      />
    )
  })()

  // A repeating event's occurrence opens on its own day, as the calendar
  // opens it.
  const openEvent = (event: {
    eventId: string
    occurrenceDate: string | null
  }) =>
    router.push(
      {
        pathname: '/all/calendar/[eventId]',
        params: {
          eventId: event.eventId,
          ...(event.occurrenceDate
            ? { occurrenceDate: event.occurrenceDate }
            : {}),
        },
      },
      { withAnchor: true },
    )

  const events = splitDayEvents(home?.events ?? [])
  // The timeline's Now; a store screenshot run pins it to 09:41 (APP-2133).
  const railNowTime = railNow(today.now, group.timeZone, STORE_CLOCK)
  const railItems: RailItem[] = [
    ...(babyTile
      ? today.rail.map((entry) => {
          const time = clockTime(entry.timestamp, group.timeZone)
          return {
            id: entry.id,
            minutes: clockMinutes(time),
            time,
            tile: { group: babyTile.group, glyph: EVENT_ICONS[entry.type] },
            title: entry.line,
          }
        })
      : []),
    ...events.timed.map((event) => ({
      id: event.id,
      minutes: event.startMinutes ?? 0,
      time: minutesToClock(event.startMinutes ?? 0),
      bar: event.color ?? 'home',
      title: event.title,
      detail: event.location ?? undefined,
      onPress: () => openEvent(event),
    })),
  ]

  const tonightMeal = home?.tonight?.meal
  const tonight = !home?.tonight ? null : (
    <View style={[styles.section, styles.gutter]}>
      <Heading>{words.tonight.heading}</Heading>
      {tonightMeal ? (
        <TonightCard
          title={tonightMeal.title}
          meta={tonightMeta(
            { ...tonightMeal, members: home.members },
            words.tonight,
            t.mealPlanner,
            locale,
          )}
          imageUrl={tonightMeal.imageUrl}
          onPress={() =>
            router.push(
              tonightMeal.recipeId
                ? {
                    pathname: '/all/recipes/recipe',
                    params: { recipeId: tonightMeal.recipeId },
                  }
                : {
                    pathname: '/all/meal-planner',
                    params: plannerDayParams(home.date, tonightMeal.id),
                  },
              { withAnchor: true },
            )
          }
        />
      ) : (
        <TonightEmpty
          label={words.tonight.nothing}
          action={{
            label: words.tonight.choose,
            onPress: () =>
              router.push(
                {
                  pathname: '/all/meal-planner',
                  params: plannerDayParams(home.date),
                },
                { withAnchor: true },
              ),
          }}
        />
      )}
    </View>
  )

  const groceries = home
    ? groceriesLine(home.groceries, words.groceries, locale)
    : null

  const setupSteps = home?.setup
  const setup = setupSteps ? (
    <HomeSetup
      steps={setupSteps}
      date={home?.date ?? today.today}
      onHide={() => void hideSetup({ groupSlug: group.slug })}
    />
  ) : null

  // A day with nothing on it says so once. It waits for `home.day`, so it
  // never flashes before the events arrive.
  const quiet =
    home !== undefined &&
    railItems.length === 0 &&
    events.allDay.length === 0 &&
    today.dueToday.length === 0 &&
    groceries === null

  const pinned = arrangement.arrangement.pinned.flatMap((module) => {
    const tile = moduleTile(module.id)
    return tile ? [{ module, tile }] : []
  })

  return (
    <>
      <Stack.Screen
        options={{
          // The same transparent large-title bar as a Module screen, over
          // `ground` instead of a wash.
          ...washScreenOptions(group.name),
          headerLeft: () => (
            <HeaderIconButton
              testID="home-switch-group"
              label={fmt(t.shell.home.switchFrom, {
                group: group.name,
                action: t.shell.switcher.action,
              })}
              disabled={!serviceActionsEnabled}
              onPress={() => setSwitching(true)}
            >
              <UI_ICONS.Users size={22} color={tokens.ink} strokeWidth={2} />
            </HeaderIconButton>
          ),
          headerRight: () => (
            <HeaderIconButton
              testID="home-settings"
              label={t.shell.openSettings}
              onPress={() => router.navigate('/settings')}
            >
              <UI_ICONS.Settings size={22} color={tokens.ink} strokeWidth={2} />
            </HeaderIconButton>
          ),
        }}
      />
      {/* The release this phone runs, once after an update (APP-1956). */}
      <ReleaseNoticeSheet />
      <ScrollView
        onLayout={onLayout}
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + SPACE[6] },
        ]}
      >
        <Text
          testID="home-byline"
          style={[styles.byline, styles.gutter, { color: tokens.muted }]}
        >
          {byline}
        </Text>

        {setup ? <View style={styles.gutter}>{setup}</View> : null}

        {nowCard ? <View style={styles.gutter}>{nowCard}</View> : null}

        {/* Avondoverzicht and Eten vanavond, offered once per Group
            (APP-1261). It renders nothing once answered, and waits until
            the setup card has gone (APP-1253). */}
        {home && home.setup === null ? (
          <DailyPushOfferCard key={group._id} style={styles.gutter} />
        ) : null}

        {tonight}

        {railItems.length > 0 || events.allDay.length > 0 ? (
          <View style={[styles.section, styles.gutter]}>
            <Heading>{words.heading}</Heading>
            <TodayRail
              testID="home-rail"
              items={railItems}
              nowMinutes={clockMinutes(railNowTime)}
              now={fmt(words.now, { time: railNowTime })}
              allDay={events.allDay.map((event) => ({
                id: event.id,
                title: event.title,
                label: fmt(words.allDay, { event: event.title }),
                bar: event.color ?? 'home',
                onPress: () => openEvent(event),
              }))}
            />
          </View>
        ) : null}

        {today.dueToday.length > 0 ? (
          <View style={[styles.section, styles.gutter]}>
            <Heading>{words.anytime}</Heading>
            <InsetList testID="home-anytime">
              {today.dueToday.map((task) => {
                const list = listOf(task.listId)
                // Its due time first, when it has one (APP-1259).
                const meta = [
                  task.dueTime,
                  list ? fmt(t.tasks.inList, { list: list.name }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')
                return (
                  <TaskRow
                    key={task.id}
                    task={task}
                    writable={list?.writable ?? false}
                    chevron
                    meta={
                      meta ? (
                        <Text style={[styles.meta, { color: tokens.muted }]}>
                          {meta}
                        </Text>
                      ) : null
                    }
                    onOpen={() =>
                      router.push(
                        {
                          pathname: '/all/tasks/task/[taskId]',
                          params: { taskId: task.id, listId: task.listId },
                        },
                        { withAnchor: true },
                      )
                    }
                    menu={{
                      reorder: false,
                      onAction: (action) => taskSheets.onAction(task, action),
                    }}
                  />
                )
              })}
            </InsetList>
          </View>
        ) : null}

        {groceries && groceriesTile ? (
          <View style={styles.gutter}>
            <InsetList testID="home-groceries">
              <InsetRow
                leading={
                  <ModuleTile
                    group={groceriesTile.group}
                    glyph={groceriesTile.glyph}
                    size="s"
                  />
                }
                title={groceries.title}
                subtitle={groceries.detail}
                chevron
                // The one list with open items opens on itself, as on the
                // web; several open Groceries (APP-1840).
                onPress={() =>
                  router.push(
                    groceries.listId
                      ? moduleHref('/all/groceries', {
                          listId: groceries.listId,
                        })
                      : moduleDestination('groceries'),
                    { withAnchor: true },
                  )
                }
              />
            </InsetList>
          </View>
        ) : null}

        {quiet ? (
          <Text
            testID="home-quiet"
            style={[styles.quiet, styles.gutter, { color: tokens.muted }]}
          >
            {tonight ? words.quiet : words.quietDay}
          </Text>
        ) : null}

        {pinned.length > 0 ? (
          <View style={styles.section}>
            <View style={styles.gutter}>
              <Heading>{words.pinned}</Heading>
            </View>
            <PinnedRow accessibilityLabel={words.pinned}>
              {pinned.map(({ module, tile }) => (
                <PinnedCard
                  key={module.id}
                  testID={`home-pinned-${module.id}`}
                  title={moduleText(module, t).label}
                  face={tile}
                  onPress={() => router.push(moduleDestination(module.id))}
                  menu={{
                    actions: [
                      {
                        id: 'open',
                        title: words.open,
                        image: 'arrow.up.forward',
                      },
                      { id: 'unpin', title: words.unpin, image: 'pin.slash' },
                    ],
                    onAction: (action) => {
                      if (action === 'open') {
                        router.push(moduleDestination(module.id))
                      }
                      if (action === 'unpin') {
                        arrangement.togglePinned(module.id)
                      }
                    },
                  }}
                />
              ))}
            </PinnedRow>
          </View>
        ) : null}
      </ScrollView>

      {taskSheets.sheets}
      {switching ? (
        <GroupSwitcherSheet onClose={() => setSwitching(false)} />
      ) : null}
    </>
  )
}

/**
 * The setup card (APP-1253). The invite code is its own query, so it is asked
 * for only while this card is on screen; until it has loaded, the invite step
 * opens Groups, where the invite card shows the code.
 */
function HomeSetup({
  steps,
  date,
  onHide,
}: {
  steps: SetupSteps
  date: string
  onHide: () => void
}) {
  const { t } = useI18n()
  const { group } = useGroup()
  const { code, share } = useShareInvite()
  const words = t.shell.home.today
  const shareInvite =
    code === undefined
      ? () => router.push('/settings/groups', { withAnchor: true })
      : share
  return (
    <SetupCard
      title={fmt(words.setup.title, { group: group.name })}
      progress={fmt(words.setup.progress, {
        done: setupDone(steps),
        total: SETUP_STEPS.length,
      })}
      doneLabel={words.setup.done}
      hide={{
        label: words.setup.hide,
        accessibleLabel: fmt(words.setup.hideLabel, { group: group.name }),
        onHide,
      }}
      rows={SETUP_STEPS.map((step) => ({
        id: step,
        title: words.setup[step].title,
        detail: words.setup[step].detail,
        done: steps[step],
        onPress:
          step === 'invite'
            ? shareInvite
            : step === 'dinner'
              ? () =>
                  router.push(
                    {
                      pathname: '/all/meal-planner',
                      params: plannerDayParams(date),
                    },
                    { withAnchor: true },
                  )
              : () =>
                  router.push('/all/calendar/settings', { withAnchor: true }),
      }))}
    />
  )
}

function Heading({ children }: { children: string }) {
  const tokens = useTokens()
  return (
    <Text accessibilityRole="header" style={[styles.heading, { color: tokens.ink }]}>
      {children}
    </Text>
  )
}

const styles = StyleSheet.create({
  content: { gap: SPACE[5] },
  gutter: { paddingHorizontal: SPACE[4] },
  byline: { ...TYPE.subhead },
  section: { gap: SPACE[2] },
  heading: { ...TYPE.title2, paddingHorizontal: SPACE[1] },
  meta: { ...TYPE.footnote },
  quiet: { ...TYPE.subhead },
})
