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
import { useQuery } from 'convex/react'
import { Check, ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { fmt, useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { Breadcrumbs } from '../app/Breadcrumbs'
import { SurfaceCard } from '../app/ShellPrimitives'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { useMenu } from '../app/useMenu'
import { PriceBars } from './energyPriceCards'
import {
  ChartFigure,
  energyTrail,
  Facts,
  NavRow,
  RowList,
  Segmented,
  useEnergyMinute,
} from './energyShared'

/**
 * Prices per hour, today and tomorrow (APP-493, design section 3): the hours,
 * the cheapest three, what makes up the price, and where it comes from.
 */
export function EnergyPricesPage() {
  const group = useRequiredCurrentGroup()
  const { messages } = useI18n()
  const copy = messages.energy.prices
  const { today, now } = useEnergyMinute()
  const view = useQuery(api.energyPrices.view, {
    groupSlug: group.slug,
    day: today,
  })

  return (
    <div className="mx-auto grid max-w-3xl gap-4">
      <Breadcrumbs trail={energyTrail(messages, copy.title)} className="mb-0" />
      {view === undefined ? (
        <>
          <h1 className="m-0 font-rounded text-2xl font-bold">{copy.title}</h1>
          <div className="h-40 animate-pulse rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface-2)]" />
        </>
      ) : view === null ? (
        <>
          <h1 className="m-0 font-rounded text-2xl font-bold">{copy.title}</h1>
          <SurfaceCard>
            <p className="m-0 text-sm">{messages.energy.empty.summary}</p>
          </SurfaceCard>
        </>
      ) : (
        <Prices view={view} now={now} />
      )}
    </div>
  )
}

const storageKey = 'gather:energy:price-basis'

function readBasis() {
  try {
    return window.localStorage.getItem(storageKey)
  } catch {
    return null
  }
}

function Prices({ view, now }: { view: EnergyPriceView; now: number }) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.prices
  const [saved, setSaved] = useState(readBasis)
  function choose(basis: PriceBasis) {
    setSaved(basis)
    try {
      window.localStorage.setItem(storageKey, basis)
    } catch {
      // Storage may be blocked. Keep the choice for this visit.
    }
  }
  const [tab, setTab] = useState<'today' | 'tomorrow'>('today')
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
  const chart = display?.chart
  const state = energyPriceStateLine(view, now, words, locale)

  return (
    <>
      <div className="grid gap-1">
        <h1 className="m-0 font-rounded text-2xl font-bold">
          {priceHeading(view.today, now, saved, words, locale)}
        </h1>
        <p className="m-0 text-sm text-[var(--muted)]">
          {fmt(copy.source, {
            site: view.siteName,
            source: energyPriceSourceName(view, words),
          })}
        </p>
      </div>
      <Segmented
        label={copy.tabs}
        options={[
          { value: 'today', label: copy.today },
          { value: 'tomorrow', label: copy.tomorrow },
        ]}
        value={tab}
        onChange={setTab}
      />

      {prices && display && chart ? (
        <>
          <ChartFigure
            title={display.caption}
            aside={
              display.menu && <BasisMenu menu={display.menu} choose={choose} />
            }
            label={chart.sentence}
            sentence={chart.sentence}
            legend={chart.legend}
          >
            <div className="flex gap-2">
              <div
                aria-hidden="true"
                className="grid h-[150px] grid-rows-2 text-xs text-[var(--muted)] tabular-nums"
              >
                {chart.scale.map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
              <div className="min-w-0 flex-1">
                <PriceBars
                  key={`${tab}-${saved}`}
                  testId="energy-prices-chart"
                  bars={chart.bars}
                  ticks={chart.ticks}
                  values={energyPriceValues(
                    display.prices,
                    tab === 'today' ? now : null,
                    words,
                    locale,
                  )}
                  label={chart.sentence}
                  height={150}
                  highlight
                />
              </div>
            </div>
          </ChartFigure>
          {display.note ? (
            <p className="m-0 px-1 text-sm text-[var(--muted)]">
              {display.note}
            </p>
          ) : null}
          <Facts facts={chart.facts} />
          {energyNegativeCards(prices, words, locale).map((card) => (
            <SurfaceCard key={card.key} className="grid gap-1">
              <p className="m-0 text-sm font-semibold">{card.title}</p>
              <p className="m-0 text-sm">{card.body}</p>
            </SurfaceCard>
          ))}
        </>
      ) : (
        <SurfaceCard className="grid gap-1">
          <p className="m-0 text-base font-semibold">
            {tab === 'today' ? copy.todayNone : energyTomorrowLine(now, words)}
          </p>
          {state.problem ? (
            <p className="m-0 text-sm text-[var(--danger)]">{state.text}</p>
          ) : null}
        </SurfaceCard>
      )}

      {display?.buildUp && <BuildUp buildUp={display.buildUp} />}
      {display && (
        <p className="m-0 px-1 text-sm text-[var(--muted)]">{display.foot}</p>
      )}

      <RowList>
        <NavRow
          link={linkTo('energyPriceFeed')}
          label={copy.sourceRow}
          sub={state.text}
          danger={state.problem}
        />
      </RowList>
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
  const popup = useMenu()
  return (
    <div className="relative shrink-0">
      <button
        {...popup.button}
        aria-label={`${menu.title} ${menu.label}`}
        className="flex min-h-11 items-center gap-1 rounded-full bg-[var(--surface-2)] px-3 text-sm font-semibold"
      >
        {menu.pill}
        <ChevronDown size={15} aria-hidden />
      </button>
      {popup.open && (
        <div
          {...popup.menu}
          aria-label={menu.title}
          className="absolute right-0 top-full z-30 mt-1 w-80 max-w-[calc(100vw-5rem)] rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface)] p-1 shadow-lg"
        >
          <p className="m-0 px-3 py-2 text-sm text-[var(--muted)]">
            {menu.title}
          </p>
          {menu.choices.map((choice) => (
            <button
              key={choice.id}
              type="button"
              role="menuitemradio"
              aria-label={`${choice.label} ${choice.detail}`}
              aria-checked={choice.checked}
              aria-disabled={choice.disabled}
              tabIndex={-1}
              onClick={() => {
                if (choice.disabled) return
                choose(choice.id)
                popup.close()
              }}
              className="grid w-full grid-cols-[1.25rem_1fr] gap-x-1 rounded-lg px-2 py-2 text-left hover:bg-[var(--surface-2)] focus:bg-[var(--surface-2)] aria-disabled:text-[var(--muted)]"
            >
              {choice.checked && <Check size={17} aria-hidden />}
              <span className="col-start-2 text-sm font-semibold">
                {choice.label}
              </span>
              <span className="col-start-2 text-sm text-[var(--muted)]">
                {choice.detail}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

const PART_COLOUR = {
  market: 'bg-[var(--ink)]',
  markup: 'bg-[var(--muted)]',
  tax: 'bg-[var(--hair-strong)]',
  vat: 'bg-[var(--surface-2)] border border-[var(--hair)]',
} as const

/** The four parts of the price now, as one bar and as rows. */
function BuildUp({ buildUp }: { buildUp: EnergyPriceBuildUp }) {
  return (
    <figure aria-label={`${buildUp.title}. ${buildUp.label}`} className="shell-card m-0 grid gap-3">
      <h3 className="m-0 text-base font-semibold">{buildUp.title}</h3>
      <div
        aria-hidden="true"
        className="flex h-3.5 gap-0.5 overflow-hidden rounded-full"
      >
        {buildUp.parts.map((part) =>
          part.share > 0 ? (
            <span
              key={part.key}
              className={`box-border ${PART_COLOUR[part.key]}`}
              style={{
                opacity: part.excluded ? 0.3 : 1,
                width: `${part.share * 100}%`,
              }}
            />
          ) : null,
        )}
      </div>
      <dl className="m-0 grid gap-1.5">
        {buildUp.parts.map((part) => (
          <div
            key={part.key}
            className={`flex items-center gap-2 text-sm ${part.excluded ? 'text-[var(--muted)] line-through' : ''}`}
          >
            <span
              aria-hidden="true"
              className={`box-border h-2.5 w-2.5 shrink-0 rounded-[3px] ${PART_COLOUR[part.key]}`}
            />
            <dt className="min-w-0 flex-1">{part.label}</dt>
            <dd className="m-0 font-semibold tabular-nums">{part.value}</dd>
          </div>
        ))}
      </dl>
      {buildUp.note && (
        <p className="m-0 text-sm text-[var(--muted)]">{buildUp.note}</p>
      )}
    </figure>
  )
}
