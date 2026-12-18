/**
 * The dashboard (APP-647, `designs/tv/tv_final.md`): one Group's today and
 * this week, live through one Convex subscription (`tv.dashboard`). The
 * household switcher top right is the only thing the remote can focus.
 */

import type { GroceryUnit } from '@gather/core/groceries'
import { fmt } from '@gather/core/i18n'
import { useConvexConnectionState, useQuery } from 'convex/react'
import { useRouter } from 'expo-router'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Text, useWindowDimensions, View } from 'react-native'
import { Focusable } from '../components/Focusable'
import { api } from '../convex/api'
import {
  agendaRows,
  daySubtitle,
  dayTitle,
  eventsLeftToday,
  groceryAmount,
  groupClock,
  mealsView,
  type TvEvent,
  type TvMeal,
  taskMeta,
} from '../dashboard/model'
import { useLocale, useMessages } from '../i18n'
import { type Colors, useColors, useTints } from '../theme'

/** How long the connection may drop before the TV says so. */
const OFFLINE_AFTER_MS = 5_000

export interface DashboardGroup {
  slug: string
  name: string
  timeZone?: string
}

/** The Group's day and minute, moved on every few seconds. */
function useGroupClock(timeZone: string | undefined) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 10_000)
    return () => clearInterval(timer)
  }, [])
  return groupClock(timeZone, now)
}

/**
 * The time of the last answer while the connection has been down a while,
 * else null: the TV keeps the last state and says when it is from.
 */
function useOfflineSince<T>(data: T | undefined, label: string): string | null {
  const connection = useConvexConnectionState()
  const lastAnswer = useRef<string | null>(null)
  const [offline, setOffline] = useState(false)
  // biome-ignore lint/correctness/useExhaustiveDependencies: stamp each new answer, not each clock tick
  useEffect(() => {
    if (data !== undefined) lastAnswer.current = label
  }, [data])
  const down = connection.hasEverConnected && !connection.isWebSocketConnected
  useEffect(() => {
    if (!down) {
      setOffline(false)
      return
    }
    const timer = setTimeout(() => setOffline(true), OFFLINE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [down])
  return offline ? lastAnswer.current : null
}

/** What `tv.dashboard` answers, as the view reads it. */
export interface DashboardData {
  today: string
  events: TvEvent[]
  meals: TvMeal[]
  groceries: {
    listName: string
    items: { id: string; title: string; quantity?: number; unit?: GroceryUnit }[]
    more: number
  } | null
  tasks: {
    id: string
    title: string
    dueDate: string
    dueTime?: string
    assignee?: string
  }[]
  moreTasks: number
}

export function DashboardScreen({ group }: { group: DashboardGroup }) {
  const router = useRouter()
  const clock = useGroupClock(group.timeZone)
  const data = useQuery(api.tv.dashboard, {
    groupSlug: group.slug,
    today: clock.today,
  })
  const offlineSince = useOfflineSince(data, clock.label)
  return (
    <DashboardView
      group={group}
      clock={clock}
      data={data}
      offlineSince={offlineSince}
      onSwitchGroup={() => router.push('/picker')}
    />
  )
}

/** The dashboard as drawn, from an answer of `tv.dashboard` (undefined while loading). */
export function DashboardView({
  group,
  clock,
  data,
  offlineSince,
  onSwitchGroup,
}: {
  group: DashboardGroup
  clock: { today: string; minutes: number; label: string }
  data: DashboardData | undefined
  offlineSince: string | null
  onSwitchGroup: () => void
}) {
  const colors = useColors()
  const tints = useTints()
  const locale = useLocale()
  const messages = useMessages()
  const words = messages.tv.dashboard
  const u = useWindowDimensions().width / 1920
  const today = data?.today ?? clock.today
  const events = data?.events ?? []
  const rows = agendaRows(events, today, clock.minutes, words)
  const meals = mealsView(data?.meals ?? [], today, locale, words)
  const text = (size: number, extra: object = {}) => ({
    fontSize: size * u,
    color: colors.ink,
    ...extra,
  })

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.ground,
        paddingHorizontal: 80 * u,
        paddingVertical: 60 * u,
        gap: 36 * u,
      }}
    >
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'flex-end',
        }}
      >
        <View style={{ gap: 8 * u }}>
          <Text style={text(64, { fontWeight: '700', letterSpacing: -1 * u })}>
            {dayTitle(today, locale)}
          </Text>
          <Text style={text(29, { color: colors.muted })}>
            {daySubtitle(
              group.name,
              eventsLeftToday(events, today, clock.minutes),
              locale,
              words,
            )}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 32 * u }}>
          <Focusable
            unit={u}
            label={words.switchGroup}
            restBackground={colors.surface}
            onPress={onSwitchGroup}
            style={{
              height: 72 * u,
              paddingHorizontal: 32 * u,
              borderRadius: 999,
              borderWidth: 2 * u,
              borderColor: colors.hair,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 14 * u,
            }}
          >
            {(focused) => (
              <>
                <Text
                  style={text(29, {
                    fontWeight: '600',
                    color: focused ? colors.onInk : colors.ink,
                  })}
                >
                  {group.name}
                </Text>
                <Chevron unit={u} color={focused ? colors.onInk : colors.ink} />
              </>
            )}
          </Focusable>
          <Text style={text(64, { fontWeight: '600', fontVariant: ['tabular-nums'] })}>
            {clock.label}
          </Text>
        </View>
      </View>

      <View style={{ flex: 1, flexDirection: 'row', gap: 32 * u }}>
        <Panel
          unit={u}
          colors={colors}
          title={words.calendar}
          tint={tints.home}
          style={{ flex: 1.25, gap: 14 * u }}
        >
          {data === undefined ? null : rows.length === 0 ? (
            <Empty
              unit={u}
              colors={colors}
              title={words.noEvents}
              sub={words.noEventsSub}
              size={38}
            />
          ) : (
            rows.map((row) =>
              row.kind === 'head' ? (
                <Text
                  key={row.key}
                  style={text(26, {
                    fontWeight: '600',
                    color: colors.muted,
                    marginTop: 8 * u,
                  })}
                >
                  {row.label}
                </Text>
              ) : (
                <View
                  key={row.key}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'baseline',
                    gap: 20 * u,
                    paddingVertical: 14 * u,
                    paddingHorizontal: 18 * u,
                    marginHorizontal: -18 * u,
                    borderRadius: 16 * u,
                    backgroundColor: row.current ? tints.home.wash : 'transparent',
                  }}
                >
                  <Text
                    style={text(29, {
                      width: 150 * u,
                      fontVariant: ['tabular-nums'],
                      fontWeight: row.current ? '700' : '500',
                      color: row.current ? colors.ink : colors.muted,
                    })}
                  >
                    {row.time}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={text(32, {
                      flex: 1,
                      fontWeight: row.current ? '700' : '500',
                    })}
                  >
                    {row.title}
                  </Text>
                  {row.who ? (
                    <Text style={text(26, { color: colors.muted })}>{row.who}</Text>
                  ) : null}
                </View>
              ),
            )
          )}
        </Panel>

        <View style={{ flex: 2, gap: 32 * u }}>
          <View style={{ flex: 1.6, flexDirection: 'row', gap: 32 * u }}>
            <Panel
              unit={u}
              colors={colors}
              title={words.meals}
              tint={tints.kitchen}
              style={{ flex: 1, gap: 20 * u }}
            >
              {data === undefined ? null : (
                <>
                  <View
                    style={{
                      backgroundColor: tints.kitchen.wash,
                      borderRadius: 20 * u,
                      paddingVertical: 22 * u,
                      paddingHorizontal: 26 * u,
                      gap: 4 * u,
                    }}
                  >
                    <Text style={text(26, { color: colors.muted })}>{words.tonight}</Text>
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      minimumFontScale={0.7}
                      style={text(40, { fontWeight: '700', lineHeight: 48 * u })}
                    >
                      {meals.tonight.title}
                    </Text>
                    {meals.tonight.sub ? (
                      <Text style={text(26, { color: colors.muted })}>
                        {meals.tonight.sub}
                      </Text>
                    ) : null}
                  </View>
                  <View
                    style={{
                      flexDirection: 'row',
                      flexWrap: 'wrap',
                      rowGap: 14 * u,
                    }}
                  >
                    {meals.week.map((day) => (
                      <View key={day.key} style={{ width: '33.33%', gap: 2 * u, paddingRight: 20 * u }}>
                        <Text style={text(24, { color: colors.muted })}>{day.day}</Text>
                        <Text
                          numberOfLines={1}
                          style={text(27, {
                            fontWeight: '500',
                            color: day.planned ? colors.ink : colors.muted,
                          })}
                        >
                          {day.meal}
                        </Text>
                      </View>
                    ))}
                  </View>
                </>
              )}
            </Panel>

            <Panel
              unit={u}
              colors={colors}
              title={
                data?.groceries
                  ? `${words.groceries} · ${data.groceries.listName}`
                  : words.groceries
              }
              tint={tints.kitchen}
              style={{ flex: 1, gap: 16 * u }}
            >
              {data === undefined ? null : data.groceries &&
                data.groceries.items.length > 0 ? (
                <>
                  <View style={{ gap: 14 * u }}>
                    {data.groceries.items.map((item) => (
                      <View
                        key={item.id}
                        style={{ flexDirection: 'row', alignItems: 'center', gap: 18 * u }}
                      >
                        <View
                          style={{
                            width: 30 * u,
                            height: 30 * u,
                            borderRadius: 999,
                            borderWidth: 3 * u,
                            borderColor: tints.kitchen.text,
                          }}
                        />
                        <Text numberOfLines={1} style={text(30, { flex: 1 })}>
                          {item.title}
                        </Text>
                        <Text style={text(26, { color: colors.muted })}>
                          {groceryAmount(item, locale, messages.tasks.grocery.units)}
                        </Text>
                      </View>
                    ))}
                  </View>
                  {data.groceries.more > 0 ? (
                    <Text style={text(26, { color: colors.muted, marginTop: 'auto' })}>
                      {fmt(words.moreGroceries, { count: data.groceries.more })}
                    </Text>
                  ) : null}
                </>
              ) : (
                <Empty
                  unit={u}
                  colors={colors}
                  title={words.listEmpty}
                  sub={words.listEmptySub}
                  size={34}
                />
              )}
            </Panel>
          </View>

          <Panel
            unit={u}
            colors={colors}
            title={words.tasks}
            tint={tints.home}
            style={{ flex: 1, gap: 16 * u }}
          >
            {data === undefined ? null : data.tasks.length === 0 ? (
              <Text style={text(32, { fontWeight: '600' })}>{words.noTasks}</Text>
            ) : (
              <>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: 16 * u }}>
                  {data.tasks.map((task) => {
                    const meta = taskMeta(task, today, clock.minutes, locale, words)
                    return (
                      <View
                        key={task.id}
                        style={{
                          width: '50%',
                          paddingRight: 40 * u,
                          flexDirection: 'row',
                          alignItems: 'center',
                          gap: 18 * u,
                        }}
                      >
                        <View
                          style={{
                            width: 30 * u,
                            height: 30 * u,
                            borderRadius: 8 * u,
                            borderWidth: 3 * u,
                            borderColor: tints.home.text,
                          }}
                        />
                        <Text numberOfLines={1} style={text(30, { flex: 1 })}>
                          {task.title}
                        </Text>
                        <Text
                          style={text(26, {
                            color: meta.late ? colors.danger : colors.muted,
                          })}
                        >
                          {meta.text}
                        </Text>
                      </View>
                    )
                  })}
                </View>
                {data.moreTasks > 0 ? (
                  <Text style={text(26, { color: colors.muted, marginTop: 'auto' })}>
                    {fmt(words.moreTasks, { count: data.moreTasks })}
                  </Text>
                ) : null}
              </>
            )}
          </Panel>
        </View>
      </View>

      {offlineSince ? (
        <View
          accessibilityRole="alert"
          style={{
            position: 'absolute',
            bottom: 84 * u,
            alignSelf: 'center',
            width: 900 * u,
            paddingVertical: 22 * u,
            paddingHorizontal: 32 * u,
            borderRadius: 20 * u,
            backgroundColor: colors.ink,
          }}
        >
          <Text style={text(28, { color: colors.onInk, textAlign: 'center' })}>
            {fmt(words.offline, { time: offlineSince })}
          </Text>
        </View>
      ) : null}
    </View>
  )
}

/** A panel: a surface card with its tinted, spaced caps heading. */
function Panel({
  unit,
  colors,
  title,
  tint,
  style,
  children,
}: {
  unit: number
  colors: Colors
  title: string
  tint: { fill: string; text: string }
  style: object
  children: ReactNode
}) {
  return (
    <View
      accessibilityLabel={title}
      style={{
        backgroundColor: colors.surface,
        borderRadius: 28 * unit,
        paddingVertical: 32 * unit,
        paddingHorizontal: 36 * unit,
        overflow: 'hidden',
        ...style,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 * unit }}>
        <View
          style={{
            width: 22 * unit,
            height: 22 * unit,
            borderRadius: 6 * unit,
            backgroundColor: tint.fill,
          }}
        />
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={{
            fontSize: 26 * unit,
            fontWeight: '600',
            letterSpacing: 2 * unit,
            color: tint.text,
          }}
        >
          {title.toLocaleUpperCase()}
        </Text>
      </View>
      {children}
    </View>
  )
}

/** What a panel says when it has nothing to show. */
function Empty({
  unit,
  colors,
  title,
  sub,
  size,
}: {
  unit: number
  colors: Colors
  title: string
  sub: string
  size: number
}) {
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: 10 * unit }}>
      <Text style={{ fontSize: size * unit, fontWeight: '700', color: colors.ink }}>
        {title}
      </Text>
      <Text style={{ fontSize: 29 * unit, color: colors.muted }}>{sub}</Text>
    </View>
  )
}

/** The switcher's down chevron, drawn without an icon font or SVG. */
function Chevron({ unit, color }: { unit: number; color: string }) {
  return (
    <View
      style={{
        width: 14 * unit,
        height: 14 * unit,
        borderRightWidth: 3 * unit,
        borderBottomWidth: 3 * unit,
        borderColor: color,
        transform: [{ rotate: '45deg' }],
        marginTop: -6 * unit,
      }}
    />
  )
}
