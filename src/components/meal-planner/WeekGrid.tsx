import { type MealSlot, weekdayIndex } from '@gather/core/meal-planner'
import {
  busyEvent,
  clock,
  dayTitle,
  eatersOf,
  eatingLabel,
  mealIn,
  weekdayName,
} from '@gather/core/week-menu'
import {
  draftIn,
  openEvenings,
  weekEntries,
} from '@gather/core/week-menu-plan'
import { Link } from '@tanstack/react-router'
import { Plus, Sparkles } from 'lucide-react'
import { useMemo, useState } from 'react'
import { fmt, plural, useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { ModuleTile } from '../app/ModuleTile'
import { useIsDesktop } from '../app/useMediaQuery'
import { RecipeThumbnail } from '../recipes/RecipeThumbnail'
import {
  canMoveTo,
  cardSlots,
  eatingCount,
  type PlannedMeal,
  recordLink,
  type WeekData,
} from './data'
import { useWeekDays, useWorkspace } from './MealPlannerWorkspace'

const DRAG_TYPE = 'application/x-gather-meal'

/**
 * Seven day cards. A meal drags onto another day's slot to move or swap.
 * From `lg` one bar above the grid offers the open evenings to Plan my week;
 * below it the week reads as on the phone, with two or more open evenings in
 * a row folded into one card (APP-1260).
 */
export function WeekGrid({
  selectedId,
  panelOpen,
}: {
  selectedId?: string
  panelOpen: boolean
}) {
  const { data, actions, from, today, drafts = [], open } = useWorkspace()
  const days = useWeekDays()
  const desktop = useIsDesktop()
  const [dragging, setDragging] = useState<PlannedMeal | null>(null)
  // The folded days the reader opened, for this week only.
  const [unfolded, setUnfolded] = useState<{ week: string; dates: string[] }>(
    { week: from, dates: [] },
  )
  const entries = useMemo(
    () =>
      data
        ? weekEntries(
            data,
            drafts,
            from,
            today,
            new Set(unfolded.week === from ? unfolded.dates : []),
          )
        : [],
    [data, drafts, from, today, unfolded],
  )
  if (!data) return null
  const openDays = openEvenings(data, drafts, from, today)
  const planThese = (dates: string[]) => open({ kind: 'plan', only: dates })
  const card = (date: string) => (
    <DayCard
      key={date}
      date={date}
      data={data}
      selectedId={selectedId}
      dragging={dragging}
      onDragging={setDragging}
      onDrop={(slot) => {
        if (dragging) actions.move(data, dragging, date, slot)
        setDragging(null)
      }}
    />
  )

  if (!desktop)
    return (
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-3">
        {entries.map((entry) =>
          entry.kind === 'open' ? (
            <OpenEvenings
              key={`open-${entry.dates[0]}`}
              dates={entry.dates}
              onShow={(date) =>
                setUnfolded((current) => ({
                  week: from,
                  dates: [...(current.week === from ? current.dates : []), date],
                }))
              }
              onPlan={() => planThese(entry.dates)}
            />
          ) : (
            card(entry.date)
          ),
        )}
      </div>
    )

  return (
    <>
    {openDays.length > 0 ? (
      <OpenEveningsBar dates={openDays} onPlan={() => planThese(openDays)} />
    ) : null}
    <div
      className={`grid grid-cols-[minmax(0,1fr)] items-start gap-3 ${
        // Beside the open panel two columns only fit from `xl`.
        panelOpen
          ? 'xl:grid-cols-[repeat(2,minmax(0,1fr))]'
          : 'lg:grid-cols-[repeat(2,minmax(0,1fr))]'
      }`}
    >
      {days.map(card)}
    </div>
    </>
  )
}

/** From `lg`: "3 evenings open · Wed, Thu, Fri" and Plan these, above the grid. */
function OpenEveningsBar({
  dates,
  onPlan,
}: {
  dates: string[]
  onPlan: () => void
}) {
  const { locale, messages: t } = useI18n()
  const words = t.mealPlanner
  const names = dates.map((date) => weekdayName(date, locale))
  return (
    <section
      data-testid="open-evenings"
      aria-label={plural(locale, dates.length, words.openEvenings)}
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[18px] border-[1.5px] border-dashed border-[var(--kitchen-text)] bg-[var(--surface)] px-4 py-2.5"
    >
      <Plus
        className="size-5 shrink-0 text-[var(--kitchen-text)]"
        aria-hidden="true"
      />
      <p className="m-0 min-w-[180px] flex-1 text-subhead">
        <b>{plural(locale, dates.length, words.openEvenings)}</b>
        {' · '}
        <span className="text-[var(--muted)]">{names.join(', ')}</span>
      </p>
      <button
        type="button"
        onClick={onPlan}
        aria-label={fmt(words.planTheseLabel, { days: names.join(', ') })}
        className={`${buttonClass.primary} ml-auto min-h-9 text-subhead pointer-coarse:min-h-[var(--size-control-min)]`}
      >
        <Sparkles className="size-[18px]" aria-hidden="true" />
        {words.planThese}
      </button>
    </section>
  )
}

/** Below `lg`, as on the phone: open evenings folded into one card. */
function OpenEvenings({
  dates,
  onShow,
  onPlan,
}: {
  dates: string[]
  onShow: (date: string) => void
  onPlan: () => void
}) {
  const { locale, messages: t } = useI18n()
  const words = t.mealPlanner
  const names = dates.map((date) => weekdayName(date, locale))
  return (
    <section
      data-testid="open-evenings"
      aria-label={plural(locale, dates.length, words.openEvenings)}
      className="flex flex-wrap items-center gap-3 rounded-[var(--radius-card)] border-[1.5px] border-dashed border-[var(--kitchen-text)] bg-[var(--surface)] px-4 py-3"
    >
      <div className="grid min-w-[160px] flex-1 gap-2">
        <h2 className="m-0 text-body font-semibold">
          {plural(locale, dates.length, words.openEvenings)}
        </h2>
        <div className="flex flex-wrap gap-2">
          {dates.map((date, index) => (
            <button
              key={date}
              type="button"
              aria-label={fmt(words.showDay, {
                day: dayTitle(date, locale),
              })}
              onClick={() => onShow(date)}
              className="min-h-8 cursor-pointer rounded-[var(--radius-pill)] border-0 bg-[var(--surface-2)] px-3 text-footnote font-semibold text-[var(--ink)] pointer-coarse:min-h-[var(--size-control-min)]"
            >
              <span aria-hidden="true">
                {t.mealPreferences.dayShort[weekdayIndex(date)]}{' '}
                {Number(date.slice(8))}
              </span>
              <span className="sr-only">{names[index]}</span>
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={onPlan}
        aria-label={fmt(words.planTheseLabel, { days: names.join(', ') })}
        className={buttonClass.primary}
      >
        <Sparkles className="size-[18px]" aria-hidden="true" />
        {words.planThese}
      </button>
    </section>
  )
}

function DayCard({
  date,
  data,
  selectedId,
  dragging,
  onDragging,
  onDrop,
}: {
  date: string
  data: WeekData
  selectedId?: string
  dragging: PlannedMeal | null
  onDragging: (meal: PlannedMeal | null) => void
  onDrop: (slot: MealSlot) => void
}) {
  const { locale, messages: t } = useI18n()
  const words = t.mealPlanner.web
  const { today, drafts = [] } = useWorkspace()
  const [over, setOver] = useState<MealSlot | null>(null)
  const slots = cardSlots(data, drafts, date)
  const busy = busyEvent(data.events, date)
  const isToday = date === today
  const sub = [
    isToday ? words.today : null,
    busy
      ? [busy.title, clock(busy.startMinutes)].filter(Boolean).join(' ')
      : null,
  ].filter(Boolean)

  /** The slot a drop here would fill: the meal keeps its own, as on a phone. */
  const target = (): MealSlot | null =>
    dragging && canMoveTo(data, dragging, date) ? dragging.slot : null

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: dropping is the pointer's shortcut; a meal's "Move to" buttons are the accessible path
    <section
      aria-labelledby={`day-${date}`}
      data-testid={`day-${date}`}
      onDragOver={(event) => {
        const slot = target()
        setOver(slot)
        if (!slot) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'move'
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setOver(null)
      }}
      onDrop={(event) => {
        const slot = target()
        setOver(null)
        if (!slot) return
        event.preventDefault()
        onDrop(slot)
      }}
      className="min-w-0 overflow-hidden rounded-[var(--radius-card)] bg-[var(--surface)] pt-2.5"
    >
      <div className="flex flex-wrap items-baseline gap-x-2 px-4 pb-1.5">
        <h2
          id={`day-${date}`}
          className={`m-0 text-subhead font-bold ${
            isToday ? 'text-[var(--kitchen-text)]' : 'text-[var(--ink)]'
          }`}
        >
          <span aria-hidden="true">
            {weekdayName(date, locale)} {Number(date.slice(8))}
          </span>
          <span className="sr-only">{dayTitle(date, locale)}</span>
        </h2>
        {sub.length > 0 ? (
          <p
            aria-label={
              busy
                ? [
                    isToday ? words.today : null,
                    fmt(t.mealPlanner.busyLabel, {
                      title: busy.title,
                      time: clock(busy.startMinutes),
                    }),
                  ]
                    .filter(Boolean)
                    .join(', ')
                : undefined
            }
            className="m-0 min-w-0 text-footnote text-[var(--muted)]"
          >
            {sub.join(' · ')}
          </p>
        ) : null}
      </div>
      {slots.length === 0 ? (
        <p className="m-0 border-t-[0.5px] border-[var(--hair)] px-4 py-3 text-footnote text-[var(--muted)]">
          {words.slotsOff}
        </p>
      ) : (
        <ul className="m-0 list-none p-0">
          {slots.map((slot) => (
            <SlotRow
              key={slot}
              date={date}
              slot={slot}
              data={data}
              selectedId={selectedId}
              dropping={over === slot}
              dragged={dragging}
              onDragging={onDragging}
            />
          ))}
        </ul>
      )}
    </section>
  )
}

function SlotRow({
  date,
  slot,
  data,
  selectedId,
  dropping,
  dragged,
  onDragging,
}: {
  date: string
  slot: MealSlot
  data: WeekData
  selectedId?: string
  dropping: boolean
  dragged: PlannedMeal | null
  onDragging: (meal: PlannedMeal | null) => void
}) {
  const { locale, messages: t } = useI18n()
  const words = t.mealPlanner
  const { from, drafts = [], open } = useWorkspace()
  const desktop = useIsDesktop()
  const meal = mealIn(data.meals, date, slot)
  const draft = meal ? undefined : draftIn(drafts, date, slot)
  const record = meal ?? draft
  const selected = record !== undefined && record._id === selectedId
  const day = dayTitle(date, locale)
  const count = eatingCount(data, date, slot, meal)
  const eaters = eatersOf(data, date, slot, meal?.eaterIds)
  const rowClass =
    'flex min-h-12 w-full items-center gap-2 px-4 py-2 text-left text-inherit no-underline focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--ink)] pointer-coarse:min-h-[var(--size-row-min)]'
  const label = (
    <span className="w-[72px] shrink-0 text-footnote text-[var(--muted)]">
      {words.slots[slot]}
    </span>
  )

  return (
    <li
      data-slot={slot}
      draggable={Boolean(meal)}
      onDragStart={(event) => {
        if (!meal) return
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(DRAG_TYPE, meal._id)
        onDragging(meal)
      }}
      onDragEnd={() => onDragging(null)}
      className={`border-t-[0.5px] border-[var(--hair)] ${
        selected ? 'bg-[var(--surface-2)]' : ''
      } ${
        dropping
          ? 'bg-[var(--surface-2)] outline-2 outline-offset-[-2px] outline-[var(--kitchen-text)] outline-dashed'
          : ''
      } ${meal ? 'cursor-grab' : ''} ${
        meal && dragged?._id === meal._id ? 'opacity-50' : ''
      }`}
    >
      {record ? (
        <Link
          {...recordLink(
            { kind: meal ? 'meal' : 'draft', id: record._id },
            from,
            desktop,
          )}
          draggable={false}
          aria-current={selected ? 'true' : undefined}
          aria-label={
            meal
              ? `${fmt(words.web.rowLabel, {
                  slot: words.slots[slot],
                  day,
                  title: record.title,
                })}. ${eatingLabel(data.members, eaters, words, locale)}`
              : fmt(words.web.draftRowLabel, {
                  slot: words.slots[slot],
                  day,
                  title: record.title,
                })
          }
          className={rowClass}
        >
          {label}
          {meal ? (
            meal.recipeId ? (
              <RecipeThumbnail
                src={meal.imageUrl}
                title={meal.title}
                className="size-9 shrink-0"
              />
            ) : (
              <span aria-hidden="true" className="shrink-0">
                <ModuleTile group="kitchen" icon="Utensils" size="s" />
              </span>
            )
          ) : null}
          <span className="grid min-w-0 flex-1">
            <span
              className={`text-subhead break-words ${
                selected ? 'font-semibold' : ''
              } ${draft ? 'italic' : ''}`}
            >
              {record.title}
            </span>
            {meal?.prepMinutes ? (
              <span className="text-footnote text-[var(--muted)]">
                {fmt(words.minutes, { minutes: meal.prepMinutes })}
              </span>
            ) : null}
          </span>
          {draft ? (
            <span className="shrink-0 rounded-[var(--radius-pill)] border border-dashed border-[var(--kitchen-text)] px-2 py-0.5 text-xs font-semibold text-[var(--kitchen-text)]">
              {words.web.pill}
            </span>
          ) : null}
          <span
            title={plural(locale, count, words.people)}
            className="shrink-0 text-footnote text-[var(--muted)] tabular-nums"
          >
            {count}
          </span>
        </Link>
      ) : (
        <button
          type="button"
          aria-label={fmt(words.web.chooseSomethingLabel, {
            slot: words.slots[slot],
            day,
          })}
          onClick={() => open({ kind: 'pick', date, slot })}
          className={`${rowClass} cursor-pointer border-0 bg-transparent`}
        >
          {label}
          <span className="text-subhead text-[var(--muted)]">
            {words.web.chooseSomething}
          </span>
        </button>
      )}
    </li>
  )
}
