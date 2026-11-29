/**
 * Replacing typed meters (APP-721, `designs/energy/followups_final.md`
 * E721-Form): which counters, the day, and per counter the old meter's last
 * reading (optional) and the new meter's first one, which may be lower. The
 * off-peak and normal counters start switched on together: they are one
 * meter. The server checks the same and answers in words
 * (`t.energy.refusals`).
 */
import {
  amsterdamIsoDate,
  localIsoDate,
  localMidnight,
} from '@gather/core/civil-date'
import {
  amsterdamDayOf,
  checkEnergyReading,
  type EnergyReadingProblem,
  energySwapDefault,
  parseMeterReading,
} from '@gather/core/energy'
import {
  energyChannelName,
  energyUnitName,
  formatEnergyDate,
  formatEnergyNumber,
} from '@gather/core/energy-present'
import { readEnergyRefusal } from '@gather/core/refusals'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useState } from 'react'
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native'

import { DateTimeChip, DateTimeWheel } from '../../components/DateTimeField'
import { NativeSheet } from '../../components/NativeSheet'
import { api, type Id } from '../../convex/api'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { SectionLabel } from '../../ui/section-label'
import { EnergyNumberRow } from './components/energy-number-row'
import { decimalsOf } from './energy-number-text'

type Meter = NonNullable<
  FunctionReturnType<typeof api.energySources.list>
>['meters'][number]

export function EnergySwapMeterSheet({
  meters,
  pickedId,
  onClose,
  onDone,
}: {
  meters: readonly Meter[]
  pickedId: Id<'energyChannels'>
  onClose: () => void
  onDone: () => void
}) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const { group } = useGroup()
  const words = t.energy
  const copy = words.sources
  const swap = useMutation(api.energyReadings.swapMeter)
  const today = amsterdamIsoDate()
  const [picked, setPicked] = useState<readonly string[]>(() =>
    energySwapDefault(meters, pickedId),
  )
  const [day, setDay] = useState(today)
  const [picking, setPicking] = useState(false)
  const [last, setLast] = useState<Record<string, string>>({})
  const [first, setFirst] = useState<Record<string, string>>({})
  const [checked, setChecked] = useState(false)
  const [saving, setSaving] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const chosen = meters.filter((each) => picked.includes(each._id))

  const number = (value: number) =>
    formatEnergyNumber(value, locale, decimalsOf(value))
  const dateOf = (at: number) =>
    formatEnergyDate(amsterdamDayOf(at), locale, 'dayMonth')
  const sentence = (code: EnergyReadingProblem, meter: Meter) =>
    code === 'lowerThanPrevious' && meter.last
      ? fmt(words.readings.lower, { value: number(meter.last.value) })
      : code === 'negative'
        ? words.readings.negative
        : words.readings.notANumber

  const lastProblem = (meter: Meter): string | null => {
    if (meter.last && amsterdamDayOf(meter.last.at) > day) {
      return words.refusals.swapBeforeReading
    }
    const text = last[meter._id] ?? ''
    if (!text.trim()) return null
    const previous =
      meter.last && amsterdamDayOf(meter.last.at) < day
        ? meter.last.value
        : undefined
    const code = checkEnergyReading(parseMeterReading(text), { previous })
    return code ? sentence(code, meter) : null
  }
  const firstProblem = (meter: Meter): string | null => {
    const text = first[meter._id] ?? ''
    if (!text.trim()) return copy.swapNewNeeded
    const code = checkEnergyReading(parseMeterReading(text))
    return code ? sentence(code, meter) : null
  }

  const submit = async () => {
    setChecked(true)
    if (chosen.length === 0) {
      haptics.actionFailed()
      setProblem(words.refusals.pickChannel)
      return
    }
    if (chosen.some((meter) => lastProblem(meter) || firstProblem(meter))) {
      haptics.actionFailed()
      setProblem(null)
      return
    }
    setSaving(true)
    setProblem(null)
    try {
      await swap({
        groupSlug: group.slug,
        day,
        meters: chosen.map((meter) => {
          const lastValue = parseMeterReading(last[meter._id] ?? '')
          return {
            channelId: meter._id,
            ...(lastValue === null ? {} : { lastValue }),
            firstValue: parseMeterReading(first[meter._id] ?? '') as number,
          }
        }),
      })
      haptics.itemSaved()
      onDone()
    } catch (caught) {
      haptics.actionFailed()
      const code = readEnergyRefusal(caught)
      setProblem(code ? words.refusals[code] : t.common.errors.didNotWork)
      setSaving(false)
    }
  }

  return (
    <NativeSheet
      title={copy.swapTitle}
      onClose={onClose}
      maxHeight={0.9}
      fill
      confirm={{
        label: copy.swapConfirm,
        group: 'home',
        busy: saving,
        testID: 'energy-swap-confirm',
        onPress: () => void submit(),
      }}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.content}
      >
        <View style={styles.section}>
          <SectionLabel>{copy.swapChannels}</SectionLabel>
          <InsetList>
            {meters.map((meter) => {
              const name = energyChannelName(meter, words)
              return (
                <InsetRow
                  key={meter._id}
                  title={name}
                  trailing={
                    <Switch
                      testID={`energy-swap-pick-${meter._id}`}
                      value={picked.includes(meter._id)}
                      accessibilityLabel={name}
                      onValueChange={(on) => {
                        haptics.selectionChanged()
                        setPicked((current) =>
                          on
                            ? [...current, meter._id]
                            : current.filter((each) => each !== meter._id),
                        )
                      }}
                      trackColor={{ false: tokens.surface2 }}
                    />
                  }
                />
              )
            })}
          </InsetList>
          <Text style={[TYPE.footnote, styles.hint, { color: tokens.muted }]}>
            {copy.swapChannelsHint}
          </Text>
        </View>

        <View style={styles.section}>
          <InsetList>
            <InsetRow
              title={copy.swapDate}
              trailing={
                <DateTimeChip
                  mode="date"
                  value={localMidnight(day)}
                  open={picking}
                  onPress={() => setPicking((open) => !open)}
                  accessibilityLabel={copy.swapDate}
                  testID="energy-swap-date"
                />
              }
            />
          </InsetList>
          {picking ? (
            <DateTimeWheel
              mode="date"
              value={localMidnight(day)}
              maximumDate={localMidnight(today)}
              onClose={() => setPicking(false)}
              onChange={(next) => {
                // Never after today: a meter is not replaced in the future.
                const date = localIsoDate(next)
                if (date <= today) setDay(date)
                else setDay(today)
              }}
            />
          ) : null}
        </View>

        {chosen.map((meter) => {
          const channel = energyChannelName(meter, words)
          const unit = energyUnitName(meter.unit, words)
          return (
            <View key={meter._id} style={styles.section}>
              <InsetList>
                <EnergyNumberRow
                  testID={`energy-swap-last-${meter._id}`}
                  label={fmt(copy.swapOld, { channel })}
                  sub={
                    meter.last
                      ? fmt(copy.swapOldHint, {
                          value: number(meter.last.value),
                          unit,
                          date: dateOf(meter.last.at),
                        })
                      : copy.swapOldHintNone
                  }
                  unit={unit}
                  value={last[meter._id] ?? ''}
                  onChangeText={(text) =>
                    setLast((current) => ({ ...current, [meter._id]: text }))
                  }
                  problem={checked ? lastProblem(meter) : null}
                />
                <EnergyNumberRow
                  testID={`energy-swap-first-${meter._id}`}
                  label={fmt(copy.swapNew, { channel })}
                  sub={copy.swapNewHint}
                  unit={unit}
                  value={first[meter._id] ?? ''}
                  onChangeText={(text) =>
                    setFirst((current) => ({ ...current, [meter._id]: text }))
                  }
                  problem={checked ? firstProblem(meter) : null}
                />
              </InsetList>
            </View>
          )
        })}

        {problem ? (
          <Text
            accessibilityRole="alert"
            testID="energy-swap-problem"
            style={[TYPE.subhead, { color: tokens.danger }]}
          >
            {problem}
          </Text>
        ) : null}
      </ScrollView>
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  content: { padding: SPACE[4], gap: SPACE[5] },
  section: { gap: SPACE[2] },
  hint: { paddingHorizontal: 4 },
})
