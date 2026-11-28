/**
 * The address sheet (APP-579, designs/energy/followups_final.md), opened from
 * Sources: any Member renames it or changes its linked House; an admin
 * removes it, after an alert that lists exactly what goes with it.
 */
import { MenuView } from '@expo/ui/community/menu'
import { checkEnergySiteName, ENERGY_LIMITS } from '@gather/core/energy'
import { energyRemovalLines } from '@gather/core/energy-present'
import { readEnergyRefusal } from '@gather/core/refusals'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Stack, useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { RADIUS, SPACE, TYPE, useTokens } from '../../theme/tokens'
import { Button } from '../../ui/button'
import { Field } from '../../ui/field'
import { SectionLabel } from '../../ui/section-label'

type Address = NonNullable<FunctionReturnType<typeof api.energy.address>>

export function EnergyAddressScreen() {
  const tokens = useTokens('home')
  const insets = useSafeAreaInsets()
  const { t } = useI18n()
  const { group } = useGroup()
  const words = t.energy
  const address = useQuery(api.energy.address, { groupSlug: group.slug })

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: words.address.title,
          headerLargeTitle: false,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        style={{ backgroundColor: tokens.ground }}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 24 },
        ]}
      >
        {address === undefined ? (
          <LoadingSkeleton rows={3} label={t.actions.loading} />
        ) : address === null ? (
          <Text style={[TYPE.body, { color: tokens.muted }]}>
            {words.address.gone}
          </Text>
        ) : (
          <AddressForm
            key={address._id}
            groupSlug={group.slug}
            groupName={group.name}
            address={address}
          />
        )}
      </ScrollView>
    </>
  )
}

function AddressForm({
  groupSlug,
  groupName,
  address,
}: {
  groupSlug: string
  groupName: string
  address: Address
}) {
  const tokens = useTokens('home')
  const { t, locale } = useI18n()
  const router = useRouter()
  const words = t.energy
  const copy = words.address
  const houses = useQuery(api.houses.list, { groupSlug })
  const removal = useQuery(
    api.energy.removal,
    address.canRemove ? { groupSlug, siteId: address._id } : 'skip',
  )
  const updateSite = useMutation(api.energy.updateSite)
  const removeSite = useMutation(api.energy.removeSite)
  const [name, setName] = useState(address.name)
  const [houseId, setHouseId] = useState<Id<'houses'> | null>(
    address.houseId ?? null,
  )
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const house = houses?.find((each) => each._id === houseId)

  const fail = (caught: unknown) => {
    haptics.actionFailed()
    const code = readEnergyRefusal(caught)
    setProblem(code ? words.refusals[code] : t.common.errors.didNotWork)
    setBusy(false)
  }

  const submit = async () => {
    const checked = checkEnergySiteName(name)
    if ('problem' in checked) {
      haptics.actionFailed()
      setProblem(words.refusals[checked.problem])
      return
    }
    setBusy(true)
    setProblem(null)
    try {
      await updateSite({
        groupSlug,
        siteId: address._id,
        name: checked.name,
        houseId,
      })
      haptics.itemSaved()
      router.back()
    } catch (caught) {
      fail(caught)
    }
  }

  const askRemove = () => {
    if (!removal) return
    const lines = energyRemovalLines(removal, words, locale)
    confirmDestructive({
      title: fmt(copy.removeTitle, { name: removal.name }),
      message: [
        fmt(copy.removeBody, { group: groupName }),
        ...lines.map((line) => `• ${line}`),
      ].join('\n'),
      confirm: fmt(copy.removeConfirm, { name: removal.name }),
      cancel: t.common.actions.cancel,
      onConfirm: async () => {
        setBusy(true)
        setProblem(null)
        try {
          await removeSite({ groupSlug, siteId: address._id })
          haptics.itemSaved()
          // Sources shows the empty Module now.
          router.back()
        } catch (caught) {
          fail(caught)
        }
      },
    })
  }

  return (
    <View style={styles.form}>
      <View style={styles.section}>
        <Field
          label={words.form.name}
          value={name}
          onChangeText={(next) => {
            setName(next)
            setProblem(null)
          }}
          maxLength={ENERGY_LIMITS.siteName}
          autoCapitalize="sentences"
          returnKeyType="done"
          testID="energy-address-name"
        />
        <Text style={[TYPE.footnote, styles.hint, { color: tokens.muted }]}>
          {copy.nameHint}
        </Text>
      </View>

      <View style={styles.section}>
        <SectionLabel>{words.form.house}</SectionLabel>
        <MenuView
          testID="energy-address-house-menu"
          title={words.form.house}
          shouldOpenOnLongPress={false}
          onOpenMenu={() => haptics.menuOpened()}
          actions={[
            {
              id: '',
              title: words.form.houseNone,
              state: houseId === null ? ('on' as const) : ('off' as const),
            },
            ...(houses ?? []).map((each) => ({
              id: each._id,
              title: each.name,
              state: each._id === houseId ? ('on' as const) : ('off' as const),
            })),
          ]}
          onPressAction={({ nativeEvent }) => {
            const picked = houses?.find(
              (each) => each._id === nativeEvent.event,
            )
            setHouseId(picked ? picked._id : null)
          }}
        >
          <View
            accessibilityRole="button"
            accessibilityLabel={`${words.form.house}, ${house?.name ?? words.form.houseNone}`}
            style={[
              styles.picker,
              { backgroundColor: tokens.surface, borderColor: tokens.hair },
            ]}
          >
            <Text style={[TYPE.body, styles.flex, { color: tokens.ink }]}>
              {words.form.house}
            </Text>
            <Text style={[TYPE.body, { color: tokens.muted }]}>
              {house?.name ?? words.form.houseNone}
            </Text>
            <UI_ICONS.ChevronsUpDown size={16} color={tokens.muted} />
          </View>
        </MenuView>
        <Text style={[TYPE.footnote, styles.hint, { color: tokens.muted }]}>
          {copy.houseHint}
        </Text>
      </View>

      {problem ? (
        <Text
          accessibilityRole="alert"
          testID="energy-address-problem"
          style={[TYPE.subhead, { color: tokens.danger }]}
        >
          {problem}
        </Text>
      ) : null}

      <Button
        testID="energy-address-save"
        label={busy ? copy.saving : copy.save}
        group="home"
        busy={busy}
        onPress={submit}
      />

      <View style={styles.section}>
        {address.canRemove ? (
          <Button
            testID="energy-address-remove"
            variant="ghost"
            labelColor={tokens.danger}
            label={copy.remove}
            disabled={busy || !removal}
            onPress={askRemove}
          />
        ) : null}
        <Text style={[TYPE.footnote, styles.hint, { color: tokens.muted }]}>
          {address.canRemove ? copy.oneAddress : copy.adminsRemove}
        </Text>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: SPACE[4], paddingTop: SPACE[3], gap: SPACE[4] },
  form: { gap: SPACE[5] },
  section: { gap: SPACE[2] },
  hint: { paddingHorizontal: 4 },
  flex: { flex: 1 },
  picker: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE[2],
    minHeight: 48,
    paddingHorizontal: 14,
    borderRadius: RADIUS.card,
    borderWidth: StyleSheet.hairlineWidth,
  },
})
