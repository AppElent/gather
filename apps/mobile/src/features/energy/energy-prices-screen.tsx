/**
 * Prices per hour, today and tomorrow (APP-493, designs/energy section 3):
 * the hours, the cheapest three, what makes up the price now, and where it
 * comes from.
 */

import { addDays } from '@gather/core/civil-date'
import { amsterdamDayOf } from '@gather/core/energy'
import {
  type EnergyPriceBuildUp,
  type EnergyPriceView,
  energyNegativeCards,
  energyPriceSourceName,
  energyPriceStateLine,
  energyPriceValues,
  energyTomorrowLine,
  type PriceBasis,
  type PriceMenu,
  priceDisplay,
  priceHeading,
} from '@gather/core/energy-present'
import { Stack, useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { Segmented } from '../../components/Segmented'
import { api } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { moduleHref } from '../../modules/moduleDestination'
import {
  PREFERENCE_KEYS,
  readPreference,
  writePreference,
} from '../../prefs/localPreference'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SPACE, TABULAR, TYPE, useTokens } from '../../theme/tokens'
import { Card } from '../../ui/card'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { MenuView } from '../../ui/menu'
import { moduleTile } from '../../ui/module-tile'
import { washScreenOptions } from '../../ui/screen-header'
import { WashHeader } from '../../ui/wash-header'
import { EnergyChartHead } from './components/energy-chart-head'
import { useEnergyChartSelection } from './components/energy-chart-selection'
import { EnergyChartLegend } from './components/energy-mirror-chart'
import { EnergyPriceBars } from './components/energy-price-bars'
import { useEnergyMinute } from './use-energy-minute'

export function EnergyPricesScreen() {
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const words = t.energy
  const copy = words.prices
  const now = useEnergyMinute()
  const view = useQuery(api.energyPrices.view, {
    groupSlug: group.slug,
    day: amsterdamDayOf(now),
  })
  const selection = useEnergyChartSelection()
  const tile = moduleTile('energy')
  const header = washScreenOptions(copy.title)
  // Android does not inset the scroll view under a transparent native bar.
  const options = Platform.OS === 'android'
    ? {
        ...header,
        headerTransparent: false,
        headerStyle: { backgroundColor: tile ? tokens.tintOf(tile.group).wash : tokens.ground },
      }
    : header
  const [saved, setSaved] = useState(() =>
    readPreference(PREFERENCE_KEYS.priceBasis),
  )
  function choose(basis: PriceBasis) {
    selection.clear()
    haptics.selectionChanged()
    setSaved(basis)
    writePreference(PREFERENCE_KEYS.priceBasis, basis)
  }

  return (
    <>
      <Stack.Screen options={options} />
      <ScrollView
        {...selection.beside}
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        {tile && view ? (
          <WashHeader
            group={tile.group}
            glyph={tile.glyph}
            summary={{
              count: priceHeading(view.today, now, saved, words, locale),
              sub: fmt(copy.source, {
                site: view.siteName,
                source: energyPriceSourceName(view, words),
              }),
            }}
          />
        ) : null}
        <View style={styles.content}>
          {view === undefined ? (
            <LoadingSkeleton rows={4} label={t.actions.loading} />
          ) : view === null ? (
            <Text style={[TYPE.body, { color: tokens.muted }]}>
              {words.empty.summary}
            </Text>
          ) : (
            <Prices
              view={view}
              now={now}
              saved={saved}
              choose={choose}
              selection={selection}
            />
          )}
        </View>
      </ScrollView>
    </>
  )
}

function Prices({
  view,
  now,
  selection,
  saved,
  choose,
}: {
  view: EnergyPriceView
  now: number
  selection: ReturnType<typeof useEnergyChartSelection>
  saved: string | null
  choose: (basis: PriceBasis) => void
}) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const router = useRouter()
  const words = t.energy
  const copy = words.prices
  // The cheapest-hours push opens on the day it is about (APP-499).
  const { day } = useLocalSearchParams<{ day?: string }>()
  const [tab, setTab] = useState<'today' | 'tomorrow'>(() =>
    day === addDays(amsterdamDayOf(now), 1) ? 'tomorrow' : 'today',
  )
  const prices = tab === 'today' ? view.today : view.tomorrow
  const display = prices
    ? priceDisplay(
        view,
        prices,
        tab === 'today' ? now : null,
        saved,
        words,
        locale,
      )
    : null
  const chartSelection = selection.of('prices')
  const chart = display?.chart
  const state = energyPriceStateLine(view, now, words, locale)

  return (
    <>
      <Segmented<'today' | 'tomorrow'>
        options={[
          { value: 'today', label: copy.today },
          { value: 'tomorrow', label: copy.tomorrow },
        ]}
        value={tab}
        onChange={(next) => {
          selection.clear()
          setTab(next)
        }}
      />
      {prices && display && chart ? (
        <>
          <View style={[styles.card, { backgroundColor: tokens.surface }]}>
            <EnergyChartHead selection={chartSelection}>
              <View style={styles.header}>
                <Text
                  accessibilityRole="header"
                  style={[TYPE.bodyStrong, styles.caption, { color: tokens.ink }]}
                >
                  {display.caption}
                </Text>
                {display.menu && (
                  <BasisMenu menu={display.menu} choose={choose} />
                )}
              </View>
            </EnergyChartHead>
            <View style={styles.plot}>
              <View
                accessibilityElementsHidden
                importantForAccessibility="no-hide-descendants"
              >
                {chart.scale.map((tick) => (
                  <Text
                    key={tick}
                    style={[
                      TYPE.footnote,
                      TABULAR,
                      { height: 75, color: tokens.muted },
                    ]}
                  >
                    {tick}
                  </Text>
                ))}
              </View>
              <View style={styles.flex}>
                <EnergyPriceBars
                  testID="energy-prices-chart"
                  bars={chart.bars}
                  ticks={chart.ticks}
                  values={energyPriceValues(
                    display.prices,
                    tab === 'today' ? now : null,
                    words,
                    locale,
                  )}
                  selection={chartSelection}
                  height={150}
                  highlight
                  label={chart.sentence}
                />
              </View>
            </View>
            <EnergyChartLegend
              items={chart.legend.map((item) => ({
                label: item.label,
                kind: item.swatch === 'ink' ? 'fill' : 'outline',
                colour: tokens.ink,
              }))}
            />
            <Text style={[TYPE.subhead, { color: tokens.ink }]}>
              {chart.sentence}
            </Text>
          </View>
          {display.note ? (
            <Text style={[TYPE.footnote, styles.note, { color: tokens.muted }]}>
              {display.note}
            </Text>
          ) : null}
          <InsetList testID="energy-prices-facts">
            {chart.facts.map((fact) => (
              <InsetRow
                key={fact.label}
                title={fact.label}
                trailing={
                  <Text style={[TYPE.bodyStrong, TABULAR, { color: tokens.ink }]}>
                    {fact.value}
                  </Text>
                }
              />
            ))}
          </InsetList>
          {energyNegativeCards(prices, words, locale).map((card) => (
            <Card key={card.key} style={styles.text}>
              <Text style={[TYPE.bodyStrong, { color: tokens.ink }]}>
                {card.title}
              </Text>
              <Text style={[TYPE.subhead, { color: tokens.ink }]}>
                {card.body}
              </Text>
            </Card>
          ))}
        </>
      ) : (
        <Card style={styles.text}>
          <Text style={[TYPE.bodyStrong, { color: tokens.ink }]}>
            {tab === 'today' ? copy.todayNone : energyTomorrowLine(now, words)}
          </Text>
          {state.problem ? (
            <Text style={[TYPE.subhead, { color: tokens.danger }]}>
              {state.text}
            </Text>
          ) : null}
        </Card>
      )}

      {display?.buildUp && <BuildUp buildUp={display.buildUp} />}
      {display && (
        <Text style={[TYPE.footnote, styles.note, { color: tokens.muted }]}>
          {display.foot}
        </Text>
      )}

      <InsetList>
        <InsetRow
          testID="energy-prices-source"
          title={copy.sourceRow}
          subtitle={state.text}
          subtitleTone={state.problem ? 'danger' : 'muted'}
          chevron
          onPress={() => router.push(moduleHref('/all/energy/price-source'))}
        />
      </InsetList>
    </>
  )
}

function BasisMenu({
  menu,
  choose,
}: {
  menu: PriceMenu
  choose: (basis: PriceBasis) => void
}) {
  const tokens = useTokens()
  return (
    <MenuView
      testID="energy-price-basis"
      title={menu.title}
      onOpenMenu={() => haptics.menuOpened()}
      actions={menu.choices.map((choice) => {
        const action = {
          id: choice.id,
          title: choice.label,
          state: choice.checked ? ('on' as const) : ('off' as const),
          attributes: { disabled: choice.disabled },
        }
        if (!choice.disabled) return action
        // iOS truncates the reason when it shares a row with the long label.
        return Platform.OS === 'ios'
          ? { title: choice.detail, displayInline: true, subactions: [action] }
          : { ...action, title: `${choice.label} — ${choice.detail}` }
      })}
      onPressAction={({ nativeEvent }) => {
        const choice = menu.choices.find(
          (item) => item.id === nativeEvent.event,
        )
        if (choice && !choice.disabled) choose(choice.id)
      }}
    >
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={`${menu.title} ${menu.label}`}
        style={[styles.pill, { backgroundColor: tokens.surface2 }]}
      >
        <Text style={[TYPE.subhead, { color: tokens.ink, flexShrink: 1 }]}>
          {menu.pill}
        </Text>
        <UI_ICONS.ChevronsUpDown size={14} color={tokens.ink} />
      </View>
    </MenuView>
  )
}

/** The four parts of the price now, as one bar and as rows. */
function BuildUp({ buildUp }: { buildUp: EnergyPriceBuildUp }) {
  const tokens = useTokens('home')
  const colour = {
    market: tokens.ink,
    markup: tokens.muted,
    tax: tokens.hairStrong,
    vat: tokens.surface2,
  }
  return (
    <View
      testID="energy-price-build-up"
      style={[styles.card, { backgroundColor: tokens.surface }]}
    >
      <Text
        accessibilityRole="header"
        style={[TYPE.bodyStrong, { color: tokens.ink }]}
      >
        {buildUp.title}
      </Text>
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={buildUp.label}
        style={styles.stack}
      >
        {buildUp.parts.map((part) =>
          part.share > 0 ? (
            <View
              key={part.key}
              style={{
                flex: part.share,
                opacity: part.excluded ? 0.3 : 1,
                backgroundColor: colour[part.key],
              }}
            />
          ) : null,
        )}
      </View>
      {buildUp.parts.map((part) => (
        <View
          key={part.key}
          accessible
          accessibilityLabel={`${part.label}, ${part.value}`}
          style={styles.part}
        >
          <View
            style={[styles.swatch, { backgroundColor: colour[part.key] }]}
          />
          <Text
            style={[
              TYPE.subhead,
              styles.flex,
              { color: tokens.ink },
              part.excluded && styles.excluded,
            ]}
          >
            {part.label}
          </Text>
          <Text
            style={[
              TYPE.subhead,
              TABULAR,
              { color: tokens.ink },
              part.excluded && styles.excluded,
            ]}
          >
            {part.value}
          </Text>
        </View>
      ))}
      {buildUp.note && (
        <Text style={[TYPE.footnote, { color: tokens.muted }]}>
          {buildUp.note}
        </Text>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  excluded: { textDecorationLine: 'line-through' },
  header: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: SPACE[2],
  },
  caption: { flexGrow: 1, flexBasis: 130 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE[3],
    gap: SPACE[1],
  },
  plot: { flexDirection: 'row', gap: SPACE[2] },
  content: { paddingHorizontal: SPACE[4], gap: SPACE[4] },
  card: {
    borderRadius: RADIUS.card,
    paddingHorizontal: SPACE[4],
    paddingVertical: 14,
    gap: SPACE[2],
  },
  text: { gap: SPACE[1], paddingVertical: 14 },
  note: { paddingHorizontal: 4 },
  stack: {
    flexDirection: 'row',
    height: 14,
    gap: 2,
    borderRadius: 7,
    overflow: 'hidden',
  },
  part: { flexDirection: 'row', alignItems: 'center', gap: SPACE[2] },
  swatch: { width: 10, height: 10, borderRadius: 3 },
  flex: { flex: 1 },
})
