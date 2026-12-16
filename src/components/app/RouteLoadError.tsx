import { ErrorComponent } from '@tanstack/react-router'
import { useMessages } from '../../lib/i18n'
import { useHasNoteDrafts } from '../notes/noteDrafts'
import { buttonClass } from './buttons'
import { ListErrorState } from './ListDetailLayout'

// Keep this in the root bundle. A lazy error component can disappear alongside
// the route it would recover. TanStack already tries one reload per import.
export function RouteLoadError({ error }: { error: unknown }) {
  const { routeLoad, session } = useMessages().shell
  const pending = useHasNoteDrafts()
  // Match the browser messages handled by TanStack's lazyRouteComponent.
  if (
    !(error instanceof Error) ||
    !/^(Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed)/.test(
      error.message,
    )
  ) {
    return <ErrorComponent error={error} />
  }

  return (
    <main className="mx-auto grid max-w-lg gap-4 p-5">
      <ListErrorState
        title={routeLoad.title}
        body={pending ? routeLoad.pending : routeLoad.retry}
      />
      {!pending && (
        <button
          type="button"
          className={buttonClass.primary}
          onClick={() => window.location.reload()}
        >
          {session.reload}
        </button>
      )}
    </main>
  )
}
