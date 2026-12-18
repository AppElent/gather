import { moduleById } from '@gather/core/modules'
import { Link } from '@tanstack/react-router'
import { Check, ChevronRight } from 'lucide-react'
import type { AppLink } from '../../lib/links'
import { Tile } from './StartParts'

/**
 * The household's day on Start (APP-1253, designs/home/home-day_final.md),
 * drawn from the phone's Home in the web's tokens: Tonight on the kitchen
 * wash, and a new Group's setup card. The groceries line is a `LinkRow`.
 */

/** Tonight without a photo shows the Meal planner's tile, never a stand-in picture. */
const MEALS = moduleById('meal-planner')

/** Tonight's planned dinner: one link, to its recipe or the meal itself. */
export function TonightCard({
  title,
  meta,
  imageUrl,
  link,
}: {
  title: string
  meta: string
  imageUrl: string | null
  link: AppLink
}) {
  return (
    <Link
      {...link}
      data-testid="start-tonight"
      className="flex min-h-[80px] items-center gap-3 rounded-[var(--radius-card)] bg-[var(--kitchen-wash)] p-3 text-[var(--ink)] no-underline hover:text-[var(--ink)]"
    >
      {imageUrl ? (
        <img
          src={imageUrl}
          alt=""
          className="h-14 w-14 shrink-0 rounded-[var(--radius-tile-m)] object-cover"
        />
      ) : (
        <span className="grid h-14 w-14 shrink-0 place-items-center">
          {MEALS ? <Tile group={MEALS.group} icon={MEALS.icon} size="m" /> : null}
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-headline font-semibold wrap-anywhere">
          {title}
        </span>
        {meta ? (
          <span className="text-footnote text-[var(--muted)]">{meta}</span>
        ) : null}
      </span>
      <ChevronRight
        aria-hidden="true"
        className="h-4 w-4 shrink-0 text-[var(--muted)]"
      />
    </Link>
  )
}

/** Nothing planned tonight: one sentence and the way to choose. */
export function TonightEmpty({
  label,
  action,
}: {
  label: string
  action: { label: string; link: AppLink }
}) {
  return (
    <div
      data-testid="start-tonight"
      className="flex min-h-[80px] flex-wrap items-center gap-3 rounded-[var(--radius-card)] bg-[var(--kitchen-wash)] p-3 text-[var(--ink)]"
    >
      {MEALS ? <Tile group={MEALS.group} icon={MEALS.icon} size="m" /> : null}
      <p className="m-0 min-w-0 flex-1 text-body">{label}</p>
      <Link
        {...action.link}
        data-group="kitchen"
        className="inline-flex min-h-11 items-center rounded-[var(--radius-pill)] bg-[var(--accent)] px-[18px] text-subhead font-semibold text-[var(--on-accent)] no-underline hover:text-[var(--on-accent)]"
      >
        {action.label}
      </Link>
    </div>
  )
}

export interface SetupRow {
  id: string
  title: string
  detail: string
  done: boolean
  link: AppLink
}

/**
 * A new Group's first steps. Each ticks itself when its data exists; a done
 * step is struck through and no longer a link. Hide puts the card away for
 * this Member, on every device.
 */
export function SetupCard({
  title,
  progress,
  hide,
  doneLabel,
  rows,
}: {
  title: string
  progress: string
  hide: { label: string; accessibleLabel: string; onHide: () => void }
  doneLabel: string
  rows: readonly SetupRow[]
}) {
  return (
    <section
      aria-labelledby="start-setup"
      data-testid="start-setup"
      className="grid gap-1 rounded-[var(--radius-card)] bg-[var(--surface)] px-4 pt-3.5 pb-1.5"
    >
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2
            id="start-setup"
            className="m-0 font-rounded text-headline font-bold text-[var(--ink)] wrap-anywhere"
          >
            {title}
          </h2>
          <p className="m-0 text-footnote text-[var(--muted)]">{progress}</p>
        </div>
        <button
          type="button"
          aria-label={hide.accessibleLabel}
          onClick={hide.onHide}
          className="min-h-11 shrink-0 rounded-[var(--radius-pill)] px-2 text-subhead font-semibold text-[var(--ink)] hover:underline"
        >
          {hide.label}
        </button>
      </div>
      <ul className="m-0 list-none p-0 [&>li+li]:border-t [&>li+li]:border-[var(--hair)]">
        {rows.map((row) => (
          <li key={row.id}>
            {row.done ? (
              <div className="flex min-h-[var(--size-row-min)] items-center gap-3 py-1.5">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[var(--ink)] text-[var(--on-ink)]">
                  <Check aria-hidden="true" className="h-3.5 w-3.5" />
                </span>
                <span className="text-subhead text-[var(--muted)] line-through">
                  {row.title}
                </span>
                <span className="sr-only">{doneLabel}</span>
              </div>
            ) : (
              <Link
                {...row.link}
                className="flex min-h-[var(--size-row-min)] items-center gap-3 py-1.5 text-[var(--ink)] no-underline hover:text-[var(--ink)]"
              >
                <span
                  aria-hidden="true"
                  className="h-6 w-6 shrink-0 rounded-full border-2 border-[var(--hair-strong)]"
                />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="text-subhead wrap-anywhere">{row.title}</span>
                  <span className="text-footnote text-[var(--muted)]">
                    {row.detail}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 text-[var(--hair-strong)]"
                />
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
