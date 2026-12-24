import { moduleById, moduleText } from '@gather/core/modules'
import {
  STATUS_VALUES,
  type StatusFilter,
  WHEN_VALUES,
  type WhenFilter,
} from '@gather/core/search-filters'
import { useNavigate, useRouter } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { useEffect, useId, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import {
  MIN_QUERY,
  resultContext,
  resultLink,
  resultTile,
  SEARCH_MODULES,
  type SearchModuleId,
  type SearchPageFilters,
  type SearchResult,
} from '../../lib/groupSearch'
import { plural, useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { inputClass } from '../recipes/fields'
import { buttonClass } from './buttons'
import { InsetList, InsetRow } from './InsetList'
import { ModuleTile } from './ModuleTile'
import { useCurrentGroup } from './useCurrentGroup'
import { useGroupSearch } from './useGroupSearch'
import { useHasLinkedLists } from './useHasLinkedLists'

export type SearchPageSearch = SearchPageFilters & { q?: string }

/**
 * The Current Group's search with the phone's filters (APP-1262): ⌘K's
 * "See all results" lands here with the query, and Module, Who and When narrow
 * it, with Status beside the Tasks Module (APP-2119). Every value lives in the
 * URL, so a search can be shared or reloaded.
 */
export function SearchPage({ search }: { search: SearchPageSearch }) {
  const { locale, messages } = useI18n()
  const t = messages.shell.search
  const navigate = useNavigate()
  const router = useRouter()
  const { current } = useCurrentGroup()
  const [q, setQ] = useState(search.q ?? '')
  const filters: SearchPageFilters = {
    module: search.module,
    who: search.who,
    when: search.when,
    status: search.status,
  }
  const result = useGroupSearch(q, filters)
  const members = useQuery(
    api.groups.members,
    current ? { slug: current.slug } : 'skip',
  )
  const hasLinked = useHasLinkedLists(current?.slug)
  const ids = {
    field: useId(),
    module: useId(),
    who: useId(),
    when: useId(),
    status: useId(),
  }

  // The query this page last wrote to the URL. A URL query that differs from
  // it came from outside (⌘K's "See all results", Back) and replaces the
  // field's text; the page's own write coming back leaves newer keys alone.
  const written = useRef(search.q ?? '')
  useEffect(() => {
    const next = search.q ?? ''
    if (next === written.current) return
    written.current = next
    setQ(next)
  }, [search.q])

  // The field writes the URL as it settles, without a history entry per key.
  useEffect(() => {
    const timer = setTimeout(() => {
      // A result was opened and its page is still loading: leave it be.
      if (router.latestLocation.pathname !== linkTo('search').to) return
      const trimmed = q.trim()
      if (trimmed === written.current) return
      written.current = trimmed
      navigate({
        ...linkTo('search'),
        search: (prev: SearchPageSearch) => ({
          ...prev,
          q: trimmed || undefined,
        }),
        replace: true,
      })
    }, 300)
    return () => clearTimeout(timer)
  }, [q, navigate, router])

  const setFilter = (patch: SearchPageFilters) =>
    navigate({
      ...linkTo('search'),
      search: (prev: SearchPageSearch) => ({ ...prev, ...patch }),
      replace: true,
    })
  // A Who from a former Member, or a mistyped one, cannot be shown in the
  // picker, so it is dropped rather than quietly filtering.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once the Members arrive
  useEffect(() => {
    if (
      members !== undefined &&
      filters.who !== undefined &&
      !members.some((member) => member.userId === filters.who)
    )
      setFilter({ who: undefined })
  }, [members, filters.who])

  const filtered = Boolean(
    filters.module || filters.who || filters.when || filters.status,
  )
  const results = result.results ?? []
  const loading = result.active && result.results === undefined
  // A changed search keeps the rows before it, faded and out of reach, until
  // its answer comes (APP-2119); only a first search says "Searching…".
  const stale = loading ? result.previous : undefined
  const withStatus = filters.module === 'tasks'

  const moduleLabel = (id: SearchModuleId) => {
    const module = moduleById(id)
    return module ? moduleText(module, messages).label : id
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-6">
      <header>
        <h1 className="m-0 font-rounded text-large-title font-bold">
          {t.title}
        </h1>
      </header>

      <div className="grid gap-3">
        <label htmlFor={ids.field} className="sr-only">
          {t.label}
        </label>
        <input
          id={ids.field}
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t.placeholder}
          // biome-ignore lint/a11y/noAutofocus: the page exists to type into this field
          autoFocus
          className={inputClass}
        />
        <div
          className={`grid gap-3 ${withStatus ? 'sm:grid-cols-2 lg:grid-cols-4' : 'sm:grid-cols-3'}`}
        >
          <div className="grid gap-1">
            <label
              htmlFor={ids.module}
              className="text-footnote font-semibold text-[var(--muted)]"
            >
              {t.filters.module}
            </label>
            <select
              id={ids.module}
              value={filters.module ?? ''}
              onChange={(e) => {
                const module = (e.target.value || undefined) as
                  | SearchModuleId
                  | undefined
                // Status means nothing once the Module is not Tasks.
                setFilter(
                  module === 'tasks' ? { module } : { module, status: undefined },
                )
              }}
              className={inputClass}
            >
              <option value="">{t.filters.allModules}</option>
              {SEARCH_MODULES.map((id) => (
                <option key={id} value={id}>
                  {moduleLabel(id)}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <label
              htmlFor={ids.who}
              className="text-footnote font-semibold text-[var(--muted)]"
            >
              {t.filters.who}
            </label>
            <select
              id={ids.who}
              value={filters.who ?? ''}
              onChange={(e) => setFilter({ who: e.target.value || undefined })}
              className={inputClass}
            >
              <option value="">{t.filters.anyone}</option>
              {(members ?? []).map((member) => (
                <option key={member.userId} value={member.userId}>
                  {member.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-1">
            <label
              htmlFor={ids.when}
              className="text-footnote font-semibold text-[var(--muted)]"
            >
              {t.filters.when}
            </label>
            <select
              id={ids.when}
              value={filters.when ?? ''}
              onChange={(e) =>
                setFilter({
                  when: (e.target.value || undefined) as WhenFilter | undefined,
                })
              }
              className={inputClass}
            >
              <option value="">{t.filters.anytime}</option>
              {WHEN_VALUES.map((value) => (
                <option key={value} value={value}>
                  {t.filters.whenValues[value]}
                </option>
              ))}
            </select>
          </div>
          {withStatus ? (
            <div className="grid gap-1">
              <label
                htmlFor={ids.status}
                className="text-footnote font-semibold text-[var(--muted)]"
              >
                {t.filters.status}
              </label>
              <select
                id={ids.status}
                value={filters.status ?? ''}
                onChange={(e) =>
                  setFilter({
                    status: (e.target.value || undefined) as
                      | StatusFilter
                      | undefined,
                  })
                }
                className={inputClass}
              >
                <option value="">{t.filters.anyStatus}</option>
                {STATUS_VALUES.map((value) => (
                  <option key={value} value={value}>
                    {t.filters.statusValues[value]}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
      </div>

      <p role="status" aria-live="polite" className="sr-only">
        {!result.active
          ? ''
          : loading
            ? messages.shell.palette.searching
            : plural(locale, results.length, t.count)}
      </p>

      {!current ? null : !result.active ? (
        <p className="m-0 text-subhead text-[var(--muted)]">{t.hint}</p>
) : stale ? (
        <div
          data-stale=""
          aria-busy="true"
          inert
          className="opacity-50 transition-opacity"
        >
          <ResultRows rows={stale} label={t.title} />
        </div>
      ) : loading ? (
        <p aria-hidden="true" className="m-0 text-subhead text-[var(--muted)]">
          {messages.shell.palette.searching}
        </p>
      ) : results.length === 0 ? (
        <div className="grid justify-items-start gap-2">
          <p className="m-0 text-subhead text-[var(--muted)]">
            {filtered ? t.noFilteredResults : t.noResults}
          </p>
          {filtered ? (
            <button
              type="button"
              className={buttonClass.small}
              onClick={() =>
                setFilter({
                  module: undefined,
                  who: undefined,
                  when: undefined,
                  status: undefined,
                })
              }
            >
              {t.clearFilters}
            </button>
          ) : null}
        </div>
      ) : (
        <ResultRows rows={results} label={t.title} />
      )}

      {hasLinked && q.trim().length >= MIN_QUERY ? (
        <p className="m-0 text-footnote text-[var(--muted)]">
          {t.linkedNotSearched}
        </p>
      ) : null}
    </div>
  )
}

/** The result rows, each opening its record. */
function ResultRows({
  rows,
  label,
}: {
  rows: readonly SearchResult[]
  label: string
}) {
  const { locale, messages } = useI18n()
  return (
    <InsetList label={label}>
      {rows.map((row) => {
        const link = resultLink(row)
        const tile = resultTile(row)
        return (
          <InsetRow
            key={`${row.type}-${row.id}`}
            title={row.title}
            footnote={resultContext(row, messages, locale)}
            leading={
              tile ? <ModuleTile group={tile.group} icon={tile.icon} /> : null
            }
            link={link ?? undefined}
          />
        )
      })}
    </InsetList>
  )
}
