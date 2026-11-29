/**
 * The Group this TV shows, kept in the keychain under its slug (APP-647).
 * Sign out on the picker forgets it; a choice left behind by any other sign-out
 * is ignored unless the next person is a Member of that Group (`chosenGroup`).
 */
import * as SecureStore from 'expo-secure-store'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'

const KEY = 'gather.tv.groupSlug'
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
}

type CurrentGroup = {
  /** Undefined while the keychain is read; null when nothing was chosen. */
  stored: string | null | undefined
  choose: (slug: string) => void
  forget: () => void
}

const CurrentGroupContext = createContext<CurrentGroup | null>(null)

export function useCurrentGroup(): CurrentGroup {
  const value = useContext(CurrentGroupContext)
  if (!value) throw new Error('useCurrentGroup outside CurrentGroupProvider')
  return value
}

export function CurrentGroupProvider({ children }: { children: ReactNode }) {
  const [stored, setStored] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    SecureStore.getItemAsync(KEY, OPTIONS)
      .then((slug) => live && setStored(slug))
      .catch(() => live && setStored(null))
    return () => {
      live = false
    }
  }, [])
  const choose = useCallback((slug: string) => {
    setStored(slug)
    void SecureStore.setItemAsync(KEY, slug, OPTIONS).catch(() => {})
  }, [])
  const forget = useCallback(() => {
    setStored(null)
    void SecureStore.deleteItemAsync(KEY, OPTIONS).catch(() => {})
  }, [])
  const value = useMemo(() => ({ stored, choose, forget }), [stored, choose, forget])
  return (
    <CurrentGroupContext.Provider value={value}>{children}</CurrentGroupContext.Provider>
  )
}
