import {
  type EnergyChannelRow,
  energyChannelName,
  energyChannelRows,
  energyManualLine,
  energySourceLine,
  energyStaleStatistics,
} from '@gather/core/energy-present'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { type ReactNode, useId, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { fmt, plural, useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { Breadcrumbs } from '../app/Breadcrumbs'
import { RowMenu } from '../app/RowMenu'
import { SurfaceCard } from '../app/ShellPrimitives'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { EnergyAddressSection } from './EnergyAddress'
import { EnergySwapMeterDialog } from './EnergySwapMeterDialog'
import {
  energyTrail,
  FIELD,
  NavRow,
  RowList,
  readingDate,
  readingNumber,
  useEnergyRefusal,
  ValueRow,
} from './energyShared'

type SourceList = NonNullable<FunctionReturnType<typeof api.energySources.list>>

/**
 * What feeds the address (APP-495, design section 8): each source with its
 * state in words, each channel with the one source it comes from, and the
 * sources to add.
 */
export function EnergySourcesPage() {
  const group = useRequiredCurrentGroup()
  const { messages } = useI18n()
  const copy = messages.energy.sources
  const list = useQuery(api.energySources.list, { groupSlug: group.slug })

  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <Breadcrumbs trail={energyTrail(messages, copy.title)} className="mb-0" />
      {list === undefined ? (
        <>
          <h1 className="m-0 font-rounded text-2xl font-bold">{copy.title}</h1>
          <div className="h-40 animate-pulse rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface-2)]" />
        </>
      ) : list === null ? (
        <>
          <h1 className="m-0 font-rounded text-2xl font-bold">{copy.title}</h1>
          <SurfaceCard>
            <p className="m-0 text-sm">{messages.energy.empty.summary}</p>
          </SurfaceCard>
        </>
      ) : (
        <>
          <Sources list={list} />
          <EnergyAddressSection groupSlug={group.slug} groupName={group.name} />
        </>
      )}
    </div>
  )
}

function Sources({ list }: { list: SourceList }) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.sources
  const now = Date.now()
  const label = new Map<string, string>(list.sources.map((each) => [each._id, each.label]))
  const rows = energyChannelRows(
    list.channels,
    words,
    list.sources.flatMap(energyStaleStatistics),
    list.assets,
  )
  const homeAssistant = list.sources.some(
    (each) => each.kind === 'homeAssistant',
  )
  const enelogic = list.sources.some((each) => each.kind === 'enelogic')
  const [swapping, setSwapping] = useState<Id<'energyChannels'> | null>(null)
  const [swapped, setSwapped] = useState(false)
  const homeWizard = list.sources.some(
    (each) => each.kind === 'homeWizard' && each.connected,
  )

  return (
    <>
      <div className="grid gap-1">
        <h1 className="m-0 font-rounded text-2xl font-bold">{copy.title}</h1>
        <p className="m-0 text-sm text-[var(--muted)]">
          {fmt(copy.summary, {
            sources: plural(locale, list.sources.length, copy.countSources),
            channels: plural(locale, list.channels.length, copy.countChannels),
          })}
        </p>
      </div>

      <Section title={copy.heading}>
        {list.sources.length === 0 ? (
          <p className="m-0 text-sm text-[var(--muted)]">{copy.none}</p>
        ) : (
          <RowList>
            {list.sources.map((source) => {
              const line =
                source.kind === 'manual'
                  ? energyManualLine(source.readings, now, words, locale)
                  : energySourceLine(source, now, words, locale)
              return (
                <SourceRow
                  key={source._id}
                  label={source.label}
                  line={line.text}
                  problem={line.problem}
                  link={
                    source.kind === 'manual'
                      ? linkTo('energyReadings')
                      : !list.canManage
                        ? null
                        : source.kind === 'enelogic'
                          ? linkTo('energyEnelogic')
                          : linkTo('energyConnect')
                  }
                />
              )
            })}
          </RowList>
        )}
      </Section>

      {list.meters.length > 0 ? (
        <Section title={copy.metersHeading}>
          <RowList>
            {list.meters.map((meter) => {
              const name = energyChannelName(meter, words)
              return (
                <div
                  key={meter._id}
                  data-testid={`energy-meter-${meter._id}`}
                  className="flex items-center gap-2 pr-2"
                >
                  <div className="min-w-0 flex-1">
                    <ValueRow
                      label={name}
                      sub={
                        meter.last
                          ? fmt(copy.meterLast, {
                              value: readingNumber(meter.last.value, locale),
                              unit: words.units[meter.unit],
                              date: readingDate(meter.last.at, locale),
                            })
                          : copy.meterNone
                      }
                      value=""
                    />
                  </div>
                  <RowMenu
                    item={name}
                    alwaysVisible
                    actions={[
                      {
                        id: 'swap',
                        label: copy.swapAction,
                        onSelect: () => {
                          setSwapped(false)
                          setSwapping(meter._id)
                        },
                      },
                    ]}
                  />
                </div>
              )
            })}
          </RowList>
          {swapped ? (
            <p role="status" className="m-0 text-sm font-semibold">
              {copy.swapDone}
            </p>
          ) : null}
        </Section>
      ) : null}

      {list.replaced.length > 0 ? (
        <Section title={copy.replacedHeading}>
          <RowList>
            {list.replaced.map((meter) => (
              <ValueRow
                key={meter._id}
                label={fmt(copy.replacedName, {
                  channel: energyChannelName(meter, words),
                })}
                sub={fmt(plural(locale, meter.readingCount, copy.replacedLine), {
                  date: readingDate(meter.retiredAt, locale),
                })}
                value=""
              />
            ))}
          </RowList>
          <p className="m-0 text-sm text-[var(--muted)]">{copy.replacedNote}</p>
        </Section>
      ) : null}

      {swapping ? (
        <EnergySwapMeterDialog
          meters={list.meters}
          pickedId={swapping}
          onClose={() => setSwapping(null)}
          onDone={() => {
            setSwapping(null)
            setSwapped(true)
          }}
        />
      ) : null}

      <Section title={copy.channelsHeading}>
        {rows.length === 0 ? (
          <p className="m-0 text-sm text-[var(--muted)]">{copy.channelsNone}</p>
        ) : (
          <RowList>
            {rows.map((row) => {
              const sub = [row.detail, row.stale ? copy.channelStale : null]
                .filter(Boolean)
                .join(' · ')
              const channel = (
                <ValueRow
                  key={row.key}
                  label={row.name}
                  sub={sub || undefined}
                  danger={row.stale}
                  value={label.get(row.sourceId) ?? ''}
                />
              )
              return row.asset ? (
                <div key={row.key} data-testid={`energy-channel-${row.key}`}>
                  {channel}
                  <AssetPicker
                    // The sensor tells two channels of one kind apart.
                    name={row.detail ?? row.name}
                    asset={row.asset}
                  />
                </div>
              ) : (
                channel
              )
            })}
          </RowList>
        )}
        <p className="m-0 text-sm text-[var(--muted)]">{copy.channelsNote}</p>
      </Section>

      <Section title={copy.addHeading}>
        <RowList>
          {homeAssistant ? null : list.canManage ? (
            <NavRow
              link={linkTo('energyConnect')}
              label={words.connect.title}
              sub={copy.addHomeAssistantSub}
            />
          ) : (
            <ValueRow
              label={words.connect.title}
              sub={copy.adminsConnect}
              value=""
            />
          )}
          <NavRow
            link={linkTo('energyReadings')}
            label={words.readings.title}
            sub={copy.addManualSub}
          />
          {enelogic ? null : list.canManage ? (
            <NavRow
              link={linkTo('energyEnelogic')}
              label={copy.enelogic}
              sub={copy.addEnelogicSub}
            />
          ) : (
            <ValueRow
              label={copy.enelogic}
              sub={copy.adminsConnectEnelogic}
              value=""
            />
          )}
          {homeWizard ? null : (
            // Pairing happens on the phone, at home (APP-498).
            <ValueRow
              label={copy.homeWizard}
              sub={copy.homeWizardOnPhone}
              value=""
            />
          )}
        </RowList>
      </Section>
    </>
  )
}

/**
 * Which panels or battery a channel measures, when the site has more than one
 * of its kind (APP-1011). The same list picker as the house on the Energy
 * form; picking saves.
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
  const group = useRequiredCurrentGroup()
  const { messages } = useI18n()
  const copy = messages.energy.sources
  const refusal = useEnergyRefusal()
  const save = useMutation(api.energySources.setChannelAsset)
  const [error, setError] = useState<string | null>(null)
  const ids = useId()

  const pick = async (id: string) => {
    const assetId = asset.options.find((each) => each._id === id)?._id
    if (!assetId || assetId === asset.assetId) return
    setError(null)
    try {
      await save({ groupSlug: group.slug, channelId: asset.channelId, assetId })
    } catch (caught) {
      setError(refusal(caught))
    }
  }

  return (
    <div className="grid gap-1 px-4 pb-3">
      <label className="flex items-center justify-between gap-3">
        <span className="text-sm text-[var(--muted)]">{copy.asset}</span>
        <select
          className={`${FIELD} max-w-60`}
          value={asset.assetId ?? ''}
          aria-description={fmt(copy.pickAsset, { name })}
          aria-describedby={error ? `${ids}-error` : undefined}
          onChange={(event) => void pick(event.target.value)}
        >
          {asset.assetId === null ? (
            <option value="" disabled>
              {copy.assetNone}
            </option>
          ) : null}
          {asset.options.map((each) => (
            <option key={each._id} value={each._id}>
              {each.name}
            </option>
          ))}
        </select>
      </label>
      {error ? (
        <p
          id={`${ids}-error`}
          role="alert"
          className="m-0 text-sm text-[var(--danger)]"
        >
          {error}
        </p>
      ) : null}
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2">
      <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
        {title}
      </h3>
      {children}
    </section>
  )
}

/** One source: its name and its state, in `danger` words when it needs care. */
function SourceRow({
  label,
  line,
  problem,
  link,
}: {
  label: string
  line: string
  problem: boolean
  link: Parameters<typeof NavRow>[0]['link'] | null
}) {
  if (link) return <NavRow link={link} label={label} sub={line} danger={problem} />
  return (
    <div className="grid min-h-14 content-center px-4 py-2">
      <span className="text-base">{label}</span>
      <span
        className={`text-sm ${problem ? 'font-semibold text-[var(--danger)]' : 'text-[var(--muted)]'}`}
      >
        {line}
      </span>
    </div>
  )
}
