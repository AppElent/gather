import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useMessages } from '../../lib/i18n'
import { useCurrentGroup } from '../app/useCurrentGroup'
import { GroceriesOffDialog, type GroceriesOffMeal } from './GroceriesOffDialog'

interface Notice {
  message: string
  failed?: boolean
  undo?: () => void
}

interface Notices {
  show: (notice: Notice) => void
  /** The planner's one "did not work" line, unless given its own words. */
  fail: (message?: string) => void
  /**
   * Asks which of a removed or swapped dinner's groceries go too (APP-2021):
   * now, unless a planner dialog other than `from` (the one that let the
   * dish go) is open; then once no dialog is.
   */
  offerGroceries: (meal: GroceriesOffMeal, from?: object) => void
  /** The planner dialog open now, if any: a workspace reports it. */
  cover: (dialog: object | null) => void
}

const NoticesContext = createContext<Notices | null>(null)

export function useMealPlannerNotices(): Notices {
  const notices = useContext(NoticesContext)
  if (!notices) throw new Error('Meal planner notices are missing')
  return notices
}

const NOTICE_MS = 8000

/**
 * The one line that says what happened, with its Undo, and the groceries a
 * dinner taken off the plan leaves behind (APP-2021). It sits above the
 * planner's pages (the layout route), so both survive a meal's page closing:
 * removing a meal on its own page goes back to the week before the removal
 * is done.
 */
export function MealPlannerNotices({ children }: { children: ReactNode }) {
  // A Group switch takes the notice, and its Undo, with it.
  const slug = useCurrentGroup().current?.slug
  return <NoticesOf key={slug}>{children}</NoticesOf>
}

function NoticesOf({ children }: { children: ReactNode }) {
  const words = useMessages().mealPlanner
  const [notice, setNotice] = useState<Notice | null>(null)
  // The prompt, and the dialog that let its dish go (it may stay open
  // beneath the prompt): any other dialog hides the prompt, loading or not.
  const [offer, setOffer] = useState<{ meal: GroceriesOffMeal; from?: object } | null>(null)
  const closeOffer = useCallback(() => setOffer(null), [])
  // A removal or swap can finish after the person opened another dialog, or
  // after a meal's page went back to the week: the prompt then waits for that
  // dialog, by its identity, never covering it.
  const [covering, setCovering] = useState<object | null>(null)
  const coveringNow = useRef<object | null>(null)
  const [waiting, setWaiting] = useState<GroceriesOffMeal | null>(null)
  useEffect(() => {
    if (covering || !waiting) return
    setOffer({ meal: waiting })
    setWaiting(null)
  }, [covering, waiting])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [notice])

  const value = useMemo(
    () => ({
      show: setNotice,
      fail: (message: string = words.failed) =>
        setNotice({ message, failed: true }),
      offerGroceries: (meal: GroceriesOffMeal, from?: object) => {
        const open = coveringNow.current
        if (!open || open === from) setOffer({ meal, from })
        else setWaiting(meal)
      },
      cover: (dialog: object | null) => {
        coveringNow.current = dialog
        setCovering(dialog)
      },
    }),
    [words.failed],
  )

  return (
    <NoticesContext value={value}>
      {children}

      {offer ? (
        <GroceriesOffDialog
          key={`${offer.meal.id}-${offer.meal.dish}`}
          meal={offer.meal}
          hidden={covering !== null && covering !== offer.from}
          onClose={closeOffer}
          onSubmit={() => setNotice(null)}
          onDone={(message, undo) => setNotice({ message, undo })}
        />
      ) : null}

      {/* Present before anything is said, so it is read out when it is. */}
      <div
        role={notice?.failed ? 'alert' : 'status'}
        data-group="kitchen"
        className="pointer-events-none fixed inset-x-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-[60] flex justify-center md:bottom-6"
      >
        {notice ? (
          <div className="pointer-events-auto flex max-w-[560px] flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[var(--radius-card)] border-[0.5px] border-[var(--hair-strong)] bg-[var(--surface)] px-4 py-2 text-subhead text-[var(--ink)] shadow-lg">
            <span
              className={`py-1.5 ${
                notice.failed ? 'font-semibold text-[var(--danger)]' : ''
              }`}
            >
              {notice.message}
            </span>
            {notice.undo ? (
              <button
                type="button"
                onClick={() => {
                  notice.undo?.()
                  setNotice(null)
                }}
                className="min-h-[var(--size-control-min)] cursor-pointer border-0 bg-transparent px-2 font-semibold text-[var(--accent-text)]"
              >
                {words.undo}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </NoticesContext>
  )
}
