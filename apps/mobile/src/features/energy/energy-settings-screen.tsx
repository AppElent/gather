/**
 * Energy settings (APP-499, designs/energy/followups_final.md § APP-499):
 * the cheapest-hours push. One person's choice in this Group, off until they
 * turn it on: the switch, whether it names the hours below zero, and the
 * block length, 1 to 4 hours (3 to start with).
 *
 * The negative hours and the block show while it is on. Turning it on is the
 * person asking for notifications, so iOS's sheet follows the tap when this
 * phone has not been asked yet.
 *
 * Existing rows and controls only: `InsetList` rows with a native switch and
 * `Segmented` for the block.
 */
import {
  DEFAULT_ENERGY_CHEAPEST_PUSH,
  ENERGY_CHEAPEST_PUSH_HOURS,
  type EnergyCheapestPush,
} from '@gather/core/energy'
import { useMutation } from 'convex/react'
import { Stack } from 'expo-router'
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { Segmented } from '../../components/Segmented'
import { api } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { useGroup } from '../../group/GroupProvider'
import { plural, useI18n } from '../../i18n'
import { showAlert } from '../../observability/native-presentation'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { washScreenOptions } from '../../ui/screen-header'
import { SectionLabel } from '../../ui/section-label'
import { usePushPermission } from '../notifications/use-push-permission'

type Hours = `${(typeof ENERGY_CHEAPEST_PUSH_HOURS)[number]}`

export function EnergySettingsScreen() {
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const { ask } = usePushPermission()
  const copy = t.energy.cheapestPush
  const args = { groupSlug: group.slug }
  const setting = useQuery(api.energyCheapestPush.mine, args)
  const setMine = useMutation(
    api.energyCheapestPush.setMine,
  ).withOptimisticUpdate((store, next) => {
    store.setQuery(api.energyCheapestPush.mine, args, next.setting)
  })

  const save = (next: EnergyCheapestPush | null) => {
    setMine({ ...args, setting: next }).catch(() =>
      showAlert(t.notifications.failed),
    )
  }
  // Turning it on starts from 3 hours with the negative hours named.
  const shown = setting ?? DEFAULT_ENERGY_CHEAPEST_PUSH

  return (
    <>
      <Stack.Screen options={washScreenOptions(copy.settingsTitle)} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        {setting === undefined ? (
          <LoadingSkeleton rows={3} label={t.actions.loading} />
        ) : (
          <>
            <View style={styles.section}>
              <SectionLabel>{copy.section}</SectionLabel>
              <InsetList>
                <InsetRow
                  title={copy.toggle}
                  trailing={
                    <Switch
                      testID="energy-cheapest-push"
                      value={Boolean(setting)}
                      accessibilityLabel={copy.toggle}
                      onValueChange={(enabled) => {
                        save(enabled ? shown : null)
                        if (enabled) void ask('settings')
                      }}
                      trackColor={{ false: tokens.surface2 }}
                    />
                  }
                />
                {setting ? (
                  <InsetRow
                    title={copy.negative}
                    subtitle={copy.negativeSub}
                    trailing={
                      <Switch
                        testID="energy-cheapest-push-negative"
                        value={setting.includeNegative}
                        accessibilityLabel={copy.negative}
                        onValueChange={(includeNegative) =>
                          save({ ...setting, includeNegative })
                        }
                        trackColor={{ false: tokens.surface2 }}
                      />
                    }
                  />
                ) : null}
              </InsetList>
            </View>
            <View style={styles.section}>
              {setting ? (
                <>
                  <SectionLabel>{copy.blockOf}</SectionLabel>
                  <Segmented<Hours>
                    options={ENERGY_CHEAPEST_PUSH_HOURS.map((hours) => ({
                      value: `${hours}` as Hours,
                      label: plural(locale, hours, copy.hours),
                    }))}
                    value={`${setting.blockHours}` as Hours}
                    onChange={(hours) =>
                      save({ ...setting, blockHours: Number(hours) })
                    }
                  />
                </>
              ) : null}
              <Text style={[styles.footnote, { color: tokens.muted }]}>
                {copy.footer}
              </Text>
            </View>
          </>
        )}
      </ScrollView>
    </>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE[4], paddingTop: SPACE[4], gap: SPACE[4] },
  section: { gap: 7 },
  footnote: { ...TYPE.footnote, paddingHorizontal: 4 },
})
