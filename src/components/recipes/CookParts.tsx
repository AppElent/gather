/**
 * Cooking from the recipe page on the web (APP-1257, design
 * `designs/recipes/cook_final.md`, variant A), the phone's `CookParts` drawn
 * with the web's tokens: the servings stepper or the multiplier beside the
 * Ingredients heading, rows that check off where they stand, a step's timer
 * chips, and the dock that keeps running timers in view.
 */
import {
  COOK_MULTIPLIERS,
  type CookMultiplier,
  type CookTimer,
  MAX_SERVINGS,
  MIN_SERVINGS,
  type StepDuration,
  timerClock,
  timersBySoonest,
} from '@gather/core/recipe-cooking'
import { Bell, Check, Minus, Plus, Timer, X } from 'lucide-react'
import { fmt, plural, useI18n } from '../../lib/i18n'
import type { CookAlerts } from './cookAlerts'

const STEP_BUTTON =
  'grid h-10 w-11 place-items-center rounded-[var(--radius-pill)] text-[var(--ink)] hover:bg-[var(--surface)] disabled:opacity-40'

export function ServingsStepper({
  value,
  onChange,
}: {
  value: number
  onChange: (value: number) => void
}) {
  const { locale, messages } = useI18n()
  const words = messages.recipes.cook
  return (
    // biome-ignore lint/a11y/useSemanticElements: a group of two buttons and a value, not a form fieldset
    <div
      role="group"
      aria-label={words.servingsLabel}
      data-testid="cook-servings"
      className="inline-flex items-center gap-1 rounded-[var(--radius-pill)] bg-[var(--surface-2)] p-0.5"
    >
      <button
        type="button"
        aria-label={words.fewer}
        disabled={value <= MIN_SERVINGS}
        onClick={() => onChange(Math.max(MIN_SERVINGS, value - 1))}
        className={STEP_BUTTON}
      >
        <Minus className="size-[18px]" aria-hidden="true" />
      </button>
      <span
        aria-live="polite"
        data-testid="cook-servings-value"
        className="min-w-[76px] text-center text-body font-semibold tabular-nums"
      >
        {plural(locale, value, words.servings)}
      </span>
      <button
        type="button"
        aria-label={words.more}
        disabled={value >= MAX_SERVINGS}
        onClick={() => onChange(Math.min(MAX_SERVINGS, value + 1))}
        className={STEP_BUTTON}
      >
        <Plus className="size-[18px]" aria-hidden="true" />
      </button>
    </div>
  )
}

/** ½× · 1× · 2×, for a recipe that does not say how many it serves. */
export function MultiplierPicker({
  value,
  onChange,
}: {
  value: CookMultiplier
  onChange: (value: CookMultiplier) => void
}) {
  const { messages } = useI18n()
  const words = messages.recipes.cook
  const names: Record<CookMultiplier, string> = {
    0.5: words.half,
    1: words.asWritten,
    2: words.double,
  }
  return (
    <div
      role="radiogroup"
      aria-label={words.amount}
      data-testid="cook-multiplier"
      className="inline-flex rounded-[var(--radius-pill)] bg-[var(--surface-2)] p-0.5"
    >
      {COOK_MULTIPLIERS.map((multiplier) => (
        // biome-ignore lint/a11y/useSemanticElements: a segmented control, styled as one
        <button
          key={multiplier}
          type="button"
          role="radio"
          aria-checked={multiplier === value}
          aria-label={names[multiplier]}
          onClick={() => onChange(multiplier)}
          className={`h-10 min-w-[58px] rounded-[var(--radius-pill)] px-2 font-semibold tabular-nums ${
            multiplier === value
              ? 'bg-[var(--surface)] text-[var(--ink)]'
              : 'text-[var(--muted)]'
          }`}
        >
          {multiplier === 0.5 ? '½×' : `${multiplier}×`}
        </button>
      ))}
    </div>
  )
}

/** "Recipe serves 4. Reset", under the heading while servings differ. */
export function WrittenFor({
  servings,
  onReset,
}: {
  servings: number
  onReset: () => void
}) {
  const { messages } = useI18n()
  const words = messages.recipes.cook
  return (
    <p className="mx-1 mt-0 mb-2 text-footnote text-[var(--muted)]">
      {fmt(words.writtenFor, { count: servings })}{' '}
      <button
        type="button"
        onClick={onReset}
        className="-my-3 min-h-11 px-1.5 font-semibold text-[var(--accent-text)]"
      >
        {words.reset}
      </button>
    </p>
  )
}

const ROW =
  'flex w-full cursor-pointer items-start gap-3 border-0 bg-transparent p-0 pl-4 text-left font-[inherit] hover:bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ink)]'
const TEXT_COLUMN =
  'flex min-h-[var(--size-row-min)] min-w-0 flex-1 flex-col justify-center py-3.5 pr-4 [li+li_&]:border-t-[0.5px] [li+li_&]:border-[var(--hair)]'

/** The check ring: 24 px for an ingredient, 28 px holding a step's number. */
function Disc({ done, number }: { done: boolean; number?: number }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-[var(--radius-pill)] border-2 border-[var(--accent-text)] ${
        number ? 'mt-3 size-7' : 'mt-3.5 size-6'
      } ${done ? 'bg-[var(--accent-text)] text-[var(--surface)]' : 'text-[var(--ink)]'}`}
    >
      {done ? (
        <Check className="size-[15px]" strokeWidth={3.2} />
      ) : number ? (
        <span className="font-rounded text-footnote font-bold tabular-nums">
          {number}
        </span>
      ) : null}
    </span>
  )
}

function rowText(done: boolean) {
  return `text-body break-words ${done ? 'text-[var(--muted)] line-through' : 'text-[var(--ink)]'}`
}

export function CookIngredientRow({
  text,
  done,
  onToggle,
  testId,
}: {
  text: string
  done: boolean
  onToggle: () => void
  testId: string
}) {
  return (
    <li className="first:rounded-t-[var(--radius-card)] last:rounded-b-[var(--radius-card)] overflow-hidden">
      {/* biome-ignore lint/a11y/useSemanticElements: the whole row is the checkbox, as on the phone */}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        data-testid={testId}
        onClick={onToggle}
        className={ROW}
      >
        <Disc done={done} />
        <span className={TEXT_COLUMN}>
          <span className={rowText(done)}>{text}</span>
        </span>
      </button>
    </li>
  )
}

/**
 * A step: its number in the disc until checked, its text, and a chip per
 * duration under the text. The chips are their own buttons, beside the
 * step's checkbox rather than inside it.
 */
export function CookStepRow({
  number,
  text,
  done,
  durations,
  timer,
  now,
  onToggle,
  onStart,
  onStop,
}: {
  number: number
  text: string
  done: boolean
  durations: readonly StepDuration[]
  timer: CookTimer | undefined
  now: number
  onToggle: () => void
  onStart: (duration: StepDuration) => void
  onStop: () => void
}) {
  const { messages } = useI18n()
  const words = messages.recipes.cook
  return (
    <li className="first:rounded-t-[var(--radius-card)] last:rounded-b-[var(--radius-card)] overflow-hidden">
      {/* biome-ignore lint/a11y/useSemanticElements: the whole row is the checkbox, as on the phone */}
      <button
        type="button"
        role="checkbox"
        aria-checked={done}
        aria-label={fmt(words.step, { step: number, text })}
        data-testid={`cook-step-${number}`}
        onClick={onToggle}
        className={ROW}
      >
        <Disc done={done} number={number} />
        <span className={TEXT_COLUMN}>
          <span className={rowText(done)}>{text}</span>
        </span>
      </button>
      {durations.length ? (
        <div className="-mt-1 flex flex-wrap gap-2 pr-4 pb-3 pl-[56px]">
          {durations.map((duration, chip) => {
            const mine = timer?.label === duration.label ? timer : undefined
            const left = mine ? mine.endsAt - now : 0
            return (
              <button
                key={`${duration.index}-${duration.label}`}
                type="button"
                data-testid={`cook-timer-chip-${number}${chip ? `-${chip + 1}` : ''}`}
                aria-label={
                  mine
                    ? fmt(words.stopTimer, { step: number })
                    : fmt(words.startTimer, { duration: duration.label })
                }
                onClick={() => (mine ? onStop() : onStart(duration))}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-[var(--radius-pill)] pr-4 pl-3 text-subhead font-semibold tabular-nums ${
                  mine
                    ? 'bg-[var(--ink)] text-[var(--on-ink)]'
                    : 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--hair)]'
                }`}
              >
                <Timer className="size-[17px]" aria-hidden="true" />
                {mine
                  ? left > 0
                    ? timerClock(left)
                    : words.chipDone
                  : duration.label}
              </button>
            )
          })}
        </div>
      ) : null}
    </li>
  )
}

/**
 * Running timers, soonest first, kept in view while the cook scrolls. On a
 * phone they are fixed above the tabs (`MobileDock`: 62 px, 20 px up), as
 * `OutcomeBar` does; from 768 px they stick to the bottom of the recipe's own
 * column, so they line up with it beside the sidebar. A finished one says so
 * and waits for OK.
 *
 * While a timer runs and the browser has not been asked, the dock offers a
 * notification for a timer that ends in a background tab (APP-1827); after
 * a no it says the tab title will tell instead.
 */
export function CookTimerDock({
  timers,
  now,
  title,
  onStop,
  announcement,
  alerts,
  onEnableAlerts,
  onDeclineAlerts,
}: {
  timers: readonly CookTimer[]
  now: number
  title: string
  onStop: (step: number) => void
  announcement: string
  alerts: CookAlerts
  onEnableAlerts: () => void
  onDeclineAlerts: () => void
}) {
  const { messages } = useI18n()
  const words = messages.recipes.cook
  const sorted = timersBySoonest(timers)
  const finished = sorted.filter((timer) => timer.endsAt <= now)
  return (
    <>
      {/* Always in the page, so a screen reader hears a timer end: a live
          region that appears with its text already in it is not read. */}
      <p role="status" className="sr-only">
        {announcement}
      </p>
      {timers.length ? (
        <div className="pointer-events-none z-30 px-3 pt-2 max-md:fixed max-md:inset-x-0 max-md:bottom-[calc(92px+env(safe-area-inset-bottom))] md:sticky md:bottom-0 md:px-0 md:pb-[max(1rem,env(safe-area-inset-bottom))]">
          <section
            aria-label={words.timers}
            data-testid="cook-timer-dock"
            className="pointer-events-auto mx-auto max-w-[560px] overflow-hidden rounded-[26px] border-[0.5px] border-[var(--hair)] bg-[var(--surface)] shadow-lg"
          >
            {sorted.map((timer) => {
              const left = timer.endsAt - now
              const done = left <= 0
              return (
                <div
                  key={timer.step}
                  className="flex min-h-[58px] items-center gap-3 py-1.5 pr-1.5 pl-[18px] [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)]"
                >
                  <span
                    aria-hidden={!done}
                    className="min-w-[74px] font-rounded text-title-2 font-bold tabular-nums"
                  >
                    {done ? '0:00' : timerClock(left)}
                  </span>
                  <span className="min-w-0 flex-1 text-subhead">
                    {done
                      ? fmt(words.timerDone, { step: timer.step })
                      : fmt(words.timerStep, { step: timer.step })}
                    <small className="block truncate text-footnote text-[var(--muted)]">
                      {title}
                    </small>
                  </span>
                  {done ? (
                    <button
                      type="button"
                      data-testid={`cook-timer-ok-${timer.step}`}
                      onClick={() => onStop(timer.step)}
                      className="min-h-11 rounded-[var(--radius-pill)] bg-[var(--accent)] px-[18px] text-subhead font-semibold text-[var(--on-accent)] hover:opacity-90"
                    >
                      {words.ok}
                    </button>
                  ) : (
                    <button
                      type="button"
                      data-testid={`cook-timer-stop-${timer.step}`}
                      aria-label={fmt(words.stopTimer, { step: timer.step })}
                      onClick={() => onStop(timer.step)}
                      className="grid size-11 place-items-center rounded-[var(--radius-pill)] text-[var(--muted)] hover:bg-[var(--surface-2)]"
                    >
                      <X className="size-[18px]" aria-hidden="true" />
                    </button>
                  )}
                </div>
              )
            })}
            {alerts === 'ask' && finished.length < timers.length ? (
              <div
                data-testid="cook-alerts-ask"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t-[0.5px] border-[var(--hair)] py-1.5 pr-1.5 pl-[18px]"
              >
                <span className="flex min-w-0 flex-1 basis-56 items-center gap-2 text-footnote text-[var(--muted)]">
                  <Bell className="size-[15px] shrink-0" aria-hidden="true" />
                  {words.alertsAsk}
                </span>
                <span className="flex gap-1">
                  <button
                    type="button"
                    data-testid="cook-alerts-not-now"
                    onClick={onDeclineAlerts}
                    className="min-h-11 rounded-[var(--radius-pill)] px-3 text-subhead text-[var(--muted)] hover:bg-[var(--surface-2)]"
                  >
                    {words.alertsNotNow}
                  </button>
                  <button
                    type="button"
                    data-testid="cook-alerts-on"
                    onClick={onEnableAlerts}
                    className="min-h-11 rounded-[var(--radius-pill)] bg-[var(--surface-2)] px-4 text-subhead font-semibold text-[var(--ink)] hover:bg-[var(--hair)]"
                  >
                    {words.alertsOn}
                  </button>
                </span>
              </div>
            ) : alerts === 'off' || alerts === 'declined' ? (
              <div
                data-testid="cook-alerts-off"
                className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t-[0.5px] border-[var(--hair)] py-1.5 pr-1.5 pl-[18px]"
              >
                <p className="min-w-0 flex-1 basis-56 py-1 text-footnote text-[var(--muted)]">
                  {words.alertsOff}
                </p>
                {alerts === 'declined' ? (
                  <button
                    type="button"
                    data-testid="cook-alerts-on"
                    onClick={onEnableAlerts}
                    className="min-h-11 rounded-[var(--radius-pill)] bg-[var(--surface-2)] px-4 text-subhead font-semibold text-[var(--ink)] hover:bg-[var(--hair)]"
                  >
                    {words.alertsOn}
                  </button>
                ) : null}
              </div>
            ) : null}
          </section>
        </div>
      ) : null}
    </>
  )
}
