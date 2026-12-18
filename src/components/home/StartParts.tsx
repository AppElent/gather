import type { CalendarColor } from '@gather/core/calendar'
import { splitAtNow } from '@gather/core/home-day'
import type { ModuleGroup } from '@gather/core/modules'
import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import type { AppLink } from '../../lib/links'
import { Icon } from '../app/Icon'
import { COLOR_BAR } from '../calendar/colors'

/**
 * The pieces of Start, drawn from the phone's Home components
 * (`apps/mobile/src/ui/now-card.tsx`, `today-rail.tsx`, `pinned-card.tsx`,
 * `inset-list.tsx`) in the web's tokens. Group colour sits only on tiles, the
 * Now card's wash and button, and the pinned cards (DESIGN_SYSTEM.md, Web).
 */

/**
 * A group's fill comes from the stylesheet: `data-group` points `--accent` and
 * `--on-accent` at that group's `fill` and `on` (src/styles.css), so no
 * component names a fill itself. The wash is spelled out whole per group so
 * Tailwind's scanner finds it.
 */
const FILL =
  'bg-[var(--accent)] text-[var(--on-accent)] hover:text-[var(--on-accent)]'

const WASH = {
  kitchen: 'bg-[var(--kitchen-wash)]',
  home: 'bg-[var(--home-wash)]',
  tasting: 'bg-[var(--tasting-wash)]',
  money: 'bg-[var(--money-wash)]',
} as const satisfies Record<ModuleGroup, string>

const TILE = {
  s: 'h-[var(--size-tile-s)] w-[var(--size-tile-s)] rounded-[var(--radius-tile-s)]',
  m: 'h-[var(--size-tile-m)] w-[var(--size-tile-m)] rounded-[var(--radius-tile-m)]',
} as const

/**
 * A Module's squircle in its group fill. A past rail item's tile is quiet
 * instead: `surface-2` with a `muted` glyph, never faded.
 */
export function Tile({
  group,
  icon,
  size = 's',
  past = false,
}: {
  group: ModuleGroup
  icon: string
  size?: keyof typeof TILE
  past?: boolean
}) {
  const colours = past
    ? 'bg-[var(--surface-2)] text-[var(--muted)]'
    : FILL
  return (
    <span
      aria-hidden="true"
      data-group={past ? undefined : group}
      className={`grid shrink-0 place-items-center ${TILE[size]} ${colours}`}
    >
      <Icon name={icon} className={size === 'm' ? 'h-5 w-5' : 'h-4 w-4'} />
    </span>
  )
}

/** A section's title-2 heading, as on the phone's Home. */
export function StartHeading({
  id,
  children,
}: {
  id: string
  children: ReactNode
}) {
  return (
    <h2
      id={id}
      className="mx-1 my-0 font-rounded text-title-2 font-bold text-[var(--ink)]"
    >
      {children}
    </h2>
  )
}

/**
 * A `surface` card holding rows separated by hairlines inset to the text.
 * Local until APP-639's shared inset list lands in `src/components/app/`.
 */
export function InsetList({
  children,
  label,
}: {
  children: ReactNode
  label?: string
}) {
  return (
    <ul
      aria-label={label}
      className="m-0 list-none overflow-hidden rounded-[var(--radius-card)] bg-[var(--surface)] p-0 [&>li+li>*]:border-t [&>li+li>*]:border-[var(--hair)]"
    >
      {children}
    </ul>
  )
}

/**
 * The one fact the household opened Start for, with the action that answers
 * it: shown only while something is due or overdue, and never more than one.
 * The value stays `ink`; the group's colour is the wash, the tile and the
 * button.
 */
export function NowCard({
  group,
  icon,
  caption,
  value,
  detail,
  action,
}: {
  group: ModuleGroup
  icon: string
  caption: string
  value: string
  detail?: string
  action: { label: string; link: AppLink }
}) {
  return (
    <section
      aria-label={caption}
      data-testid="start-now"
      className={`grid gap-2.5 rounded-[26px] ${WASH[group]} p-4 text-[var(--ink)] lg:px-[18px] lg:pt-[18px] lg:pb-4`}
    >
      <p className="m-0 flex items-center gap-3 text-subhead font-semibold">
        <Tile group={group} icon={icon} size="m" />
        {caption}
      </p>
      <p className="m-0 flex flex-wrap items-baseline gap-x-2.5">
        <span className="font-rounded text-[44px] leading-[48px] font-extrabold tabular-nums">
          {value}
        </span>
        {detail ? (
          <span className="min-w-0 text-subhead text-[var(--muted)] wrap-anywhere">
            {detail}
          </span>
        ) : null}
      </p>
      <div>
        <Link
          {...action.link}
          data-group={group}
          className={`inline-flex min-h-12 w-full items-center justify-center rounded-[var(--radius-pill)] ${FILL} px-[22px] text-[17px] font-semibold no-underline lg:min-h-11 lg:w-auto`}
        >
          {action.label}
        </Link>
      </div>
    </section>
  )
}

export interface RailItem {
  id: string
  /** Minutes after midnight in the Group's zone: where it sits on the rail. */
  minutes: number
  /** `HH:MM`, 24-hour. */
  time: string
  title: string
  /** A second line: an event's place. */
  detail?: string
  /** A logged entry's Module tile. */
  tile?: { group: ModuleGroup; icon: string }
  /** An event's calendar colour, drawn as a bar in place of a tile. */
  bar?: CalendarColor
  /** Where the row opens: an event's page. */
  link?: AppLink
}

export type RailRow =
  | { kind: 'item'; item: RailItem; past: boolean }
  | { kind: 'now' }

/**
 * The rail's order: everything earliest first, past items before the Now
 * capsule and upcoming items after it. Something at the current minute is
 * past. The capsule is always there, even on a rail with nothing before it,
 * because it is where the reader stands.
 */
export function railRows(items: readonly RailItem[], now: number): RailRow[] {
  const { past, upcoming } = splitAtNow(items, now)
  return [
    ...past.map((item): RailRow => ({ kind: 'item', item, past: true })),
    { kind: 'now' },
    ...upcoming.map((item): RailRow => ({ kind: 'item', item, past: false })),
  ]
}

/**
 * Today's timed events on one axis: past items muted, the "Now · HH:MM" ink
 * capsule, then upcoming items in ink 600. A logged entry sits on its
 * Module's tile; a calendar event on its calendar's colour bar, with its
 * place under it, and opens its page. All-day events are one line above the
 * axis (`allDay`). The capsule is decorative for a screen reader: the header
 * already says what day it is.
 */
export function TodayRail({
  items,
  now,
  nowLabel,
  allDay,
}: {
  items: readonly RailItem[]
  /** Minutes after midnight, as `RailItem.minutes`. */
  now: number
  nowLabel: string
  /** All-day events; `label` is the chip's name for a screen reader. */
  allDay?: readonly {
    id: string
    title: string
    label: string
    bar: CalendarColor
    link: AppLink
  }[]
}) {
  return (
    <div
      data-testid="start-rail"
      className="overflow-hidden rounded-[var(--radius-card)] bg-[var(--surface)]"
    >
      {allDay && allDay.length > 0 ? (
        <ul
          data-testid="start-all-day"
          className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 border-b border-[var(--hair)] px-4 py-2.5"
        >
          {allDay.map((event) => (
            <li key={event.id} className="min-w-0">
              <Link
                {...event.link}
                aria-label={event.label}
                className="flex min-h-6 items-center gap-2 text-subhead text-[var(--ink)] no-underline hover:underline"
              >
                <span
                  aria-hidden="true"
                  className={`h-4 w-1 shrink-0 rounded-[var(--radius-pill)] ${COLOR_BAR[event.bar]}`}
                />
                <span className="wrap-anywhere">{event.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      <ol className="m-0 list-none px-0 py-1.5">
        {railRows(items, now).map((row) =>
          row.kind === 'now' ? (
            <li
              key="now"
              aria-hidden="true"
              data-rail="now"
              className="px-4 py-1.5"
            >
              <span className="ml-[54px] inline-block rounded-[var(--radius-pill)] bg-[var(--ink)] px-2.5 py-[3px] text-footnote font-bold text-[var(--on-ink)] tabular-nums">
                {nowLabel}
              </span>
            </li>
          ) : (
            <RailItemRow key={row.item.id} item={row.item} past={row.past} />
          ),
        )}
      </ol>
    </div>
  )
}

function RailItemRow({ item, past }: { item: RailItem; past: boolean }) {
  const body = (
    <>
      <time
        dateTime={item.time}
        className="w-11 shrink-0 text-footnote font-normal text-[var(--muted)] tabular-nums"
      >
        {item.time}
      </time>
      <span className="grid w-[var(--size-tile-s)] shrink-0 place-items-center self-stretch py-1.5">
        {item.bar ? (
          <span
            aria-hidden="true"
            className={`h-full min-h-7 w-1 rounded-[var(--radius-pill)] ${COLOR_BAR[item.bar]}`}
          />
        ) : item.tile ? (
          <Tile group={item.tile.group} icon={item.tile.icon} past={past} />
        ) : null}
      </span>
      <span className="flex min-w-0 flex-1 flex-col py-2">
        <span className="text-subhead wrap-anywhere">{item.title}</span>
        {item.detail ? (
          <span className="text-footnote font-normal text-[var(--muted)] wrap-anywhere">
            {item.detail}
          </span>
        ) : null}
      </span>
    </>
  )
  const tone = past
    ? 'text-[var(--muted)] hover:text-[var(--muted)]'
    : 'font-semibold text-[var(--ink)] hover:text-[var(--ink)]'
  return (
    <li data-rail={past ? 'past' : 'upcoming'}>
      {item.link ? (
        <Link
          {...item.link}
          className={`flex min-h-11 items-center gap-3 px-4 no-underline hover:bg-[var(--surface-2)] ${tone}`}
        >
          {body}
        </Link>
      ) : (
        <div className={`flex min-h-11 items-center gap-3 px-4 ${tone}`}>
          {body}
        </div>
      )}
    </li>
  )
}

/** One row of an inset list that opens somewhere: at least 52 px tall. */
export function LinkRow({
  link,
  leading,
  title,
  meta,
}: {
  link: AppLink
  leading: ReactNode
  title: ReactNode
  meta?: ReactNode
}) {
  return (
    <li>
      <Link
        {...link}
        className="mx-4 flex min-h-[var(--size-row-min)] items-center gap-3 py-1.5 text-[var(--ink)] no-underline hover:text-[var(--ink)]"
      >
        {leading}
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-subhead wrap-anywhere">{title}</span>
          {meta ? (
            <span className="text-footnote text-[var(--muted)]">{meta}</span>
          ) : null}
        </span>
        <ChevronRight
          aria-hidden="true"
          className="h-4 w-4 shrink-0 text-[var(--hair-strong)]"
        />
      </Link>
    </li>
  )
}

/**
 * A photo-less pinned card in its group fill: the glyph at the top, the
 * Module's name in `card-label` at the bottom.
 */
export function PinnedCard({
  group,
  icon,
  label,
  link,
}: {
  group: ModuleGroup
  icon: string
  label: string
  link: AppLink
}) {
  return (
    <li className="min-w-0">
      <Link
        {...link}
        data-group={group}
        className={`flex h-32 flex-col justify-between rounded-[var(--radius-card)] ${FILL} p-3 no-underline`}
      >
        <Icon name={icon} className="h-[22px] w-[22px]" />
        {/* Hyphenated in the page's language, never broken mid-word:
            "Maaltijd-planner", not "Maaltijdpla / nner". */}
        <span className="font-rounded text-[17px] leading-[21px] font-bold hyphens-auto [overflow-wrap:break-word]">
          {label}
        </span>
      </Link>
    </li>
  )
}
