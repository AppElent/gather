import { WHEN_VALUES, type WhenFilter } from '@gather/core/search-filters'
import { createFileRoute } from '@tanstack/react-router'
import { SearchPage, type SearchPageSearch } from '../../components/app/SearchPage'
import { isSearchModule } from '../../lib/groupSearch'

const isWhen = (value: unknown): value is WhenFilter =>
  WHEN_VALUES.some((when) => when === value)

/**
 * Keeps only the values the page understands, so a hand-edited URL still
 * opens. Every key is returned, an invalid one as undefined: the router merges
 * this over the raw search, so a key left out would keep its raw value.
 */
export function validateSearchPage(
  search: Record<string, unknown>,
): SearchPageSearch {
  return {
    q: typeof search.q === 'string' && search.q ? search.q : undefined,
    module: isSearchModule(search.module) ? search.module : undefined,
    who: typeof search.who === 'string' && search.who ? search.who : undefined,
    when: isWhen(search.when) ? search.when : undefined,
  }
}

export const Route = createFileRoute('/_app/search')({
  validateSearch: validateSearchPage,
  component: SearchRoute,
})

function SearchRoute() {
  return <SearchPage search={Route.useSearch()} />
}
