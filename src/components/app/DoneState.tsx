import type { ModuleGroup } from '@gather/core/modules'
import { Check } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

const TEXT: Record<ModuleGroup, string> = {
  kitchen: 'text-[var(--kitchen-text)]',
  home: 'text-[var(--home-text)]',
  tasting: 'text-[var(--tasting-text)]',
  money: 'text-[var(--money-text)]',
}

/**
 * Whether `done` just turned true within the same `scope` (APP-1260): the
 * moment the last thing was finished while the page was open. A page that
 * opens already done, or another week or list, is not that moment. `done` is
 * `undefined` while the data loads.
 */
export function useDoneMoment(done: boolean | undefined, scope: string) {
  const seen = useRef<{ scope: string; done: boolean } | null>(null)
  const [moment, setMoment] = useState<string | null>(null)
  useEffect(() => {
    // Still loading: nothing to start from yet. Loading another scope drops
    // the old start, so coming back to it starts again.
    if (done === undefined) {
      if (seen.current?.scope !== scope) seen.current = null
      return
    }
    const before = seen.current
    seen.current = { scope, done }
    if (!before || before.scope !== scope) {
      setMoment(null)
      return
    }
    if (done && !before.done) setMoment(scope)
  }, [done, scope])
  return moment === scope && done === true
}

/**
 * The done state's check (APP-1260), in the group's `text` before the words
 * that say what is finished ("Week planned"). At the moment it becomes done
 * (`pop`) it scales in once, unless the reader asked for reduced motion, and
 * `label` is announced. The meal planner's header uses it; Groceries' trip
 * end reuses it (APP-1255).
 */
export function DoneCheck({
  group,
  pop,
  label,
}: {
  group: ModuleGroup
  pop: boolean
  label: string
}) {
  return (
    <>
      <Check
        data-testid="done-check"
        aria-hidden="true"
        strokeWidth={2.8}
        className={`mr-1 inline size-[18px] align-[-3px] ${TEXT[group]} ${
          pop ? 'motion-safe:animate-done-pop' : ''
        }`}
      />
      {pop ? (
        <span role="status" className="sr-only">
          {label}
        </span>
      ) : null}
    </>
  )
}
