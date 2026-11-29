/**
 * Sources (APP-495, designs/energy section 8): what feeds the address. Each
 * source with its state in words (`danger` when it needs care, with when its
 * data is from), each channel with the one source it comes from, and the
 * sources to add. Connecting Home Assistant is for admins.
 */
import { MenuView } from '@expo/ui/community/menu'
import { amsterdamDayOf } from '@gather/core/energy'
import {
  type EnergyChannelRow,
  energyChannelName,
  energyChannelRows,
  energyManualLine,
  energySourceLine,
  energyStaleStatistics,
  energyUnitName,
  formatEnergyDate,
  formatEnergyNumber,
} from '@gather/core/energy-present'
import { readEnergyRefusal } from '@gather/core/refusals'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Stack, useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { haptics } from '../../feedback/haptics'
import { openWebPage } from '../../feedback/openWebPage'
import { useGroup } from '../../group/GroupProvider'
import { fmt, plural, useI18n } from '../../i18n'
import { moduleHref } from '../../modules/moduleDestination'
import { UI_ICONS } from '../../theme/icons'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { moduleTile } from '../../ui/module-tile'
import { washScreenOptions } from '../../ui/screen-header'
import { SectionLabel } from '../../ui/section-label'
import { WashHeader } from '../../ui/wash-header'
import { decimalsOf } from './energy-number-text'
import { EnergySwapMeterSheet } from './energy-swap-meter-sheet'

type SourceList = NonNullable<FunctionReturnType<typeof api.energySources.list>>

/** Connecting Enelogic signs in there, which happens on the web (APP-497). */
export const ENELOGIC_WEB_URL = 'https://gather.appelent.nl/energy/enelogic'

export function EnergySourcesScreen() {
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const words = t.energy
  const list = useQuery(api.energySources.list, { groupSlug: group.slug })
  const tile = moduleTile('energy')

  return (
    <>
      <Stack.Screen options={washScreenOptions(words.sources.title)} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        {tile && list ? (
          <WashHeader
            group={tile.group}
            glyph={tile.glyph}
            summary={{
              count: list.siteName,
              sub: fmt(words.sources.summary, {
                sources: plural(
                  locale,
                  list.sources.length,
                  words.sources.countSources,
                ),
                channels: plural(
                  locale,
                  list.channels.length,
                  words.sources.countChannels,
                ),
              }),
            }}
          />
        ) : null}
        <View style={styles.content}>
          {list === undefined ? (
            <LoadingSkeleton rows={4} label={t.actions.loading} />
          ) : list === null ? (
            <Text style={[TYPE.body, { color: tokens.muted }]}>
              {words.empty.summary}
            </Text>
          ) : (
            <Sources list={list} />
          )}
        </View>
      </ScrollView>
    </>
  )
}

function Sources({ list }: { list: SourceList }) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const router = useRouter()
  const words = t.energy
  const copy = words.sources
  const now = Date.now()
  const rows = energyChannelRows(
    list.channels,
    words,
    list.sources.flatMap(energyStaleStatistics),
    list.assets,
  )
  const label = new Map<string, string>(
    list.sources.map((each) => [each._id, each.label]),
  )
  const homeAssistant = list.sources.some(
    (each) => each.kind === 'homeAssistant',
  )
  const enelogic = list.sources.some((each) => each.kind === 'enelogic')
  const homeWizard = list.sources.some(
    (each) => each.kind === 'homeWizard' && each.connected,
  )
  const openEnelogic = () =>
    void openWebPage(ENELOGIC_WEB_URL, t.errors.openPageFailed)
  const open = (
    path:
      | '/all/energy/readings'
      | '/all/energy/connect'
      | '/all/energy/address'
      | '/all/energy/homewizard',
  ) => router.push(moduleHref(path))
  const [swapping, setSwapping] = useState<Id<'energyChannels'> | null>(null)
  const [swapped, setSwapped] = useState(false)
  const number = (value: number) =>
    formatEnergyNumber(value, locale, decimalsOf(value))
  const dateOf = (at: number) =>
    formatEnergyDate(amsterdamDayOf(at), locale, 'dayMonth')

  return (
    <>
      <View style={styles.section}>
        <SectionLabel>{copy.heading}</SectionLabel>
        {list.sources.length === 0 ? (
          <Text style={[TYPE.subhead, styles.note, { color: tokens.muted }]}>
            {copy.none}
          </Text>
        ) : (
          <InsetList testID="energy-sources">
            {list.sources.map((source) => {
              const manual = source.kind === 'manual'
              const line = manual
                ? energyManualLine(source.readings, now, words, locale)
                : energySourceLine(source, now, words, locale)
              const path = manual
                ? ('/all/energy/readings' as const)
                : !list.canManage
                  ? null
                  : source.kind === 'homeAssistant'
                    ? ('/all/energy/connect' as const)
                    : source.kind === 'homeWizard'
                      ? ('/all/energy/homewizard' as const)
                      : null
              const press = path
                ? () => open(path)
                : list.canManage && source.kind === 'enelogic'
                  ? openEnelogic
                  : undefined
              return (
                <InsetRow
                  key={source._id}
                  testID={`energy-source-row-${source.kind}`}
                  title={source.label}
                  subtitle={line.text}
                  subtitleTone={line.problem ? 'danger' : 'muted'}
                  chevron={press !== undefined}
                  onPress={press}
                />
              )
            })}
          </InsetList>
        )}
        {homeWizard ? (
          <Text style={[TYPE.footnote, styles.note, { color: tokens.muted }]}>
            {words.homeWizard.sourceNote}
          </Text>
        ) : null}
      </View>

      {list.meters.length > 0 ? (
        <View style={styles.section}>
          <SectionLabel>{copy.metersHeading}</SectionLabel>
          <InsetList testID="energy-meters">
            {list.meters.map((meter) => {
              const name = energyChannelName(meter, words)
              return (
                <InsetRow
                  key={meter._id}
                  testID={`energy-meter-${meter._id}`}
                  title={name}
                  subtitle={
                    meter.last
                      ? fmt(copy.meterLast, {
                          value: number(meter.last.value),
                          unit: energyUnitName(meter.unit, words),
                          date: dateOf(meter.last.at),
                        })
                      : copy.meterNone
                  }
                  trailing={
                    <MenuView
                      testID={`energy-meter-menu-${meter._id}`}
                      title={name}
                      shouldOpenOnLongPress={false}
                      onOpenMenu={() => haptics.menuOpened()}
                      actions={[{ id: 'swap', title: copy.swapAction }]}
                      onPressAction={({ nativeEvent }) => {
                        if (nativeEvent.event !== 'swap') return
                        setSwapped(false)
                        setSwapping(meter._id)
                      }}
                    >
                      <View
                        accessible
                        accessibilityRole="button"
                        accessibilityLabel={fmt(t.common.rowActions, {
                          item: name,
                        })}
                        style={styles.more}
                      >
                        <UI_ICONS.Ellipsis size={20} color={tokens.muted} />
                      </View>
                    </MenuView>
                  }
                />
              )
            })}
          </InsetList>
          {swapped ? (
            <Text
              accessibilityLiveRegion="polite"
              style={[TYPE.footnote, styles.note, { color: tokens.ink }]}
            >
              {copy.swapDone}
            </Text>
          ) : null}
        </View>
      ) : null}

      {list.replaced.length > 0 ? (
        <View style={styles.section}>
          <SectionLabel>{copy.replacedHeading}</SectionLabel>
          <InsetList testID="energy-replaced">
            {list.replaced.map((meter) => (
              <InsetRow
                key={meter._id}
                testID={`energy-replaced-${meter._id}`}
                title={fmt(copy.replacedName, {
                  channel: energyChannelName(meter, words),
                })}
                subtitle={fmt(
                  plural(locale, meter.readingCount, copy.replacedLine),
                  { date: dateOf(meter.retiredAt) },
                )}
              />
            ))}
          </InsetList>
          <Text style={[TYPE.footnote, styles.note, { color: tokens.muted }]}>
            {copy.replacedNote}
          </Text>
        </View>
      ) : null}

      {swapping ? (
        <EnergySwapMeterSheet
          meters={list.meters}
          pickedId={swapping}
          onClose={() => setSwapping(null)}
          onDone={() => {
            setSwapping(null)
            setSwapped(true)
          }}
        />
      ) : null}

      <View style={styles.section}>
        <SectionLabel>{copy.channelsHeading}</SectionLabel>
        {rows.length === 0 ? (
          <Text style={[TYPE.subhead, styles.note, { color: tokens.muted }]}>
            {copy.channelsNone}
          </Text>
        ) : (
          <InsetList testID="energy-channels">
            {rows.map((row) => {
              const source = label.get(row.sourceId) ?? ''
              const from = row.detail ? `${source} · ${row.detail}` : source
              return (
                <InsetRow
                  key={row.key}
                  testID={`energy-channel-${row.key}`}
                  title={row.name}
                  // Under the name, not beside it, so neither is squeezed at a
                  // large text size.
                  subtitle={
                    row.stale ? fmt(copy.channelStaleSub, { source: from }) : from
                  }
                  subtitleTone={row.stale ? 'danger' : 'muted'}
                >
                  {row.asset ? (
                    <AssetPicker
                      // The sensor tells two channels of one kind apart.
                      name={row.detail ?? row.name}
                      asset={row.asset}
                    />
                  ) : null}
                </InsetRow>
              )
            })}
          </InsetList>
        )}
        <Text style={[TYPE.footnote, styles.note, { color: tokens.muted }]}>
          {copy.channelsNote}
        </Text>
      </View>

      <View style={styles.section}>
        <SectionLabel>{copy.addHeading}</SectionLabel>
        <InsetList testID="energy-add-source">
          {homeAssistant ? null : (
            <InsetRow
              key="homeAssistant"
              testID="energy-add-home-assistant"
              title={words.connect.title}
              subtitle={
                list.canManage ? copy.addHomeAssistantSub : copy.adminsConnect
              }
              chevron={list.canManage}
              onPress={
                list.canManage ? () => open('/all/energy/connect') : undefined
              }
            />
          )}
          <InsetRow
            key="manual"
            testID="energy-add-manual"
            title={words.readings.title}
            subtitle={copy.addManualSub}
            chevron
            onPress={() => open('/all/energy/readings')}
          />
          {enelogic ? null : (
            <InsetRow
              key="enelogic"
              testID="energy-add-enelogic"
              title={copy.enelogic}
              subtitle={
                list.canManage
                  ? words.enelogic.onTheWeb
                  : copy.adminsConnectEnelogic
              }
              chevron={list.canManage}
              onPress={list.canManage ? openEnelogic : undefined}
            />
          )}
          {homeWizard ? null : (
            <InsetRow
              key="homeWizard"
              testID="energy-add-homewizard"
              title={copy.homeWizard}
              subtitle={
                list.canManage
                  ? copy.addHomeWizardSub
                  : copy.adminsPairHomeWizard
              }
              chevron={list.canManage}
              onPress={
                list.canManage ? () => open('/all/energy/homewizard') : undefined
              }
            />
          )}
        </InsetList>
      </View>

      <View style={styles.section}>
        <SectionLabel>{words.address.title}</SectionLabel>
        <InsetList testID="energy-address">
          <InsetRow
            key="address"
            testID="energy-address-row"
            title={list.siteName}
            subtitle={words.address.rowSub}
            chevron
            onPress={() => open('/all/energy/address')}
          />
        </InsetList>
      </View>
    </>
  )
}

/**
 * Which panels or battery a channel measures, when the site has more than one
 * of its kind (APP-1011). The same menu as the sensor of a channel when
 * connecting Home Assistant; picking saves.
 */
function AssetPicker({
  name,
  asset,
}: {
  name: string
  asset: NonNullable<
    EnergyChannelRow<Id<'energyChannels'>, Id<'energyAssets'>>['asset']
  >
}) {
  const tokens = useTokens('home')
  const { t } = useI18n()
  const { group } = useGroup()
  const copy = t.energy.sources
  const save = useMutation(api.energySources.setChannelAsset)
  const [problem, setProblem] = useState<string | null>(null)
  const chosen = asset.options.find((each) => each._id === asset.assetId)
  const value = chosen?.name ?? copy.assetNone
  const title = fmt(copy.pickAsset, { name })

  const pick = async (id: string) => {
    const assetId = asset.options.find((each) => each._id === id)?._id
    if (!assetId || assetId === asset.assetId) return
    setProblem(null)
    try {
      await save({
        groupSlug: group.slug,
        channelId: asset.channelId,
        assetId,
      })
      haptics.itemSaved()
    } catch (caught) {
      haptics.actionFailed()
      const code = readEnergyRefusal(caught)
      setProblem(code ? t.energy.refusals[code] : t.common.errors.didNotWork)
    }
  }

  return (
    <>
      <MenuView
        testID={`energy-channel-asset-${asset.channelId}`}
        title={title}
        shouldOpenOnLongPress={false}
        onOpenMenu={() => haptics.menuOpened()}
        actions={asset.options.map((each) => ({
          id: each._id,
          title: each.name,
          state: each._id === asset.assetId ? ('on' as const) : ('off' as const),
        }))}
        onPressAction={({ nativeEvent }) => void pick(nativeEvent.event)}
      >
        <View
          accessible
          accessibilityRole="button"
          accessibilityLabel={`${copy.asset}, ${value}`}
          accessibilityHint={title}
          style={styles.asset}
        >
          <Text style={[TYPE.subhead, styles.flex, { color: tokens.ink }]}>
            {copy.asset}
          </Text>
          <Text style={[TYPE.subhead, { color: tokens.muted }]}>{value}</Text>
          <UI_ICONS.ChevronsUpDown size={14} color={tokens.muted} />
        </View>
      </MenuView>
      {problem ? (
        <Text
          accessibilityLiveRegion="polite"
          style={[TYPE.footnote, { color: tokens.danger }]}
        >
          {problem}
        </Text>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE[4], gap: SPACE[5] },
  section: { gap: SPACE[2] },
  note: { paddingHorizontal: 4 },
  asset: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[1],
    minHeight: 44,
  },
  flex: { flex: 1 },
  more: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
})
