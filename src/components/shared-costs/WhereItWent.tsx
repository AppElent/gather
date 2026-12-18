import { localMidnight } from '@gather/core/civil-date'
import {
  type PotCategory,
  type PotSpendBar,
  spendMonthsShown,
} from '@gather/core/finance'
import { useState } from 'react'
import { fmt, useI18n } from '../../lib/i18n'
import { Icon } from '../app/Icon'
import { SectionFooter, SectionLabel } from '../app/InsetList'
import { POT_CATEGORY_ICON } from './money'
import { useMoney } from './parts'

/**
 * "Where it went" (APP-1254): what a pot's expenses went to, per category and,
 * when they span more than one month, per month. Bars in `--money-text`, each
 * as long as its share of the largest. Settlements never count: the server
 * sums expenses alone (`potSpend`).
 */
export function WhereItWent({
  spend,
}: {
  spend: {
    categories: PotSpendBar<PotCategory>[]
    months: PotSpendBar<string>[]
  }
}) {
  const { locale, messages } = useI18n()
  const words = messages.finances.pots
  const money = useMoney()
  const [expanded, setExpanded] = useState(false)
  if (spend.categories.length === 0) return null

  const largestCategory = Math.max(...spend.categories.map((bar) => bar.cents))
  const months = spendMonthsShown(spend.months, expanded)

  return (
    <section aria-labelledby="where-it-went">
      <SectionLabel id="where-it-went">{words.where.title}</SectionLabel>
      <div className="grid gap-5 rounded-[var(--radius-card)] bg-[var(--surface)] p-4">
        <Bars
          heading={words.where.byCategory}
          bars={spend.categories.map((bar) => ({
            key: bar.key,
            label: words.categories[bar.key],
            icon: POT_CATEGORY_ICON[bar.key],
            amount: money(bar.cents),
            share: bar.cents / largestCategory,
          }))}
        />
        {months.shown.length > 0 ? (
          <div className="grid gap-2">
            <Bars
              heading={words.where.byMonth}
              bars={months.shown.map((bar) => ({
                key: bar.key,
                label: monthName(bar.key, locale),
                amount: money(bar.cents),
                share:
                  months.largestCents > 0 ? bar.cents / months.largestCents : 0,
              }))}
            />
            {months.total !== null ? (
              <button
                type="button"
                aria-expanded={expanded}
                onClick={() => setExpanded((open) => !open)}
                className="min-h-9 justify-self-start rounded-[var(--radius-pill)] text-subhead pointer-coarse:min-h-[var(--size-control-min)] font-semibold text-[var(--money-text)] underline-offset-2 hover:underline"
              >
                {expanded
                  ? words.where.fewerMonths
                  : fmt(words.where.allMonths, { count: months.total })}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <SectionFooter>{words.where.foot}</SectionFooter>
    </section>
  )
}

function Bars({
  heading,
  bars,
}: {
  heading: string
  bars: {
    key: string
    label: string
    icon?: string
    amount: string
    share: number
  }[]
}) {
  return (
    <div className="grid gap-3">
      <h3 className="m-0 text-footnote font-semibold text-[var(--muted)]">
        {heading}
      </h3>
      <ul className="m-0 grid list-none gap-3 p-0">
        {bars.map((bar) => (
          <li key={bar.key} className="grid gap-1.5">
            <span className="flex items-center gap-2 text-body text-[var(--ink)]">
              {bar.icon ? (
                <Icon
                  name={bar.icon}
                  className="size-4 shrink-0 text-[var(--muted)]"
                />
              ) : null}
              <span className="min-w-0 flex-1 truncate">{bar.label}</span>
              <span className="shrink-0 font-semibold tabular-nums">
                {bar.amount}
              </span>
            </span>
            <span
              aria-hidden="true"
              className="block h-2 overflow-hidden rounded-[var(--radius-pill)] bg-[var(--surface-2)]"
            >
              <span
                className="block h-full rounded-[var(--radius-pill)] bg-[var(--money-text)]"
                style={{ width: `${Math.max(bar.share * 100, 1)}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** "november 2026", in the app's language. */
function monthName(key: string, locale: string): string {
  return localMidnight(`${key}-01`).toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric',
  })
}
