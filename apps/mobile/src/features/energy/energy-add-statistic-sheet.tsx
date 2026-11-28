/**
 * Adding a Home Assistant statistic its Energy dashboard does not list
 * (APP-720, `designs/energy/followups_final.md` E720-Toevoegen): what it
 * measures, the tariff for the grid, and the statistic, found by searching.
 * One already listed, or of another unit, shows greyed out with the reason.
 */
import { MenuView } from '@expo/ui/community/menu'
import {
  ENERGY_CHANNEL_ORDER,
  type EnergyChannelKind,
  type EnergyTariff,
  energyKindHasTariffs,
  haAddChoices,
  haAddMixes,
} from '@gather/core/energy'
import { energyChannelName } from '@gather/core/energy-present'
import type { FunctionReturnType } from 'convex/server'
import { useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'

import { NativeSheet } from '../../components/NativeSheet'
import { SearchField } from '../../components/SearchField'
import { Segmented } from '../../components/Segmented'
import type { api } from '../../convex/api'
import { haptics } from '../../feedback/haptics'
import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SIZE, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { InsetListItem, useInsetSeparator } from '../../ui/inset-list'
import { radioProps } from '../../ui/radio-props'

type Tested = FunctionReturnType<typeof api.energyHomeAssistant.test>
type Statistic = Tested['statistics'][number]
type TariffChoice = 'total' | EnergyTariff

export type AddedChannel = {
  kind: EnergyChannelKind
  tariff?: EnergyTariff
  statisticId: string
}

export function EnergyAddStatisticSheet({
  tested,
  onAdd,
  onClose,
}: {
  tested: Tested
  onAdd: (channel: AddedChannel) => void
  onClose: () => void
}) {
  const tokens = useTokens('home')
  const { t } = useI18n()
  const words = t.energy
  const copy = words.connect
  const [kind, setKind] = useState<EnergyChannelKind>('gridImport')
  const [tariff, setTariff] = useState<TariffChoice>('total')
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const channel = {
    kind,
    ...(tariff !== 'total' && energyKindHasTariffs(kind) ? { tariff } : {}),
  }
  const choices = haAddChoices(tested.statistics, channel, tested.proposals, query)
  const mixed = haAddMixes(channel, tested.proposals)
  const pickable = choices.some(
    (each) => each.statistic.id === picked && each.problem === null,
  )
  const kindName = energyChannelName({ kind }, words)

  return (
    <NativeSheet
      title={copy.addTitle}
      onClose={onClose}
      maxHeight={0.9}
      fill
      confirm={{
        label: copy.addConfirm,
        group: 'home',
        disabled: !pickable || mixed,
        testID: 'energy-add-confirm',
        onPress: () => {
          if (!picked || !pickable || mixed) {
            haptics.actionFailed()
            return
          }
          haptics.itemSaved()
          onAdd({ ...channel, statisticId: picked })
        },
      }}
    >
      <View style={styles.fields}>
        <MenuView
          testID="energy-add-kind"
          title={copy.addKind}
          shouldOpenOnLongPress={false}
          onOpenMenu={() => haptics.menuOpened()}
          actions={ENERGY_CHANNEL_ORDER.map((each) => ({
            id: each,
            title: energyChannelName({ kind: each }, words),
            state: each === kind ? ('on' as const) : ('off' as const),
          }))}
          onPressAction={({ nativeEvent }) => {
            haptics.selectionChanged()
            setKind(nativeEvent.event as EnergyChannelKind)
            setPicked(null)
          }}
        >
          <View
            accessible
            accessibilityRole="button"
            accessibilityLabel={`${copy.addKind}, ${kindName}`}
            style={[styles.kind, { backgroundColor: tokens.ground }]}
          >
            <Text style={[TYPE.body, styles.flex, { color: tokens.muted }]}>
              {copy.addKind}
            </Text>
            <Text style={[TYPE.body, { color: tokens.ink }]}>{kindName}</Text>
            <UI_ICONS.ChevronsUpDown size={14} color={tokens.muted} />
          </View>
        </MenuView>
        {energyKindHasTariffs(kind) ? (
          <Segmented<TariffChoice>
            options={[
              { value: 'total', label: copy.tariffTotal },
              { value: 't1', label: copy.tariffT1 },
              { value: 't2', label: copy.tariffT2 },
            ]}
            value={tariff}
            onChange={setTariff}
          />
        ) : null}
        {mixed ? (
          <Text
            accessibilityRole="alert"
            style={[TYPE.footnote, { color: tokens.danger }]}
          >
            {words.refusals.channelsMixed}
          </Text>
        ) : null}
        <SearchField
          value={query}
          onChangeText={setQuery}
          placeholder={copy.addSearch}
          tone="inset"
          clearAccessibilityLabel={t.search.clear}
          testID="energy-add-search"
        />
      </View>
      <FlatList
        data={choices}
        keyExtractor={(each) => each.statistic.id}
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        style={styles.list}
        contentContainerStyle={styles.content}
        ListEmptyComponent={
          <Text
            accessibilityLiveRegion="polite"
            style={[TYPE.subhead, styles.empty, { color: tokens.muted }]}
          >
            {query.trim()
              ? fmt(copy.addNoMatches, { query: query.trim() })
              : copy.addNone}
          </Text>
        }
        renderItem={({ item, index }) => (
          <InsetListItem index={index} count={choices.length}>
            <StatisticRow
              statistic={item.statistic}
              problem={item.problem}
              selected={item.statistic.id === picked}
              onPress={() => {
                haptics.selectionChanged()
                setPicked(item.statistic.id)
              }}
            />
          </InsetListItem>
        )}
      />
    </NativeSheet>
  )
}

function StatisticRow({
  statistic,
  problem,
  selected,
  onPress,
}: {
  statistic: Statistic
  problem: 'used' | 'unit' | null
  selected: boolean
  onPress: () => void
}) {
  const tokens = useTokens('home')
  const { t } = useI18n()
  const copy = t.energy.connect
  const separator = useInsetSeparator()
  const reason =
    problem === 'used' ? copy.addUsed : problem === 'unit' ? copy.addUnit : null
  const named = statistic.name && statistic.name !== statistic.id
  return (
    <Pressable
      testID={`energy-add-statistic-${statistic.id}`}
      {...radioProps(selected, t.a11y.radioButton)}
      accessibilityLabel={[statistic.id, named ? statistic.name : null, reason]
        .filter(Boolean)
        .join(', ')}
      disabled={problem !== null}
      android_ripple={{ color: tokens.surface2 }}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        problem !== null && styles.unavailable,
        pressed && { backgroundColor: tokens.surface2 },
      ]}
    >
      <View style={[styles.rowContent, separator]}>
        <View style={styles.text}>
          <Text style={[TYPE.body, { color: tokens.ink }]} numberOfLines={1}>
            {statistic.id}
          </Text>
          {named ? (
            <Text
              style={[TYPE.footnote, { color: tokens.muted }]}
              numberOfLines={1}
            >
              {statistic.name}
            </Text>
          ) : null}
        </View>
        {reason ? (
          <Text style={[TYPE.footnote, { color: tokens.muted }]}>{reason}</Text>
        ) : selected ? (
          <UI_ICONS.Check size={20} color={tokens.ink} />
        ) : null}
      </View>
    </Pressable>
  )
}

const styles = StyleSheet.create({
  fields: { gap: SPACE[3] },
  kind: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[2],
    minHeight: SIZE.rowMin,
    paddingHorizontal: SPACE[4],
    borderRadius: RADIUS.card,
    borderCurve: 'continuous',
  },
  flex: { flex: 1 },
  list: {
    flex: 1,
    marginTop: SPACE[3],
    marginHorizontal: -SPACE[4],
    marginBottom: -20,
  },
  content: { paddingBottom: SPACE[6] },
  row: { paddingLeft: SPACE[4] },
  unavailable: { opacity: 0.5 },
  rowContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[3],
    minHeight: SIZE.rowMin,
    paddingRight: SPACE[4],
  },
  text: { flex: 1, paddingVertical: SPACE[2] },
  empty: { textAlign: 'center', paddingVertical: SPACE[4] },
})
