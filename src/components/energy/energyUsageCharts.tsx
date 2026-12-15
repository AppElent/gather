/**
 * Verbruik's charts on the web (APP-1313, `designs/energy/usage_final.md`):
 * the stacked bar chart, which shows a bar's value as every Energy chart does
 * (`ChartSlider`), and Vergeleken.
 */
import {
  energyUsageValues,
  type UsageCompareRow,
  type UsageMeasure,
  type UsageSlot,
  usageBars,
  usageCompareSentence,
  usageCompareValue,
  usageCompareWidths,
} from '@gather/core/energy-present'
import { useI18n } from '../../lib/i18n'
import { barOpacity, ChartSlider } from './energyChartSlider'
import { FUTURE_BAR, HatchFill, MISSING_BAR } from './energyShared'

const FUTURE_SHARE = 0.28
const MISSING_SHARE = 0.5

/** The bars of one period. */
export function UsageChart({
  slots,
  measure,
  upHeight,
  downHeight,
  label,
  ticks,
  testId,
}: {
  slots: readonly UsageSlot[]
  measure: UsageMeasure
  upHeight: number
  downHeight: number
  /** The answer in words: the slider's name. */
  label: string
  ticks: readonly string[]
  testId?: string
}) {
  const { messages, locale } = useI18n()
  const bars = usageBars(slots, measure)
  const gap = bars.length > 26 ? 2 : 3
  const perBar = ticks.length === slots.length
  const maxAbove = Math.max(0, ...bars.map((bar) => bar.lower + bar.upper))
  const maxBelow = Math.max(0, ...bars.map((bar) => bar.below + bar.belowGrid))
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

  return (
    <ChartSlider
      testId={testId}
      values={energyUsageValues(slots, measure, messages.energy, locale)}
      label={label}
      gap={gap}
      lineEnd={(index) => upHeight - aboveHeight(index)}
    >
      {(shown) => (
        <>
          <div
            aria-hidden="true"
            className="flex items-end"
            style={{ height: upHeight, gap }}
          >
            {bars.map((bar, index) => {
              const dim = barOpacity(shown, index)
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
                <span
                  key={bar.key}
                  data-bar={bar.state}
                  className="flex h-full min-w-0 flex-1 cursor-pointer flex-col justify-end"
                  style={{ opacity: dim }}
                >
                  <span
                    className={`flex flex-col overflow-hidden rounded-t-[3px] ${look}`}
                    style={{ height }}
                  >
                    {bar.state === 'past' && bar.upper > 0 ? (
                      <span
                        className={`block shrink-0 overflow-hidden ${measure === 'euro' ? '' : 'bg-[var(--energy-solar)]'}`}
                        style={{ height: px(bar.upper) }}
                      >
                        {measure === 'euro' ? <HatchFill /> : null}
                      </span>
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
            <div
              aria-hidden="true"
              className="flex items-start"
              style={{ height: downHeight, gap }}
            >
              {bars.map((bar, index) => (
                <span
                  key={bar.key}
                  className="flex h-full min-w-0 flex-1 cursor-pointer flex-col"
                  style={{ opacity: barOpacity(shown, index) }}
                >
                  <span className="block overflow-hidden rounded-b-[3px]">
                    {bar.below > 0 ? (
                      <span className="block" style={{ height: px(bar.below) }}>
                        <HatchFill />
                      </span>
                    ) : null}
                    {bar.belowGrid > 0 ? (
                      <span
                        className="block bg-[var(--ink)]"
                        style={{ height: px(bar.belowGrid) }}
                      />
                    ) : null}
                  </span>
                </span>
              ))}
            </div>
          ) : null}
          <div
            aria-hidden="true"
            className="mt-1 flex justify-between text-xs text-[var(--muted)] tabular-nums"
            style={perBar ? { gap } : undefined}
          >
            {ticks.map((tick, index) => (
              <span
                key={`${tick}-${index}`}
                className={perBar ? 'min-w-0 flex-1 text-center' : undefined}
              >
                {tick}
              </span>
            ))}
          </div>
        </>
      )}
    </ChartSlider>
  )
}

/**
 * Vergeleken: this period, the one before and the same one a year earlier,
 * each cut at the same point, this one in `ink` and the others `muted`.
 */
export function CompareCard({
  title,
  rows,
  note = null,
}: {
  title: string
  rows: readonly UsageCompareRow[]
  /** What the comparison leaves out, when a period has gaps. */
  note?: string | null
}) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const widths = usageCompareWidths(rows)
  const sentence = usageCompareSentence(rows, words)
  return (
    <section aria-label={title} className="shell-card m-0 grid gap-2">
      <h3 className="m-0 text-base font-semibold">{title}</h3>
      <ul className="m-0 grid list-none grid-cols-[minmax(0,118px)_minmax(48px,1fr)_auto] gap-x-2.5 gap-y-2.5 p-0">
        {rows.map((row, index) => (
          <li
            key={row.key}
            className="col-span-3 grid grid-cols-subgrid items-center text-sm"
          >
            <span className="min-w-0 leading-tight">
              {row.label}
              {row.sub ? (
                <span className="block text-xs text-[var(--muted)]">
                  {row.sub}
                </span>
              ) : null}
            </span>
            <span
              aria-hidden="true"
              className={`block h-3.5 rounded-[4px] ${row.key === 'current' ? 'bg-[var(--ink)]' : 'bg-[var(--muted)]'}`}
              style={{ width: `${Math.round((widths[index] ?? 0) * 100)}%` }}
            />
            <span className="text-right font-semibold tabular-nums">
              {usageCompareValue(row, words, locale)}
            </span>
          </li>
        ))}
      </ul>
      {sentence ? <p className="m-0 text-sm">{sentence}</p> : null}
      {note ? (
        <p className="m-0 text-xs text-[var(--muted)]">{note}</p>
      ) : null}
    </section>
  )
}
