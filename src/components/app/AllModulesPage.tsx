import type { ModuleDef } from '@gather/core/modules'
import { MODULE_GROUPS, modulesByGroup, moduleText } from '@gather/core/modules'
import {
  movePin,
  pinnedModuleIds,

  togglePin,
} from '@gather/core/pins'
import { useMutation, useQuery } from 'convex/react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { fmt, useMessages } from '../../lib/i18n'
import { moduleLink } from '../../lib/links'
import { onWebNav, reorderWebPins, webPins } from '../../lib/webPins'
import { buttonClass } from './buttons'
import { InsetList, InsetRow, SectionFooter, SectionLabel } from './InsetList'
import { ModuleTile } from './ModuleTile'
import { RowMenu } from './RowMenu'
import { useRequiredCurrentGroup } from './useCurrentGroup'

/**
 * Every Module in this Group, pinned or not.
 *
 * This is what makes a large Module count tolerable without any Group ever
 * enabling or disabling one: everything is here, always, and Pins only decide
 * what you personally see first. It is a page rather than a sidebar section so
 * that the desktop sidebar and the mobile dock can end in the same place.
 *
 * Each Module appears once (APP-1262): a pinned one only under Your pins,
 * where Unpin lives in its row's `⋯` menu and the arrows that move it appear
 * in Reorder mode (web-shell_final.md, "Module page"); the rest sit in their
 * groups with a Pin button, and unpinning puts a Module back in its group.
 */
export function AllModulesPage() {
  const { slug: groupSlug } = useRequiredCurrentGroup()
  const messages = useMessages()
  const { allModules } = messages.shell
  const { loading } = messages.common.errors
  // This Group's pins, not the reader's everywhere-pins (ADR-0005) — the page
  // is inside a Group and every pin it shows or writes is about that one.
  const pins = useQuery(api.users.myPins, { groupSlug })
  const savePins = useMutation(api.users.setPins)

  // Until the answer arrives, showing the default would be showing somebody
  // else's pins — an empty list and disabled buttons is the honest state.
  const loaded = pins !== undefined
  const stored = loaded ? pinnedModuleIds(pins ?? undefined) : []
  const pinned = loaded ? webPins(stored) : []
  const ids=pinned.map(module=>module.id)
  const byGroup = modulesByGroup()

  // What a screen reader says after a move: the arrow keeps focus, so
  // nothing else tells it the module went anywhere.
  const [announcement, setAnnouncement] = useState('')
  const [reorderMode, setReorderMode] = useState(false)
  // One pin has no order, and the Done button goes with the second one.
  const reordering = reorderMode && pinned.length > 1
  if (reorderMode && loaded && !reordering) setReorderMode(false)
  // The arrow to focus once a move lands a pin at an end, where the one just
  // pressed turns disabled and would drop focus to the page. The pins come
  // back from Convex, so this waits for the pressed arrow to turn disabled.
  const [focusNext, setFocusNext] = useState<string | null>(null)
  const order = ids.join(',')
  useEffect(() => {
    if (!focusNext || !order) return
    const [id, direction] = focusNext.split(':')
    const pressed = document.querySelector<HTMLButtonElement>(
      `[data-move="${id}:${direction === 'up' ? 'down' : 'up'}"]`,
    )
    if (!pressed?.disabled) return
    document
      .querySelector<HTMLButtonElement>(`[data-move="${focusNext}"]`)
      ?.focus()
    setFocusNext(null)
  }, [focusNext, order])

  // Unpinning takes the row, and the focus on its menu, out of the pinned
  // list once Convex answers. Focus moves to the pin that took its place, the
  // last one, or with none left the Module's own row below.
  const pageRef = useRef<HTMLDivElement>(null)
  const [unpinned, setUnpinned] = useState<{ id: string; at: number } | null>(
    null,
  )
  useEffect(() => {
    if (!unpinned || !loaded) return
    const left = order === '' ? [] : order.split(',')
    if (left.includes(unpinned.id)) return
    setUnpinned(null)
    // Still somewhere (its row below, or wherever the reader went since).
    if (document.activeElement !== document.body) return
    const row =
      left.length > 0
        ? `[data-pin="${left[Math.min(unpinned.at, left.length - 1)]}"]`
        : `[data-module="${unpinned.id}"]`
    pageRef.current
      ?.querySelector<HTMLElement>(
        left.length > 0 ? `${row} [data-row-menu]` : `${row} button`,
      )
      ?.focus()
  }, [unpinned, loaded, order])

  // Pinning takes the Module's row, and the focus on its Pin button, out of
  // its group once Convex answers. Focus moves to the Module's new pin.
  const [pinnedNow, setPinnedNow] = useState<string | null>(null)
  useEffect(() => {
    if (!pinnedNow || !order.split(',').includes(pinnedNow)) return
    setPinnedNow(null)
    if (document.activeElement !== document.body) return
    pageRef.current
      ?.querySelector<HTMLElement>(`[data-pin="${pinnedNow}"] [data-row-menu]`)
      ?.focus()
  }, [pinnedNow, order])

  // One change at a time: each is built from the pins Convex last sent, so a
  // second change before the first lands would overwrite it. Pins, unpins
  // and moves all go through here.
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const write = (next: string[], onFail?: () => void) => {
    setAnnouncement('')
    setFailed(false)
    setSaving(true)
    savePins({ groupSlug, moduleIds: next })
      .catch(() => {
        // A refused change leaves its row, so there is no focus to move later.
        setUnpinned(null)
        setPinnedNow(null)
        setFocusNext(null)
        onFail?.()
        setFailed(true)
      })
      .finally(() => setSaving(false))
  }

  const move = (module: ModuleDef, direction: 'up' | 'down') => {
    if (saving) return
    const next = movePin(ids, module.id, direction)
    const at = next.indexOf(module.id)
    write(reorderWebPins(stored, next), () => setAnnouncement(''))
    if (direction === 'up' && at === 0) setFocusNext(`${module.id}:down`)
    if (direction === 'down' && at === next.length - 1) {
      setFocusNext(`${module.id}:up`)
    }
    setAnnouncement(
      fmt(allModules.moved, {
        module: moduleText(module, messages).label,
        position: at + 1,
        total: next.length,
      }),
    )
  }

  const label = (module: ModuleDef) => moduleText(module, messages).label
  const unpinAction = (module: ModuleDef) => ({
    id: 'unpin',
    label: allModules.unpin,
    // Disabled while a change saves, as the arrows and the Pin button are.
    disabled: saving,
    onSelect: () => {
      if (saving) return
      setUnpinned({ id: module.id, at: ids.indexOf(module.id) })
      write(togglePin(stored, module.id))
    },
  })
  const pin = (module: ModuleDef) => {
    if (saving) return
    // Reorder mode hides the row menus, and focus goes to the new pin's menu.
    setReorderMode(false)
    setPinnedNow(module.id)
    write(togglePin(stored, module.id))
  }

  return (
    <div ref={pageRef} className="mx-auto grid max-w-3xl gap-6">
      <header>
        <h1 className="m-0 font-rounded text-large-title font-bold">
          {allModules.title}
        </h1>
        <p className="mt-1 mb-0 text-subhead text-[var(--muted)]">
          {allModules.intro}
        </p>
      </header>

      <section aria-labelledby="pins-heading">
        <SectionLabel
          id="pins-heading"
          action={
            pinned.length > 1 ? (
              <button
                type="button"
                className={buttonClass.small}
                onClick={() => setReorderMode((on) => !on)}
              >
                {reordering ? allModules.reorderDone : allModules.reorder}
              </button>
            ) : null
          }
        >
          {allModules.yourPins}
        </SectionLabel>
        <p role="status" aria-live="polite" className="sr-only">
          {announcement}
        </p>
        {failed ? (
          <p role="alert" className="m-0 mb-2 text-subhead text-[var(--danger)]">
            {allModules.saveFailed}
          </p>
        ) : null}
        {pinned.length === 0 ? (
          <p className="m-0 rounded-[var(--radius-card)] bg-[var(--surface)] px-4 py-3.5 text-subhead text-[var(--muted)]">
            {loaded ? allModules.nothingPinned : loading}
          </p>
        ) : (
          <InsetList>
            {pinned.map((module, index) => (
              <InsetRow
                key={module.id}
                title={label(module)}
                link={moduleLink(module)}
                leading={<ModuleTile group={module.group} icon={module.icon} />}
                menu={
                  <span data-pin={module.id}>
                    <RowMenu
                      item={label(module)}
                      actions={[unpinAction(module)]}
                    />
                  </span>
                }
                controls={
                  reordering ? (
                    <>
                      <button
                        type="button"
                        className={`${buttonClass.smallRound} aria-disabled:opacity-40`}
                        aria-disabled={saving || undefined}
                        disabled={index === 0}
                        data-move={`${module.id}:up`}
                        aria-label={fmt(allModules.moveUp, {
                          module: label(module),
                        })}
                        onClick={() => move(module, 'up')}
                      >
                        <ArrowUp className="size-4" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className={`${buttonClass.smallRound} aria-disabled:opacity-40`}
                        aria-disabled={saving || undefined}
                        disabled={index === pinned.length - 1}
                        data-move={`${module.id}:down`}
                        aria-label={fmt(allModules.moveDown, {
                          module: label(module),
                        })}
                        onClick={() => move(module, 'down')}
                      >
                        <ArrowDown className="size-4" aria-hidden="true" />
                      </button>
                    </>
                  ) : undefined
                }
              />
            ))}
          </InsetList>
        )}
        {reordering ? (
          <SectionFooter>{allModules.reorderHint}</SectionFooter>
        ) : null}
      </section>

      {/* Each Module once (APP-1262): a pinned one lives in Your pins only,
          and the groups below hold the rest, each with its Pin button. */}
      {MODULE_GROUPS.map((group) => {
        const unpinned = byGroup[group].filter(
          (module) => onWebNav(module) && !ids.includes(module.id),
        )
        if (loaded && unpinned.length === 0) return null
        const heading = messages.modules.groups[group]
        const headingId = `modules-${group}`
        return (
          <section key={group} aria-labelledby={headingId}>
            <SectionLabel id={headingId}>{heading}</SectionLabel>
            <InsetList>
              {unpinned.map((module) => (
                <InsetRow
                  key={module.id}
                  title={label(module)}
                  link={moduleLink(module)}
                  leading={
                    <ModuleTile group={module.group} icon={module.icon} />
                  }
                  // Until the pins arrive, Pin would be a guess.
                  controls={
                    loaded ? (
                      <span data-module={module.id}>
                        <button
                          type="button"
                          className={`${buttonClass.small} aria-disabled:opacity-40`}
                          // aria-disabled, not disabled: the button keeps
                          // focus while the change is saved.
                          aria-disabled={saving || undefined}
                          aria-label={fmt(allModules.pinModule, {
                            module: label(module),
                          })}
                          onClick={() => pin(module)}
                        >
                          {allModules.pin}
                        </button>
                      </span>
                    ) : undefined
                  }
                />
              ))}
            </InsetList>
          </section>
        )
      })}
    </div>
  )
}
