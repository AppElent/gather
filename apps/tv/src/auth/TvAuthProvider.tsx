/**
 * Signs the TV in and hands Convex its token (ADR-0053). One `TvSession` for
 * the app; Convex calls `fetchAccessToken` when it connects and again when the
 * backend says the token expired.
 */
import { ConvexProviderWithAuth, ConvexReactClient } from 'convex/react'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react'
import { type TvConfig, tvConfig } from './config'
import type { GrantConfig } from './deviceGrant'
import { secureSessionStore } from './secureStore'
import { type SessionStatus, TvSession } from './session'

type TvAuth = {
  config: TvConfig
  grant: GrantConfig
  session: TvSession
  status: SessionStatus
}

const TvAuthContext = createContext<TvAuth | null>(null)

export function useTvAuth(): TvAuth {
  const auth = useContext(TvAuthContext)
  if (!auth) throw new Error('useTvAuth outside TvAuthProvider')
  return auth
}

/** What `ConvexProviderWithAuth` asks of the TV, inside `TvAuthProvider`. */
function useConvexAuthFromTv() {
  const { session, status } = useTvAuth()
  const fetchAccessToken = useCallback(
    ({ forceRefreshToken }: { forceRefreshToken: boolean }) =>
      session.convexToken(forceRefreshToken),
    [session],
  )
  return {
    isLoading: status === 'loading',
    isAuthenticated: status === 'signed-in',
    fetchAccessToken,
  }
}

/** Null when this build has no Convex URL, Clerk key or TV client. */
export function useTvConfig(): TvConfig | null {
  return useMemo(() => tvConfig(), [])
}

export function TvAuthProvider({
  config,
  children,
}: {
  config: TvConfig
  children: ReactNode
}) {
  const [{ session, grant, convex }] = useState(() => {
    const grant: GrantConfig = {
      clerkIssuer: config.clerkIssuer,
      clientId: config.clientId,
      fetch: (input, init) => fetch(input, init),
      now: Date.now,
    }
    return {
      grant,
      session: new TvSession({
        grant,
        convexSiteUrl: config.convexSiteUrl,
        store: secureSessionStore,
      }),
      convex: new ConvexReactClient(config.convexUrl),
    }
  })
  const status = useSyncExternalStore(
    useCallback((listener) => session.subscribe(listener), [session]),
    () => session.status,
  )
  useEffect(() => {
    void session.restore()
  }, [session])

  const value = useMemo(
    () => ({ config, grant, session, status }),
    [config, grant, session, status],
  )
  return (
    <TvAuthContext.Provider value={value}>
      <ConvexProviderWithAuth client={convex} useAuth={useConvexAuthFromTv}>
        {children}
      </ConvexProviderWithAuth>
    </TvAuthContext.Provider>
  )
}
