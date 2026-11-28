import { useQuery } from 'convex/react'
import { useEffect } from 'react'
import { View } from 'react-native'
import { useTvAuth } from '../src/auth/TvAuthProvider'
import { api } from '../src/convex/api'
import { useCurrentGroup } from '../src/group/CurrentGroup'
import { chosenGroup } from '../src/group/chooseGroup'
import { DashboardScreen } from '../src/screens/DashboardScreen'
import { GroupPickerScreen } from '../src/screens/GroupPickerScreen'
import { SignInScreen } from '../src/screens/SignInScreen'
import { useColors } from '../src/theme'

export default function Index() {
  const { status } = useTvAuth()
  if (status === 'loading') return <Blank />
  return status === 'signed-in' ? <SignedIn /> : <SignInScreen />
}

function Blank() {
  return <View style={{ flex: 1, backgroundColor: useColors().ground }} />
}

/**
 * Signed in: the dashboard of the chosen Group, or the picker when there is
 * no choice yet and more than one Group (APP-647). The picker here is the
 * first screen, so Menu leaves the app from it, as tvOS does.
 */
function SignedIn() {
  const { session } = useTvAuth()
  const { stored, choose, forget } = useCurrentGroup()
  const me = useQuery(api.users.me)
  const groups = useQuery(api.groups.myGroups)
  // Null while signed in: the TV was signed out on the phone or the web
  // (APP-1006), or the account is going. Swapping again signs it out.
  useEffect(() => {
    if (me === null) void session.recheck()
  }, [me, session])
  if (groups === undefined || stored === undefined) return <Blank />
  const group = chosenGroup(groups, stored)
  if (group) return <DashboardScreen group={group} />
  return (
    <GroupPickerScreen
      groups={groups}
      current={null}
      me={me?.name ?? null}
      onChoose={choose}
      onSignOut={() => {
        forget()
        void session.signOut()
      }}
    />
  )
}
