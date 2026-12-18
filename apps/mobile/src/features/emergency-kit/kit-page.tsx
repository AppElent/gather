import { todayIn } from '@gather/core/civil-date'
import type { GroceryUnit } from '@gather/core/groceries'
import { useConvexConnectionState } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Stack, useFocusEffect } from 'expo-router'
import { type ReactNode, useCallback, useRef, useState } from 'react'
import {
  AccessibilityInfo,
  Platform,
  ScrollView,
  Text,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { api } from '../../convex/api'
import { useLiveQueries } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { useI18n } from '../../i18n'
import { useMinuteClock } from '../../modules/baby/clock'
import { moduleSettingsRoute } from '../../settings/module-pages'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { ModuleHeaderButtons } from '../../ui/module-header-buttons'
import { moduleTile } from '../../ui/module-tile'
import { washScreenOptions } from '../../ui/screen-header'
import { WashHeader } from '../../ui/wash-header'

export type Overview = FunctionReturnType<typeof api.emergencyKit.overview>
export type Item = Overview['items'][number]
export type Batch = Overview['batches'][number]

export function useKitText() {
  const { t, locale } = useI18n()
  const number = new Intl.NumberFormat(locale, {
    useGrouping: false,
    maximumFractionDigits: 3,
  })
  const date = new Intl.DateTimeFormat(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
  return {
    words: t.emergencyKit,
    actions: t.common.actions,
    unit: (u: GroceryUnit) => t.tasks.grocery.units[u].one,
    number: (milli: number) => number.format(milli / 1000),
    amount: (milli: number, u: GroceryUnit) =>
      `${number.format(milli / 1000)} ${t.tasks.grocery.units[u][milli === 1000 ? 'one' : 'other']}`,
    day: (iso: string) => date.format(new Date(`${iso}T12:00Z`)),
  }
}

/** Android reads the live region. VoiceOver needs a separate announcement.
 * A screen below an editor must stay quiet until navigation returns to it. */
export function useKitAnnouncement(message: string | undefined) {
  const previous = useRef(message)
  useFocusEffect(
    useCallback(() => {
      if (Platform.OS === 'ios' && message && previous.current !== message) {
        AccessibilityInfo.announceForAccessibility(message)
      }
      previous.current = message
    }, [message]),
  )
}

export function Note({
  children,
  problem = false,
}: {
  children: ReactNode
  problem?: boolean
}) {
  const tokens = useTokens()
  return (
    <Text
      accessibilityLiveRegion="polite"
      accessibilityRole={problem ? 'alert' : undefined}
      style={[TYPE.body, { color: problem ? tokens.danger : tokens.muted }]}
    >
      {children}
    </Text>
  )
}

/**
 * `fields` marks a page with text fields (the editor and settings). Only those
 * follow the keyboard on iOS. React Native 0.88 handles every keyboard change
 * in each mounted scroll view that asks for keyboard insets, and clamps the new
 * offset to `contentInset.top`, which leaves out the header inset that
 * `contentInsetAdjustmentBehavior="automatic"` adds. A short page then jumps up
 * by the header's height, and a page still mounted below the editor stays there
 * after Back (APP-1872). `scrollToOverflowEnabled` skips that clamp; the field
 * still scrolls above the keyboard when it would be covered. It drops the bottom
 * limit too, so a page scrolled to its end could keep an offset past it as the
 * keyboard hides; UIKit pulls it back as the inset shrinks (checked on an
 * iPhone SE, dismissed with the Done bar). No code here scrolls programmatically.
 */
export function KitPage({
  root = false,
  fields = false,
  title,
  children,
}: {
  root?: boolean
  fields?: boolean
  title?: string
  children: (data: Overview, today: string) => ReactNode
}) {
  const { group } = useGroup()
  const { t } = useI18n()
  const tokens = useTokens()
  const insets = useSafeAreaInsets()
  const today = todayIn(group.timeZone, useMinuteClock())
  const { isWebSocketConnected } = useConvexConnectionState()
  const [attempt, retry] = useState(0)
  const reply = useLiveQueries({
    [attempt]: {
      query: api.emergencyKit.overview,
      args: { groupSlug: group.slug, expectedGroupId: group._id },
    },
  })[attempt] as Overview | Error | undefined
  const label = t.modules.byId.emergencyKit.label
  const tile = moduleTile('emergencyKit')
  const words = t.emergencyKit
  return (
    <>
      {root || title || reply === undefined || reply instanceof Error ? (
        <Stack.Screen
          options={
            root
              ? {
                  ...washScreenOptions(label),
                  // Android does not automatically inset under a transparent toolbar.
                  ...(Platform.OS === 'android'
                    ? {
                        headerTransparent: false,
                        headerStyle: {
                          backgroundColor: tile
                            ? tokens.tintOf(tile.group).wash
                            : tokens.ground,
                        },
                      }
                    : {}),
                  headerRight: () => (
                    <ModuleHeaderButtons
                      moduleLabel={label}
                      settingsHref={moduleSettingsRoute('emergencyKit', 'all')}
                      testID="emergencyKit"
                    />
                  ),
                }
              : {
                  title: title ?? label,
                  headerShown: true,
                  headerLargeTitle: false,
                }
          }
        />
      ) : null}
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets={fields}
        scrollToOverflowEnabled={fields}
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={{ paddingBottom: insets.bottom + SPACE[6] }}
      >
        {root && tile ? (
          <WashHeader
            {...tile}
            summary={{ count: group.name, sub: words.summary }}
          />
        ) : null}
        <View
          key={group._id}
          style={{
            paddingHorizontal: SPACE[4],
            paddingTop: root ? 0 : SPACE[4],
            gap: SPACE[3],
          }}
        >
          {!isWebSocketConnected ? <Note>{words.offline}</Note> : null}
          {reply instanceof Error ? (
            <>
              <Note problem>{words.loadFailed}</Note>
              <Button
                label={t.common.actions.retry}
                onPress={() => retry(attempt + 1)}
              />
            </>
          ) : reply === undefined ? (
            <LoadingSkeleton rows={4} label={t.actions.loading} />
          ) : (
            children(reply, today)
          )}
        </View>
      </ScrollView>
    </>
  )
}
