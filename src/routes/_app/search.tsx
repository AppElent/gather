import { WHEN_VALUES, type WhenFilter } from '@gather/core/search-filters'
import { createFileRoute } from '@tanstack/react-router'
import { SearchPage, type SearchPageSearch } from '../../components/app/SearchPage'
import { isSearchModule } from '../../lib/groupSearch'

const isWhen = (value: unknown): value is WhenFilter =>
  WHEN_VALUES.some((when) => when === value)

/** Keeps only the values the page understands, so a hand-edited URL still opens. */
export function validateSearchPage(
  search: Record<string, unknown>,
): SearchPageSearch {
  return {
    ...(typeof search.q === 'string' && search.q ? { q: search.q } : {}),
    ...(isSearchModule(search.module) ? { module: search.module } : {}),
    ...(typeof search.who === 'string' && search.who ? { who: search.who } : {}),
    ...(isWhen(search.when) ? { when: search.when } : {}),
  }
}

export const Route = createFileRoute('/_app/search')({
  validateSearch: validateSearchPage,
  component: SearchRoute,
})

function SearchRoute() {
  return <SearchPage search={Route.useSearch()} />
}
