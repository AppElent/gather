/**
 * Point at a bar chart for one bar's value (APP-1314,
 * `designs/energy/chart-callout_final.md`): every Energy bar chart draws its
 * bars inside this, and the words come from `@gather/core/energy-present`, so
 * the phone says the same.
 *
 * The chart is one `role="slider"` element whose label is the answer in words
 * and whose value is the selected bar in words. Hover shows a bar's callout
 * and leaving hides it unless a click pinned it; a tap pins it. With the
 * keyboard, focus lands on the running bar (or the last with data), ← → step,
 * Home / End go to the ends and Esc closes. The bars and the visible callout
 * are hidden from screen readers: the slider says the same.
 *
 * A pinned bar lets go on a click anywhere else and when focus moves on, so a
 * page never shows two. A chart whose period or unit can change takes that as
 * its `key`, so a change closes it too.
 */
import type { EnergyChartValues } from '@gather/core/energy-present'
import {
  createContext,
  type KeyboardEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

/** How far the callout may reach into the card's padding beside the plot. */
const EDGE = 4
const DIMMED = 0.32
/**
 * How far a callout centred on `centre` (0–1 of the chart) must move to stay
 * inside a chart of `chart` px.
 */
export function calloutShift(chart: number, width: number, centre: number) {
  const left = centre * chart - width / 2
  const room = Math.max(0, chart - width)
  return Math.min(Math.max(left, 0), room) - left
}

const ChartHeadContext = createContext<(covered: boolean) => void>(() => {})

/** Every bar but the shown one steps back. */
export const barOpacity = (shown: number | null, index: number) =>
  shown === null || shown === index ? undefined : DIMMED

/**
 * A chart card's header with the chart under it. A shown callout covers the
 * header, so it fades out and the chart stays where it is.
 */
export function ChartHead({
  title,
  aside,
  children,
}: {
  title: string
  /** At the right: the unit, a switch or where the card leads. */
  aside?: ReactNode
  children: ReactNode
}) {
  const [covered, setCovered] = useState(false)
  return (
    <ChartHeadContext value={setCovered}>
      <div
        className={`flex min-h-9 items-center justify-between gap-3 transition-opacity duration-[120ms] motion-reduce:transition-none ${covered ? 'pointer-events-none opacity-0' : ''}`}
      >
        <h3 className="m-0 text-base font-semibold">{title}</h3>
        {aside}
      </div>
      {children}
    </ChartHeadContext>
  )
}

export function ChartSlider({
  values,
  label,
  gap,
  lineEnd,
  children,
  testId,
}: {
  /** What each bar says. */
  values: EnergyChartValues
  /** The answer in words: the slider's name. */
  label: string
  /** Between two columns, in px, so a column's middle is its bar's. */
  gap: number
  /** Where the line from the callout ends, in px from the plot's top. */
  lineEnd: (index: number) => number
  children: (shown: number | null) => ReactNode
  testId?: string
}) {
  const [pinned, setPinned] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [shift, setShift] = useState(0)
  const chart = useRef<HTMLDivElement>(null)
  const calloutBox = useRef<HTMLDivElement>(null)
  // A click focuses the chart too; only keyboard focus picks the first bar.
  const pointing = useRef(false)
  const setCovered = useContext(ChartHeadContext)

  const { count, firstFocus } = values
  const last = count - 1
  // A period with fewer bars has no bar at the old place.
  const within = (index: number | null) =>
    index !== null && index <= last ? index : null
  const selected = within(pinned)
  const shown = within(hover) ?? selected
  const callout = shown === null ? null : values.at(shown)
  const isShown = callout !== null

  useEffect(() => {
    setCovered(isShown)
    return () => setCovered(false)
  }, [isShown, setCovered])

  // Keep the label inside the card as its text or the plot width changes.
  useLayoutEffect(() => {
    const plot = chart.current
    const box = calloutBox.current
    if (!plot || !box || shown === null) return
    const measure = () => {
      const width = plot.clientWidth
      const centre = ((width + gap) * (shown + 0.5)) / count - gap / 2
      const room = width + 2 * EDGE
      setShift(calloutShift(room, box.offsetWidth, (centre + EDGE) / room))
    }
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(plot)
    observer.observe(box)
    return () => observer.disconnect()
  }, [shown, count, gap])

  const isHovered = hover !== null
  useEffect(() => {
    if (!isHovered) return
    const close = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setHover(null)
    }
    document.addEventListener('keydown', close)
    return () => document.removeEventListener('keydown', close)
  }, [isHovered])

  const isPinned = selected !== null
  useEffect(() => {
    if (!isPinned) return
    // iOS may skip click on plain text. Keyboard activation emits only click.
    const onPointerUp = (event: MouseEvent) => {
      if (!chart.current?.contains(event.target as Node)) setPinned(null)
    }
    document.addEventListener('pointerup', onPointerUp)
    document.addEventListener('click', onPointerUp, true)
    return () => {
      document.removeEventListener('pointerup', onPointerUp)
      document.removeEventListener('click', onPointerUp, true)
    }
  }, [isPinned])

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = (by: number) =>
      selected === null
        ? firstFocus
        : Math.min(last, Math.max(0, selected + by))
    let next: number | null
    switch (event.key) {
      case 'ArrowLeft':
      case 'ArrowDown':
        next = step(-1)
        break
      case 'ArrowRight':
      case 'ArrowUp':
        next = step(1)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = last
        break
      case 'Escape':
        if (!isShown) return
        next = null
        break
      default:
        return
    }
    event.preventDefault()
    setHover(null)
    setPinned(next)
  }

  const centre =
    shown === null
      ? ''
      : `((100% + ${gap}px) * ${(shown + 0.5) / count} - ${gap / 2}px)`

  return (
    // biome-ignore lint/a11y/useSemanticElements: a chart has no native slider element; the role carries the keyboard model.
    <div
      ref={chart}
      data-testid={testId}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={selected ?? undefined}
      aria-valuetext={
        selected === null ? undefined : values.at(selected)?.spoken
      }
      onKeyDown={onKeyDown}
      onPointerDown={() => {
        pointing.current = true
      }}
      onFocus={() => {
        if (!pointing.current && selected === null && count > 0) {
          setPinned(firstFocus)
        }
        pointing.current = false
      }}
      onBlur={() => {
        pointing.current = false
        // Another window on top takes the focus too, but gives it back.
        if (document.activeElement !== chart.current) setPinned(null)
      }}
      onPointerLeave={() => setHover(null)}
      className="relative rounded-[var(--radius-control)] outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink)] focus-visible:ring-offset-4 focus-visible:ring-offset-[var(--surface)]"
    >
      <div aria-hidden="true">{children(shown)}</div>
      {callout && shown !== null ? (
        <>
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-0 w-px -translate-x-1/2 bg-[var(--ink)]"
            style={{
              left: `calc${centre}`,
              height: Math.max(0, lineEnd(shown)),
            }}
          />
          <div
            ref={calloutBox}
            aria-hidden="true"
            data-testid={testId ? `${testId}-callout` : undefined}
            className="pointer-events-none absolute bottom-full z-10 grid w-max max-w-[calc(100%+8px)] rounded-[12px] bg-[var(--surface-2)] px-2.5 py-1.5 text-left text-[var(--ink)] tabular-nums"
            style={{
              left: `calc${centre}`,
              transform: `translateX(calc(-50% + ${shift}px))`,
            }}
          >
            <span className="font-rounded text-[17px] font-bold leading-[21px]">
              {callout.parts.map((part, index) =>
                part.quiet ? (
                  <span
                    key={index}
                    className="text-[13px] font-semibold text-[var(--muted)]"
                  >
                    {part.text}
                  </span>
                ) : (
                  part.text
                ),
              )}
            </span>
            <span className="text-[13px] leading-[18px] text-[var(--muted)]">
              {callout.period}
            </span>
          </div>
        </>
      ) : null}
      {/* A column per bar, half the gap wide on both sides of it. */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 flex"
        style={{ left: -gap / 2, right: -gap / 2 }}
      >
        {Array.from({ length: count }, (_, index) => (
          // biome-ignore lint/a11y/noStaticElementInteractions: the slider around the columns is the keyboard and screen reader route.
          // biome-ignore lint/a11y/useKeyWithClickEvents: the slider around the columns handles the keys.
          <span
            key={index}
            data-column={index}
            onPointerEnter={(event) => {
              // A finger has no hover; its tap pins the bar.
              if (event.pointerType !== 'touch') setHover(index)
            }}
            onClick={() => {
              if (selected === index) setHover(null)
              setPinned(selected === index ? null : index)
            }}
            className="min-w-0 flex-1 cursor-pointer"
          />
        ))}
      </div>
    </div>
  )
}
