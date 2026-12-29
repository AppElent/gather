import { Stack } from 'expo-router'

import { useI18n } from '../../../../src/i18n'
import { useTokens } from '../../../../src/theme/tokens'
import { stackBackButton } from '../../../../src/ui/stack-back-button'

/**
 * Settings owns utility pushes, so its tab remains available throughout them
 * (ADR-0018, which is the ADR that actually makes this rule — ADR-0015 gets
 * cited for it and does not contain it).
 */
export const unstable_settings = { anchor: 'index' }

export default function SettingsLayout() {
  const tokens = useTokens()
  const { t } = useI18n()

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        ...stackBackButton,
        // iOS-only, and paired with `contentInsetAdjustmentBehavior="automatic"`
        // on each screen.
        headerLargeTitle: true,
        contentStyle: { backgroundColor: tokens.ground },
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen
        name="account/index"
        options={{ headerShown: true, title: t.account.title }}
      />
      <Stack.Screen
        name="account/name"
        options={{ headerShown: true, title: t.account.editName.title }}
      />
      <Stack.Screen
        name="account/password"
        options={{ headerShown: true, title: t.account.changePassword.title }}
      />
      <Stack.Screen
        name="account/email"
        options={{ headerShown: true, title: t.account.emails.title }}
      />
      <Stack.Screen
        name="account/devices"
        options={{ headerShown: true, title: t.account.sessions.title }}
      />
      <Stack.Screen
        name="account/export"
        options={{ headerShown: true, title: t.account.dataExport.title }}
      />
      <Stack.Screen
        name="account/delete"
        options={{ headerShown: true, title: t.account.deleteAccount.title }}
      />
      <Stack.Screen
        name="groups"
        options={{ headerShown: true, title: t.shell.groups.title }}
      />
      <Stack.Screen
        name="notifications"
        options={{ headerShown: true, title: t.notifications.title }}
      />
      <Stack.Screen
        name="apple-watch"
        options={{ headerShown: true, title: t.watch.title }}
      />
      <Stack.Screen
        name="appearance"
        options={{ headerShown: true, title: t.settings.appearance.title }}
      />
      <Stack.Screen
        name="language"
        options={{ headerShown: true, title: t.settings.language.title }}
      />
      <Stack.Screen
        name="whats-new"
        options={{ headerShown: true, title: t.whatsNew.title }}
      />
      {/*
        Declared unconditionally: a conditional `Stack.Screen` would change the
        navigator's children between renders. Labs guards itself
        (`labs/_layout.tsx`) and draws its own headers.
      */}
      <Stack.Screen name="labs" options={{ headerShown: false }} />
    </Stack>
  )
}
