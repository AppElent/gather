import { amsterdamIsoDate } from '@gather/core/civil-date'
import type { EnergySupplier } from '@gather/core/energy'
import type { SupplierPick } from '@gather/core/energy-present'
import { useAction } from 'convex/react'
import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { useI18n } from '../../lib/i18n'
import { FIELD, SECONDARY } from './energyShared'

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
  const copy = useI18n().messages.energy.supplierPicker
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

  const ids = useId()
  const [index, setIndex] = useState(0)
  const selected = matches[index]
  return (
    <div className="grid gap-2">
      <input
        autoFocus
        role="combobox"
        aria-label={copy.search}
        placeholder={copy.search}
        className={FIELD}
        value={query}
        aria-expanded
        aria-controls={ids}
        aria-activedescendant={selected ? ids + index : undefined}
        onChange={(event) => {
          setQuery(event.target.value)
          setIndex(0)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            onClose()
          }
          if (event.key === 'Enter') {
            event.preventDefault()
            if (selected) void choose(selected)
          }
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const next = Math.max(
              0,
              Math.min(
                matches.length - 1,
                index + (event.key === 'ArrowDown' ? 1 : -1),
              ),
            )
            setIndex(next)
            document
              .getElementById(ids + next)
              ?.scrollIntoView?.({ block: 'nearest' })
          }
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" className={SECONDARY} onClick={() => onSelect(null)}>
          {copy.other}
        </button>
        <button type="button" className={SECONDARY} onClick={onClose}>
          {copy.cancel}
        </button>
      </div>
      {problem ? (
        <div role="alert">
          {requested && problem === 'unavailable' ? copy.rateError : copy[problem]}{' '}
          <button
            type="button"
            className={SECONDARY}
            onClick={() => (requested ? choose(requested) : setAttempt(attempt + 1))}
          >
            {copy.retry}
          </button>
        </div>
      ) : busy || !entries ? (
        <p role="status">{busy ? copy.loading : copy.search + '…'}</p>
      ) : !matches.length ? (
        <p role="status">{copy.none}</p>
      ) : null}
      <div
        role="listbox"
        aria-label={copy.pick}
        id={ids}
        className="max-h-60 overflow-y-auto divide-y divide-[var(--hair)]"
      >
        {matches.map((entry, i) => (
          <button
            type="button"
            tabIndex={-1}
            role="option"
            disabled={busy}
            aria-selected={entry.name === current}
            id={ids + i}
            key={entry.id}
            onClick={() => choose(entry)}
            className={
              'block w-full min-h-11 px-3 text-left hover:bg-[var(--surface-2)] ' +
              (index === i ? 'bg-[var(--surface-2)] font-semibold' : '')
            }
          >
            {entry.name}
            {entry.name === current ? ' ✓' : ''}
          </button>
        ))}
      </div>
    </div>
  )
}
