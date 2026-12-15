import { amsterdamIsoDate } from '@gather/core/civil-date'
import type { EnergySupplier } from '@gather/core/energy'
import type { SupplierPick } from '@gather/core/energy-present'
import { useAction } from 'convex/react'
import { useEffect, useRef, useState } from 'react'
import { ScrollView, Text, View } from 'react-native'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { NativeSheet } from '../../components/NativeSheet'
import { api } from '../../convex/api'
import { useI18n } from '../../i18n'
import { SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { Field } from '../../ui/field'
import { InsetList, InsetRow } from '../../ui/inset-list'
import { SectionLabel } from '../../ui/section-label'

export function SupplierPicker({
  groupSlug,
  current,
  onClose,
  onSelect,
}: {
  groupSlug: string
  current: string
  onClose: () => void
  onSelect: (pick: SupplierPick | null) => void
}) {
  const copy = useI18n().t.energy.supplierPicker
  const list = useAction(api.energySuppliers.list)
  const rates = useAction(api.energySuppliers.rates)
  const [query, setQuery] = useState('')
  const [entries, setEntries] = useState<EnergySupplier[] | null>(null)
  const [problem, setProblem] = useState<'invalid' | 'unavailable' | null>(null)
  const [busy, setBusy] = useState(false)
  const [requested, setRequested] = useState<EnergySupplier | null>(null)
  const [attempt, setAttempt] = useState(0)
  const active = useRef(false)
  useEffect(() => {
    active.current = true
    let cancelled = false
    if (attempt > 0) setProblem(null)
    list({ groupSlug })
      .then((result) => {
        if (cancelled) return
        if (Array.isArray(result)) setEntries(result)
        else setProblem(result.problem)
      })
      .catch(() => {
        if (!cancelled) setProblem('unavailable')
      })
    return () => {
      cancelled = true
      active.current = false
    }
  }, [groupSlug, attempt, list])
  const matches =
    entries?.filter((entry) =>
      entry.name.toLowerCase().includes(query.trim().toLowerCase()),
    ) ?? []
  async function choose(entry: EnergySupplier) {
    if (busy) return
    setRequested(entry)
    setBusy(true)
    setProblem(null)
    try {
      const result = await rates({ groupSlug, id: entry.id })
      if (!active.current) return
      if ('problem' in result) setProblem(result.problem)
      else onSelect({ ...result, name: entry.name, date: amsterdamIsoDate() })
    } catch {
      if (active.current) setProblem('unavailable')
    } finally {
      if (active.current) setBusy(false)
    }
  }

  const tokens = useTokens()
  return (
    <NativeSheet title={copy.pick} onClose={onClose} fill maxHeight={0.9}>
      <View style={{ gap: SPACE[2], paddingHorizontal: SPACE[4] }}>
        <Field label={copy.search} value={query} onChangeText={setQuery} />
        <Button
          variant="secondary"
          label={copy.other}
          onPress={() => onSelect(null)}
        />
        {problem ? (
          <>
            <Text
              accessibilityRole="alert"
              style={[TYPE.body, { color: tokens.danger }]}
            >
              {requested && problem === 'unavailable'
                ? copy.rateError
                : copy[problem]}
            </Text>
            <Button
              label={copy.retry}
              variant="ghost"
              onPress={() =>
                requested ? choose(requested) : setAttempt(attempt + 1)
              }
            />
          </>
        ) : busy || !entries ? (
          <LoadingSkeleton rows={3} label={copy.loading} />
        ) : !matches.length ? (
          <Text style={[TYPE.body, { color: tokens.muted }]}>{copy.none}</Text>
        ) : null}
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={{ padding: SPACE[4], gap: SPACE[2] }}
      >
        {matches.map((entry, i) => (
          <View key={entry.id}>
            {matches[i - 1]?.name[0]?.toUpperCase() !==
            entry.name[0]?.toUpperCase() ? (
              <SectionLabel>{entry.name[0]?.toUpperCase()}</SectionLabel>
            ) : null}
            <InsetList>
              <InsetRow
                title={entry.name}
                subtitle={current === entry.name ? '✓' : undefined}
                onPress={busy ? undefined : () => choose(entry)}
                testID={`supplier-${entry.id}`}
              />
            </InsetList>
          </View>
        ))}
      </ScrollView>
    </NativeSheet>
  )
}
