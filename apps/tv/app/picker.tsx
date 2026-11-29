import { useQuery } from 'convex/react'
import { useRouter } from 'expo-router'
import { View } from 'react-native'
import { useTvAuth } from '../src/auth/TvAuthProvider'
import { api } from '../src/convex/api'
import { useCurrentGroup } from '../src/group/CurrentGroup'
import { chosenGroup } from '../src/group/chooseGroup'
import { GroupPickerScreen } from '../src/screens/GroupPickerScreen'
import { useColors } from '../src/theme'

/**
 * The picker opened from the dashboard's switcher (APP-647). Pushed on the
 * stack, so Menu goes back to the dashboard.
 */
export default function Picker() {
  const router = useRouter()
  const { session } = useTvAuth()
  const { stored, choose, forget } = useCurrentGroup()
  const me = useQuery(api.users.me)
  const groups = useQuery(api.groups.myGroups)
  const colors = useColors()
  if (groups === undefined || stored === undefined)
    return <View style={{ flex: 1, backgroundColor: colors.ground }} />
  return (
    <GroupPickerScreen
      groups={groups}
      current={chosenGroup(groups, stored)?.slug ?? null}
      me={me?.name ?? null}
      onChoose={(slug) => {
        choose(slug)
        if (router.canGoBack()) router.back()
      }}
      onSignOut={() => {
        forget()
        if (router.canGoBack()) router.back()
        void session.signOut()
      }}
    />
  )
}
