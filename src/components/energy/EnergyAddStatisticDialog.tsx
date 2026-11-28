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
import { useId, useState } from 'react'
import type { api } from '../../../convex/_generated/api'
import { fmt, useI18n } from '../../lib/i18n'
import { Dialog } from '../app/Dialog'
import { FIELD, PRIMARY, SECONDARY } from './energyShared'

type Tested = FunctionReturnType<typeof api.energyHomeAssistant.test>
export type AddedChannel = {
  kind: EnergyChannelKind
  tariff?: EnergyTariff
  statisticId: string
}

/**
 * Adding a Home Assistant statistic its Energy dashboard does not list
 * (APP-720, `designs/energy/followups_final.md` E720-Web): what it measures,
 * the tariff for the grid, and the statistic. One already listed, or of
 * another unit, shows greyed out with the reason.
 */
export function EnergyAddStatisticDialog({
  tested,
  onAdd,
  onClose,
}: {
  tested: Tested
  onAdd: (channel: AddedChannel) => void
  onClose: () => void
}) {
  const { messages } = useI18n()
  const words = messages.energy
  const copy = words.connect
  const ids = useId()
  const [kind, setKind] = useState<EnergyChannelKind>('gridImport')
  const [tariff, setTariff] = useState<EnergyTariff | undefined>(undefined)
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const channel = { kind, ...(tariff ? { tariff } : {}) }
  const choices = haAddChoices(tested.statistics, channel, tested.proposals, query)
  const mixed = haAddMixes(channel, tested.proposals)
  const pickable = choices.some(
    (each) => each.statistic.id === picked && each.problem === null,
  )

  const add = () => {
    if (!picked || !pickable || mixed) return
    onAdd({ ...channel, statisticId: picked })
  }

  return (
    <Dialog
      title={copy.addTitle}
      onClose={onClose}
      actions={
        <>
          <button type="button" className={SECONDARY} onClick={onClose}>
            {copy.cancel}
          </button>
          <button
            type="button"
            className={PRIMARY}
            disabled={!pickable || mixed}
            onClick={add}
          >
            {copy.addConfirm}
          </button>
        </>
      }
    >
      <label className="grid gap-1 text-sm font-medium" htmlFor={`${ids}-kind`}>
        {copy.addKind}
        <select
          id={`${ids}-kind`}
          className={FIELD}
          value={kind}
          onChange={(event) => {
            const next = event.target.value as EnergyChannelKind
            setKind(next)
            if (!energyKindHasTariffs(next)) setTariff(undefined)
            setPicked(null)
          }}
        >
          {ENERGY_CHANNEL_ORDER.map((each) => (
            <option key={each} value={each}>
              {energyChannelName({ kind: each }, words)}
            </option>
          ))}
        </select>
      </label>
      {energyKindHasTariffs(kind) ? (
        <fieldset className="m-0 grid gap-1 border-0 p-0">
          <legend className="mb-1 p-0 text-sm font-medium">
            {copy.addTariff}
          </legend>
          <div className="flex flex-wrap gap-2">
            {(
              [
                [undefined, copy.tariffTotal],
                ['t1', copy.tariffT1],
                ['t2', copy.tariffT2],
              ] as const
            ).map(([value, label]) => (
              <label
                key={label}
                className="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-[var(--radius-control)] border border-[var(--hair)] px-3 text-sm has-[:checked]:border-[var(--ink)] has-[:checked]:font-semibold"
              >
                <input
                  type="radio"
                  name={`${ids}-tariff`}
                  checked={tariff === value}
                  onChange={() => setTariff(value)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}
      {mixed ? (
        <p role="alert" className="m-0 text-sm text-[var(--danger)]">
          {words.refusals.channelsMixed}
        </p>
      ) : null}
      <label
        className="grid gap-1 text-sm font-medium"
        htmlFor={`${ids}-search`}
      >
        {copy.addSearch}
        <input
          id={`${ids}-search`}
          className={FIELD}
          type="search"
          autoComplete="off"
          spellCheck={false}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <fieldset className="m-0 grid gap-0 border-0 p-0">
        <legend className="sr-only">{copy.addPick}</legend>
        <div className="grid max-h-72 divide-y divide-[var(--hair)] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--hair)]">
          {choices.length === 0 ? (
            <p
              role="status"
              className="m-0 px-3 py-3 text-sm text-[var(--muted)]"
            >
              {query.trim()
                ? fmt(copy.addNoMatches, { query: query.trim() })
                : copy.addNone}
            </p>
          ) : (
            choices.map(({ statistic, problem }) => (
              <label
                key={statistic.id}
                className={`flex min-h-11 items-center gap-3 px-3 py-2 text-sm ${
                  problem ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'
                }`}
              >
                <input
                  type="radio"
                  name={`${ids}-statistic`}
                  value={statistic.id}
                  disabled={problem !== null}
                  checked={picked === statistic.id}
                  onChange={() => setPicked(statistic.id)}
                />
                <span className="grid min-w-0 flex-1">
                  <span className="truncate">{statistic.id}</span>
                  {statistic.name && statistic.name !== statistic.id ? (
                    <span className="truncate text-[var(--muted)]">
                      {statistic.name}
                    </span>
                  ) : null}
                </span>
                {problem ? (
                  <span className="shrink-0 text-[var(--muted)]">
                    {problem === 'used' ? copy.addUsed : copy.addUnit}
                  </span>
                ) : null}
              </label>
            ))
          )}
        </div>
      </fieldset>
    </Dialog>
  )
}
