/**
 * Pair HomeWizard (APP-498, designs/energy/followups_final E27), for admins
 * on the home network: the meters this phone finds, one switch each, then
 * per meter "press the button" with the time left. Pairing stores each
 * meter's token and certificate; after that every Member's phone reads them
 * when the app is open at home (`homewizard-reader`).
 */
import { homeWizardProduct } from '@gather/core/energy'
import { readEnergyRefusal } from '@gather/core/refusals'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Stack, useRouter } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import {
  type HomeWizardFound,
  type HomeWizardLocal,
  homeWizardLocal,
} from '../../../../modules/homewizard-local'
import { LoadingSkeleton } from '../../../components/LoadingSkeleton'
import { api } from '../../../convex/api'
import { useQuery } from '../../../convex/queries'
import { confirmDestructive } from '../../../feedback/confirmDestructive'
import { haptics } from '../../../feedback/haptics'
import { useGroup } from '../../../group/GroupProvider'
import { fmt, useI18n } from '../../../i18n'
import { SPACE, TYPE, useTokens } from '../../../theme/tokens'
import { Button } from '../../../ui/button'
import { Card } from '../../../ui/card'
import { InsetList, InsetRow } from '../../../ui/inset-list'
import { moduleTile } from '../../../ui/module-tile'
import { washScreenOptions } from '../../../ui/screen-header'
import { SectionLabel } from '../../../ui/section-label'
import { WashHeader } from '../../../ui/wash-header'
import { HOMEWIZARD_PAIR_MS, type PairedMeter, pairHomeWizard } from './homewizard-client'

type SourceList = NonNullable<FunctionReturnType<typeof api.energySources.list>>
type Meter = HomeWizardFound & { known: boolean }
type Step =
  | { kind: 'searching' }
  | { kind: 'found'; meters: Meter[]; denied: boolean }
  | { kind: 'pairing'; meter: Meter; until: number }
  | { kind: 'saving' }

const SEARCH_MS = 4_000

export function EnergyHomeWizardScreen({
  native = homeWizardLocal,
}: {
  native?: HomeWizardLocal | null
}) {
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const { t } = useI18n()
  const { group } = useGroup()
  const words = t.energy
  const list = useQuery(api.energySources.list, { groupSlug: group.slug })
  const tile = moduleTile('energy')

  return (
    <>
      <Stack.Screen options={washScreenOptions(words.homeWizard.title)} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        {tile ? (
          <WashHeader
            group={tile.group}
            glyph={tile.glyph}
            summary={{
              count: words.homeWizard.title,
              sub: words.sources.addHomeWizardSub,
            }}
          />
        ) : null}
        <View style={styles.content}>
          {list === undefined ? (
            <LoadingSkeleton rows={3} label={t.actions.loading} />
          ) : list === null ? (
            <Text style={[TYPE.body, { color: tokens.muted }]}>
              {words.empty.summary}
            </Text>
          ) : !list.canManage ? (
            <Text style={[TYPE.body, { color: tokens.ink }]}>
              {words.sources.adminsPairHomeWizard}
            </Text>
          ) : !native ? (
            <Text style={[TYPE.body, { color: tokens.ink }]}>
              {words.homeWizard.notAvailable}
            </Text>
          ) : (
            <PairFlow native={native} groupSlug={group.slug} list={list} />
          )}
        </View>
      </ScrollView>
    </>
  )
}

function PairFlow({
  native,
  groupSlug,
  list,
}: {
  native: HomeWizardLocal
  groupSlug: string
  list: SourceList
}) {
  const tokens = useTokens('home')
  const { t } = useI18n()
  const router = useRouter()
  const copy = t.energy.homeWizard
  const pair = useMutation(api.energyHomeWizard.pair)
  const disconnect = useMutation(api.energySources.disconnect)
  const paired = useQuery(api.energyHomeWizard.localDevices, { groupSlug })
  const connected = list.sources.some(
    (each) => each.kind === 'homeWizard' && each.connected,
  )
  const [step, setStep] = useState<Step>({ kind: 'searching' })
  const [chosen, setChosen] = useState<Set<string>>(new Set())
  const [problem, setProblem] = useState<string | null>(null)
  const [now, setNow] = useState(Date.now)
  const stopped = useRef(false)
  const knownRef = useRef<Set<string>>(new Set())
  knownRef.current = new Set((paired ?? []).map((each) => each.serial))

  const search = useCallback(async () => {
    stopped.current = true
    setProblem(null)
    setStep({ kind: 'searching' })
    let found: HomeWizardFound[] = []
    let denied = false
    try {
      const result = await native.discover(SEARCH_MS)
      found = result.devices
      denied = result.denied
    } catch {
      denied = false
    }
    // Only local API v2 pairs with the button; older firmware is left out.
    const meters = found
      .filter(
        (each) => each.api === 'v2' && homeWizardProduct(each.productType) !== null,
      )
      .map((each) => ({ ...each, known: knownRef.current.has(each.serial) }))
    setChosen(
      new Set(meters.filter((each) => !each.known).map((each) => each.serial)),
    )
    setStep({ kind: 'found', meters, denied })
  }, [native])

  useEffect(() => {
    void search()
    return () => {
      stopped.current = true
    }
  }, [search])

  // The time left, while waiting for the button.
  useEffect(() => {
    if (step.kind !== 'pairing') return
    const timer = setInterval(() => setNow(Date.now()), 1_000)
    return () => clearInterval(timer)
  }, [step.kind])

  const refused = (caught: unknown) => {
    haptics.actionFailed()
    const code = readEnergyRefusal(caught)
    setProblem(code ? t.energy.refusals[code] : t.common.errors.didNotWork)
  }

  const runPair = async (meters: Meter[]) => {
    stopped.current = false
    setProblem(null)
    const done: (Meter & PairedMeter)[] = []
    let failed: string | null = null
    for (const meter of meters) {
      // One clock read, so the countdown starts at exactly the window.
      const started = Date.now()
      setNow(started)
      setStep({ kind: 'pairing', meter, until: started + HOMEWIZARD_PAIR_MS })
      const outcome = await pairHomeWizard(native, meter, {
        cancelled: () => stopped.current,
      })
      if (outcome.kind === 'cancelled') return
      if (outcome.kind !== 'paired') {
        failed = outcome.kind === 'timedOut' ? copy.timedOut : copy.unreachable
        break
      }
      done.push({ ...meter, ...outcome.meter })
    }
    // A meter that did not pair keeps the screen open with why; those that
    // did are saved and read as paired.
    const stay = () => {
      haptics.actionFailed()
      setProblem(failed)
      setChosen(new Set())
      setStep({
        kind: 'found',
        meters: step.kind === 'found' ? step.meters.map((each) => ({
          ...each,
          known: each.known || done.some((one) => one.serial === each.serial),
        })) : meters,
        denied: false,
      })
    }
    if (done.length === 0) {
      stay()
      return
    }
    setStep({ kind: 'saving' })
    try {
      await pair({
        groupSlug,
        devices: done.map((each) => ({
          serial: each.serial,
          productType: each.productType,
          ip: each.ip,
          token: each.token,
          certificate: each.certificate,
          counters: each.counters,
        })),
      })
      if (failed) stay()
      else {
        haptics.itemSaved()
        router.back()
      }
    } catch (caught) {
      refused(caught)
      void search()
    }
  }

  const runDisconnect = async () => {
    try {
      await disconnect({ groupSlug, kind: 'homeWizard' })
      router.back()
    } catch (caught) {
      refused(caught)
    }
  }

  const callout = (
    <Card style={styles.callout}>
      <Text style={[TYPE.bodyStrong, { color: tokens.ink }]}>{copy.onlyAtHome}</Text>
      <Text style={[TYPE.subhead, { color: tokens.muted }]}>
        {copy.onlyAtHomeBody}
      </Text>
    </Card>
  )

  if (step.kind === 'pairing') {
    const left = Math.max(0, Math.ceil((step.until - now) / 1000))
    const device = productName(step.meter.productType, copy.product) ?? step.meter.name
    return (
      <View style={styles.section} testID="energy-homewizard-press">
        <Text accessibilityRole="header" style={[TYPE.title2, { color: tokens.ink }]}>
          {fmt(copy.pressButton, { device })}
        </Text>
        <Text style={[TYPE.body, { color: tokens.muted }]}>{copy.pressButtonBody}</Text>
        <Text
          accessibilityLiveRegion="polite"
          style={[TYPE.numeralL, styles.timer, { color: tokens.ink }]}
          testID="energy-homewizard-time"
        >
          {fmt(copy.timeLeft, {
            time: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`,
          })}
        </Text>
        <Button
          label={copy.searchAgain}
          variant="secondary"
          onPress={() => void search()}
          testID="energy-homewizard-search-again"
        />
      </View>
    )
  }

  const meters = step.kind === 'found' ? step.meters : []
  const pick = meters.filter((each) => chosen.has(each.serial) && !each.known)

  return (
    <>
      {callout}
      <View style={styles.section}>
        <SectionLabel>{copy.foundHeading}</SectionLabel>
        {step.kind === 'searching' ? (
          <LoadingSkeleton rows={2} label={copy.searching} />
        ) : step.kind === 'saving' ? (
          <LoadingSkeleton rows={2} label={copy.saving} />
        ) : meters.length === 0 ? (
          <Text
            testID="energy-homewizard-none"
            style={[TYPE.subhead, styles.note, { color: tokens.muted }]}
          >
            {copy.noneFound}
          </Text>
        ) : (
          <InsetList testID="energy-homewizard-found">
            {meters.map((meter) => {
              const type = productName(meter.productType, copy.product) ?? meter.productType
              return (
                <InsetRow
                  key={meter.serial}
                  testID={`energy-homewizard-meter-${meter.serial}`}
                  title={meter.name}
                  subtitle={`${type} · ${meter.ip}`}
                  trailing={
                    meter.known ? (
                      <Text style={[TYPE.subhead, { color: tokens.muted }]}>
                        {copy.paired}
                      </Text>
                    ) : (
                      <Switch
                        testID={`energy-homewizard-switch-${meter.serial}`}
                        style={styles.switch}
                        trackColor={{ false: tokens.surface2 }}
                        value={chosen.has(meter.serial)}
                        accessibilityLabel={`${meter.name}, ${type}`}
                        onValueChange={(on) => {
                          haptics.selectionChanged()
                          setChosen((current) => {
                            const next = new Set(current)
                            if (on) next.add(meter.serial)
                            else next.delete(meter.serial)
                            return next
                          })
                        }}
                      />
                    )
                  }
                />
              )
            })}
          </InsetList>
        )}
        <Text style={[TYPE.footnote, styles.note, { color: tokens.muted }]}>
          {copy.foundNote}
        </Text>
      </View>

      {problem ? (
        <Text accessibilityRole="alert" style={[TYPE.subhead, { color: tokens.danger }]}>
          {problem}
        </Text>
      ) : null}

      {step.kind === 'found' && pick.length > 0 ? (
        <Button
          label={copy.pair}
          group="home"
          onPress={() => void runPair(pick)}
          testID="energy-homewizard-pair"
        />
      ) : null}
      {step.kind === 'found' ? (
        <Button
          label={copy.searchAgain}
          variant="secondary"
          onPress={() => void search()}
          testID="energy-homewizard-search-again"
        />
      ) : null}

      {connected ? (
        <Button
          label={copy.disconnect}
          variant="secondary"
          disabled={step.kind === 'saving'}
          onPress={() =>
            confirmDestructive({
              title: copy.disconnectTitle,
              message: copy.disconnectBody,
              confirm: copy.disconnect,
              cancel: copy.cancel,
              onConfirm: () => void runDisconnect(),
            })
          }
          testID="energy-homewizard-disconnect"
        />
      ) : null}
    </>
  )
}

function productName(
  productType: string,
  names: { p1: string; kwhMeter: string; battery: string },
): string | null {
  const product = homeWizardProduct(productType)
  return product ? names[product] : null
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE[4], gap: SPACE[5] },
  section: { gap: SPACE[2] },
  callout: { gap: SPACE[1] },
  note: { paddingHorizontal: 4 },
  timer: { fontVariant: ['tabular-nums'], paddingVertical: SPACE[3] },
  // React Native gives every Switch `alignSelf: 'flex-start'`.
  switch: { alignSelf: 'center' },
})
