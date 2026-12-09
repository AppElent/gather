/**
 * Verbruik's charts on the web (APP-1313, `designs/energy/usage_final.md`):
 * the stacked bar chart with APP-1314's callout, and Vergeleken.
 *
 * The chart is one `role="slider"` element whose label is the answer in
 * words and whose value is the selected bar in words. Hover shows a bar's
 * callout and leaving hides it unless a click pinned it; a tap pins it. With
 * the keyboard, focus lands on the running bar (or the last with data),
 * ← → step, Home / End go to the ends and Esc closes. The bars and the
 * visible callout are hidden from screen readers: the slider says the same.
 */
import {
  type UsageCompareRow,
  type UsageMeasure,
  type UsageSlot,
  usageBars,
  usageCallout,
  usageCompareSentence,
  usageCompareValue,
  usageCompareWidths,
  usageFirstFocus,
} from '@gather/core/energy-present'
import { type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { useI18n } from '../../lib/i18n'
import { FUTURE_BAR, HatchFill, MISSING_BAR } from './energyShared'

const FUTURE_SHARE = 0.28
const MISSING_SHARE = 0.5
const DIMMED = 0.32

/**
 * The bars of one period. `selected` is the pinned bar, held by the page so
 * a change of period or unit clears it; hover only shows.
 */
export function UsageChart({
  slots,
  measure,
  upHeight,
  downHeight,
  label,
  ticks,
  selected,
  onSelect,
  onShown,
  testId,
}: {
  slots: readonly UsageSlot[]
  measure: UsageMeasure
  upHeight: number
  downHeight: number
  /** The answer in words: the slider's name. */
  label: string
  ticks: readonly string[]
  selected: number | null
  onSelect: (index: number | null) => void
  /** Whether a callout shows, so the card's header can make room. */
  onShown?: (shown: boolean) => void
  testId?: string
}) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const [hover, setHover] = useState<number | null>(null)
  // A click focuses the chart too; only keyboard focus picks the first bar.
  const pointing = useRef(false)
  const select = onSelect

  const bars = usageBars(slots, measure)
  const shown = hover ?? selected
  const isShown = shown !== null
  useEffect(() => {
    onShown?.(isShown)
  }, [isShown, onShown])
  const last = slots.length - 1
  const gap = bars.length > 26 ? 2 : 3
  const maxAbove = Math.max(0, ...bars.map((bar) => bar.lower + bar.upper))
  const maxBelow = Math.max(0, ...bars.map((bar) => bar.below))
  const scale = Math.min(
    maxAbove > 0 ? upHeight / maxAbove : Number.POSITIVE_INFINITY,
    maxBelow > 0 ? downHeight / maxBelow : Number.POSITIVE_INFINITY,
  )
  const px = (share: number) =>
    share > 0 && Number.isFinite(scale) ? Math.max(2, share * scale) : 0
  const showBelow = maxBelow > 0
  const aboveHeight = (index: number) => {
    const bar = bars[index]
    if (!bar) return 0
    if (bar.state === 'future') return upHeight * FUTURE_SHARE
    if (bar.state === 'missing') return upHeight * MISSING_SHARE
    if (bar.state === 'running') return Math.max(4, px(bar.lower + bar.upper))
    return px(bar.lower + bar.upper)
  }

  const slot = shown !== null ? slots[shown] : undefined
  const callout = slot ? usageCallout(slot, measure, words, locale) : null
  const selectedSlot = selected !== null ? slots[selected] : undefined
  const spoken = selectedSlot
    ? usageCallout(selectedSlot, measure, words, locale).spoken
    : undefined

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const from = selected ?? usageFirstFocus(slots)
    let next: number | null
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = selected === null ? from : Math.max(0, from - 1)
        break
      case 'ArrowRight':
      case 'ArrowUp':
        next = selected === null ? from : Math.min(last, from + 1)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = last
        break
      case 'Escape':
        if (selected === null) return
        next = null
        break
      default:
        return
    }
    event.preventDefault()
    setHover(null)
    select(next)
  }

  // Where the callout sits: over its bar, kept inside the chart at the ends.
  const centre = shown !== null ? ((shown + 0.5) / slots.length) * 100 : 0
  const align =
    centre < 18 ? 'left-0' : centre > 82 ? 'right-0' : '-translate-x-1/2'

  return (
    // biome-ignore lint/a11y/useSemanticElements: a chart has no native slider element; the role carries the keyboard model.
    <div
      data-testid={testId}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={selected ?? undefined}
      aria-valuetext={spoken}
      onKeyDown={onKeyDown}
      onPointerDown={() => {
        pointing.current = true
      }}
      onFocus={() => {
        if (!pointing.current && selected === null && slots.length > 0) {
          select(usageFirstFocus(slots))
        }
        pointing.current = false
      }}
      onPointerLeave={() => setHover(null)}
      className="relative grid rounded-[var(--radius-control)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] focus-visible:ring-offset-4 focus-visible:ring-offset-[var(--surface)]"
    >
      {callout && shown !== null ? (
        <div
          aria-hidden="true"
          data-testid={testId ? `${testId}-callout` : undefined}
          className={`pointer-events-none absolute bottom-full z-10 mb-1 grid max-w-[90%] rounded-[12px] bg-[var(--surface-2)] px-2.5 py-1.5 text-left ${align}`}
          style={
            align === '-translate-x-1/2' ? { left: `${centre}%` } : undefined
          }
        >
          <span className="text-sm font-semibold tabular-nums whitespace-nowrap">
            {callout.value}
          </span>
          <span className="text-xs text-[var(--muted)] whitespace-nowrap">
            {callout.period}
          </span>
        </div>
      ) : null}
      {shown !== null ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-0 w-px bg-[var(--ink)]"
          style={{
            left: `${centre}%`,
            height: Math.max(0, upHeight - aboveHeight(shown)),
          }}
        />
      ) : null}
      <div aria-hidden="true" className="flex items-end" style={{ height: upHeight, gap }}>
        {bars.map((bar, index) => {
          const dim = shown !== null && shown !== index ? DIMMED : 1
          const height = aboveHeight(index)
          const look =
            bar.state === 'future'
              ? FUTURE_BAR
              : bar.state === 'missing'
                ? MISSING_BAR
                : bar.state === 'running'
                  ? 'border-2 border-[var(--ink)]'
                  : ''
          return (
            // biome-ignore lint/a11y/noStaticElementInteractions: the slider around the bars is the keyboard and screen reader route.
            // biome-ignore lint/a11y/useKeyWithClickEvents: the slider around the bars handles the keys.
            <span
              key={bar.key}
              data-bar={bar.state}
              data-opacity={dim}
              onPointerEnter={() => setHover(index)}
              onClick={() => select(selected === index ? null : index)}
              className="flex h-full min-w-0 flex-1 cursor-pointer flex-col justify-end"
              style={{ opacity: dim }}
            >
              <span
                className={`flex flex-col overflow-hidden rounded-t-[3px] ${look}`}
                style={{ height }}
              >
                {bar.state === 'past' && bar.upper > 0 ? (
                  <span
                    className="block shrink-0 bg-[var(--energy-solar)]"
                    style={{ height: px(bar.upper) }}
                  />
                ) : null}
                {bar.state === 'past' && bar.lower > 0 ? (
                  <span className="block flex-1 bg-[var(--ink)]" />
                ) : null}
              </span>
            </span>
          )
        })}
      </div>
      <div aria-hidden="true" className="h-px bg-[var(--hair-strong)]" />
      {showBelow ? (
        <div aria-hidden="true" className="flex items-start" style={{ height: downHeight, gap }}>
          {bars.map((bar, index) => (
            // biome-ignore lint/a11y/noStaticElementInteractions: as the bars above.
            // biome-ignore lint/a11y/useKeyWithClickEvents: as the bars above.
            <span
              key={bar.key}
              onPointerEnter={() => setHover(index)}
              onClick={() => select(selected === index ? null : index)}
              className="flex h-full min-w-0 flex-1 cursor-pointer flex-col"
              style={{ opacity: shown !== null && shown !== index ? DIMMED : 1 }}
            >
              <span
                className="block overflow-hidden rounded-b-[3px]"
                style={{ height: px(bar.below) }}
              >
                {bar.below > 0 ? <HatchFill /> : null}
              </span>
            </span>
          ))}
        </div>
      ) : null}
      <div
        aria-hidden="true"
        className="mt-1 flex justify-between text-xs text-[var(--muted)] tabular-nums"
      >
        {ticks.map((tick, index) => (
          <span key={`${tick}-${index}`}>{tick}</span>
        ))}
      </div>
    </div>
  )
}

/**
 * Vergeleken: this period, the one before and the same one a year earlier,
 * each cut at the same point, this one in `ink` and the others `muted`.
 */
export function CompareCard({
  title,
  rows,
}: {
  title: string
  rows: readonly UsageCompareRow[]
}) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const widths = usageCompareWidths(rows)
  const sentence = usageCompareSentence(rows, words)
  return (
    <section aria-label={title} className="shell-card m-0 grid gap-2">
      <h3 className="m-0 text-base font-semibold">{title}</h3>
      <ul className="m-0 grid list-none gap-2 p-0">
        {rows.map((row, index) => (
          <li key={row.key} className="grid gap-1">
            <span className="flex items-baseline gap-2 text-sm">
              <span className="min-w-0 flex-1">
                {row.label}
                {row.sub ? (
                  <span className="text-[var(--muted)]"> · {row.sub}</span>
                ) : null}
              </span>
              <span className="tabular-nums">
                {usageCompareValue(row, words, locale)}
              </span>
            </span>
            <span
              aria-hidden="true"
              className="block h-2 overflow-hidden rounded-full bg-[var(--surface-2)]"
            >
              <span
                className={`block h-2 rounded-full ${row.key === 'current' ? 'bg-[var(--ink)]' : 'bg-[var(--muted)]'}`}
                style={{ width: `${Math.round((widths[index] ?? 0) * 100)}%` }}
              />
            </span>
          </li>
        ))}
      </ul>
      {sentence ? <p className="m-0 text-sm">{sentence}</p> : null}
    </section>
  )
}
