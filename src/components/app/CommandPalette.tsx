import { plural } from '@gather/core/i18n'
import type { ModuleGroup } from '@gather/core/modules'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import {
  type Dispatch,
  type KeyboardEvent,
  type SetStateAction,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { api } from '../../../convex/_generated/api'
import { jumpTargets, shellJumpTargets } from '../../lib/appNavigation'
import { createActions } from '../../lib/createActions'
import {
  resultContext,
  resultLink,
  resultTile,
  type SearchResult,
} from '../../lib/groupSearch'
import { useI18n } from '../../lib/i18n'
import { type AppLink, linkTo } from '../../lib/links'
import { inputClass } from '../recipes/fields'
import { ModuleTile } from './ModuleTile'
import { useCurrentGroup } from './useCurrentGroup'
import { useGroupSearch } from './useGroupSearch'
import { useHasLinkedLists } from './useHasLinkedLists'
import { useModalFocus } from './useModalFocus'

/** How many results the palette shows before "See all results". */
const RESULT_LIMIT = 8

type Option = {
  id: string
  group: 'results' | 'pages' | 'add'
  label: string
  /** A second line: a result's context, an action's Module. */
  detail?: string
  tile?: { group?: ModuleGroup; icon: string }
  link: AppLink
}

/**
 * ⌘K: one field that finds the Current Group's content, jumps to a page, or
 * starts adding something (APP-1262). The shell owns whether it is open, so
 * ⌘K, the sidebar's search field and the tab bar's Search open the same thing.
 *
 * Results come from the phone's Group search, with every type the web opens;
 * "See all results" carries the query to `/search`, where the filters live.
 * Add lists the web Add menu's create actions (`createActions`) and each goes
 * to its Module's own create flow. The list is a listbox the field drives
 * (arrows, Enter), and a live region says how many items it holds.
 */
export function CommandPalette({
  open,
  onOpenChange: setOpen,
}: {
  open: boolean
  onOpenChange: Dispatch<SetStateAction<boolean>>
}) {
  const [q, setQ] = useState('')
  // The option the arrows chose, by id, so results arriving later do not
  // move the highlight onto something else.
  const [activeId, setActiveId] = useState<string | null>(null)
  const navigate = useNavigate()
  const { locale, messages } = useI18n()
  const { palette } = messages.shell
  const { current } = useCurrentGroup()
  const inputRef = useRef<HTMLInputElement>(null)
  const { ref, onKeyDown: onModalKeyDown } = useModalFocus<HTMLDivElement>({
    open,
    onClose: () => setOpen(false),
    initialFocus: inputRef,
  })
  const listId = useId()
  const search = useGroupSearch(open ? q : '')
  const pins = useQuery(
    api.users.myPins,
    open && current ? { groupSlug: current.slug } : 'skip',
  )
  const hasLinked = useHasLinkedLists(open ? current?.slug : undefined)

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [setOpen])

  // A new query starts at the top of the list.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on q only
  useEffect(() => setActiveId(null), [q])

  // The listbox scrolls, so the chosen option is kept in view, also when
  // results arriving above it push it down.
  useEffect(() => {
    if (!activeId) return
    const id = inputRef.current?.getAttribute('aria-activedescendant')
    if (id) document.getElementById(id)?.scrollIntoView?.({ block: 'nearest' })
  })

  if (!open) return null

  const needle = q.trim().toLowerCase()
  const matches = (label: string) => label.toLowerCase().includes(needle)
  const results: SearchResult[] = search.results ?? []
  const resultOptions: Option[] = search.active
    ? results.slice(0, RESULT_LIMIT).flatMap((result) => {
        const link = resultLink(result)
        if (!link) return []
        return [
          {
            id: `result-${result.type}-${result.id}`,
            group: 'results' as const,
            label: result.title,
            detail: resultContext(result, messages, locale),
            tile: resultTile(result) ?? undefined,
            link,
          },
        ]
      })
    : []
  if (search.active && current) {
    resultOptions.push({
      id: 'see-all',
      group: 'results',
      label: palette.seeAll,
      link: { ...linkTo('search'), search: { q: q.trim() } },
    })
  }
  const targets = current ? jumpTargets(messages) : shellJumpTargets(messages)
  const pageOptions: Option[] = targets
    .filter((target) => matches(target.label))
    .map((target) => ({
      id: `page-${target.id}`,
      group: 'pages',
      label: target.label,
      link: target.link,
    }))
  const addOptions: Option[] = current
    ? createActions(pins ?? undefined, messages)
        .filter(
          (action) => matches(action.label) || matches(action.moduleLabel),
        )
        .map((action) => ({
          id: `add-${action.module}`,
          group: 'add',
          label: action.label,
          detail: action.moduleLabel,
          tile: { group: action.group, icon: action.icon },
          link: action.link,
        }))
    : []
  const options = [...resultOptions, ...pageOptions, ...addOptions]
  // A chosen option that has gone falls back to the first one.
  const activeIndex = Math.max(
    options.findIndex((option) => option.id === activeId),
    0,
  )
  const optionId = (option: Option) => `${listId}-${option.id}`

  const choose = (option: Option) => {
    setOpen(false)
    setQ('')
    navigate(option.link)
  }

  const onInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // An IME uses Enter and the arrows to compose and pick characters.
    if (e.nativeEvent.isComposing || e.keyCode === 229) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (options.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActiveId(
        options[(activeIndex + step + options.length) % options.length]?.id ??
          null,
      )
    } else if (e.key === 'Enter') {
      const option = options[activeIndex]
      if (option) {
        e.preventDefault()
        choose(option)
      }
    }
  }

  const searching = search.active && search.results === undefined
  const sections = [
    { key: 'results', title: palette.results, items: resultOptions },
    { key: 'pages', title: palette.pages, items: pageOptions },
    { key: 'add', title: palette.add, items: addOptions },
  ] as const

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 px-4 pt-24 sm:pt-32"
      onClick={() => setOpen(false)}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={current ? palette.searchPlaceholder : palette.placeholder}
        className="w-full max-w-lg rounded-[var(--radius-card)] border border-[var(--hair)] bg-[var(--surface)] p-2 text-[var(--ink)] shadow-lg"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={onModalKeyDown}
      >
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={onInputKeyDown}
          role="combobox"
          aria-expanded={options.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            options[activeIndex] ? optionId(options[activeIndex]) : undefined
          }
          aria-label={current ? palette.searchPlaceholder : palette.placeholder}
          placeholder={current ? palette.searchPlaceholder : palette.placeholder}
          className={inputClass}
        />
        {/* Says what the search found; pages and Add are read as you arrow. */}
        <p role="status" aria-live="polite" className="sr-only">
          {!search.active
            ? ''
            : searching
              ? palette.searching
              : results.length === 0
                ? palette.noResults
                : plural(locale, results.length, palette.count)}
        </p>
        {search.active && !searching && results.length === 0 ? (
          <p className="m-0 mt-2 px-3 py-2 text-subhead text-[var(--muted)]">
            {palette.noResults}
          </p>
        ) : null}
        {searching ? (
          <p className="m-0 mt-2 px-3 py-2 text-subhead text-[var(--muted)]">
            {palette.searching}
          </p>
        ) : null}
        <div
          id={listId}
          role="listbox"
          aria-label={current ? palette.searchPlaceholder : palette.placeholder}
          className="mt-2 max-h-[60vh] overflow-auto"
        >
          {sections.map(({ key, title, items }) =>
            items.length === 0 ? null : (
              <div
                key={key}
                role="group"
                aria-labelledby={`${listId}-${key}`}
                className="pb-1"
              >
                <div
                  id={`${listId}-${key}`}
                  role="presentation"
                  className="px-3 pt-2 pb-1 text-footnote font-semibold text-[var(--muted)]"
                >
                  {title}
                </div>
                {items.map((option) => {
                  const selected = options[activeIndex]?.id === option.id
                  return (
                    // biome-ignore lint/a11y/useKeyWithClickEvents: the field drives the listbox from the keyboard
                    <div
                      key={option.id}
                      id={optionId(option)}
                      role="option"
                      aria-selected={selected}
                      tabIndex={-1}
                      onMouseMove={() =>
                        setActiveId(option.id)
                      }
                      onClick={() => choose(option)}
                      className={`flex cursor-pointer items-center gap-3 rounded-[var(--radius-control,0.5rem)] px-3 py-2 ${selected ? 'bg-[var(--surface-2)]' : ''}`}
                    >
                      {option.tile ? (
                        <ModuleTile
                          group={option.tile.group}
                          icon={option.tile.icon}
                        />
                      ) : null}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-body">
                          {option.label}
                        </span>
                        {option.detail ? (
                          <span className="block truncate text-footnote text-[var(--muted)]">
                            {option.detail}
                          </span>
                        ) : null}
                      </span>
                    </div>
                  )
                })}
              </div>
            ),
          )}
        </div>
        {hasLinked && search.active ? (
          <p className="m-0 px-3 pt-1 pb-2 text-footnote text-[var(--muted)]">
            {messages.shell.search.linkedNotSearched}
          </p>
        ) : null}
      </div>
    </div>
  )
}
