/**
 * Shared costs: the Group's expense pots, open ones first, each with what the
 * Member is owed or owes in it (APP-324, ADR-0048).
 *
 * The old one-off calculator stays one row away as "Split once": maths without
 * a pot, for the bill that is not worth keeping.
 */

import { useMutation } from 'convex/react'
import { Stack, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { NativeSheet } from '../../components/NativeSheet'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { fmt, plural, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { useSheetResume } from '../../ui/sheet-drafts'
import { moduleHref } from '../moduleDestination'
import { FINANCE_ICONS } from './icons'
import { CheckRow } from './potUi'
import {
  AddRow,
  Card,
  EmptyState,
  Field,
  Notice,
  PrimaryButton,
  Row,
  ScreenScroll,
  Section,
  useMoneyTokens,
} from './ui'
import { useFinances } from './useFinances'
import { useFinanceWrite } from './useFinanceWrite'

export function PotsScreen() {
  const tokens = useMoneyTokens()
  const router = useRouter()
  const { locale } = useI18n()
  const { groupSlug, format, text } = useFinances()
  const words = text.pots
  const pots = useQuery(api.pots.list, { groupSlug })
  const [creating, setCreating] = useState(false)

  const Plus = UI_ICONS.Plus
  const Pot = FINANCE_ICONS.Pot
  const Calculator = FINANCE_ICONS.Calculator

  const openPot = (potId: string) =>
    router.push(moduleHref('/all/shared-costs/pot', { potId }))

  const header = (
    <Stack.Screen
      options={{
        headerShown: true,
        title: words.title,
        headerRight: () => (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={words.newPot}
            onPress={() => setCreating(true)}
            hitSlop={12}
          >
            <Plus size={24} color={tokens.accentText} strokeWidth={2} />
          </Pressable>
        ),
      }}
    />
  )

  if (pots === undefined) {
    return (
      <>
        {header}
        <View style={{ flex: 1, backgroundColor: tokens.ground }}>
          <LoadingSkeleton rows={4} label={words.loading} />
        </View>
      </>
    )
  }

  const open = pots.filter((pot) => pot.status === 'open')
  const closed = pots.filter((pot) => pot.status === 'closed')

  const potRow = (pot: (typeof pots)[number], last: boolean) => (
    <Row
      key={pot._id}
      leading={
        <Pot
          size={20}
          color={pot.status === 'open' ? tokens.accentText : tokens.muted}
          accessibilityElementsHidden
        />
      }
      label={pot.name}
      sub={[
        plural(locale, pot.participantCount, words.people),
        plural(locale, pot.expenseCount, words.expenses),
      ].join(' · ')}
      value={
        pot.myBalanceCents === null
          ? words.notIn
          : format.signedMoney(pot.myBalanceCents)
      }
      valueTone={
        pot.myBalanceCents !== null && pot.myBalanceCents < 0 ? 'down' : 'up'
      }
      emphasis={pot.myBalanceCents !== null}
      chevron
      last={last}
      onPress={() => openPot(pot._id)}
    />
  )

  return (
    <>
      {header}
      <ScreenScroll>
        {pots.length === 0 ? (
          <EmptyState
            glyph={Pot}
            title={words.emptyTitle}
            body={words.emptyBody}
            actionLabel={words.newPot}
            onAction={() => setCreating(true)}
          />
        ) : (
          <>
            {open.length > 0 ? (
              <>
                <Section title={words.open} />
                <Card>
                  {open.map((pot, index) =>
                    potRow(pot, index === open.length - 1),
                  )}
                </Card>
              </>
            ) : null}
            {closed.length > 0 ? (
              <>
                <Section title={words.closed} />
                <Card>
                  {closed.map((pot, index) =>
                    potRow(pot, index === closed.length - 1),
                  )}
                </Card>
              </>
            ) : null}
            <View style={{ marginTop: 12 }}>
              <Card>
                <AddRow
                  label={words.newPot}
                  onPress={() => setCreating(true)}
                  last
                />
              </Card>
            </View>
            <Notice>{words.listFoot}</Notice>
          </>
        )}

        <Section title={words.quickMaths} />
        <Card>
          <Row
            leading={
              <Calculator
                size={20}
                color={tokens.muted}
                accessibilityElementsHidden
              />
            }
            label={words.splitOnce}
            sub={words.splitOnceSub}
            chevron
            last
            onPress={() => router.push(moduleHref('/all/shared-costs/split'))}
          />
        </Card>
      </ScreenScroll>

      {creating ? (
        <NewPotSheet
          groupSlug={groupSlug}
          onClose={() => setCreating(false)}
          onCreated={(potId) => {
            setCreating(false)
            openPot(potId)
          }}
        />
      ) : null}
    </>
  )
}

function NewPotSheet({
  groupSlug,
  onClose,
  onCreated,
}: {
  groupSlug: string
  onClose: () => void
  onCreated: (potId: Id<'expensePots'>) => void
}) {
  const { text } = useFinances()
  const words = text.pots
  const members = useQuery(api.groups.members, { slug: groupSlug })
  const me = useQuery(api.users.me, {})
  const create = useMutation(api.pots.create)
  const { attempt, failure, writes } = useFinanceWrite()

  const [name, setName] = useState('')
  const [left, setLeft] = useState<string[]>([])
  const [guests, setGuests] = useState<string[]>([])
  const [guest, setGuest] = useState('')
  // A share closed the sheet: open on what was typed (APP-622).
  const resume = useSheetResume({
    place: 'finances:pots:new',
    open: 'new',
    values: { name, left, guests, guest },
    restore: (was) => {
      setName(was.name)
      setLeft(was.left)
      setGuests(was.guests)
      setGuest(was.guest)
    },
    writes,
  })
  const resumed = useRef(false)
  useEffect(() => {
    if (resumed.current) return
    resumed.current = true
    resume('new')
  }, [resume])

  const others = (members ?? []).filter((member) => member.userId !== me?._id)

  function addGuest() {
    const next = guest.trim()
    if (next && !guests.includes(next)) setGuests([...guests, next])
    setGuest('')
  }

  function save() {
    const pending = guest.trim()
    attempt(
      () =>
        create({
          groupSlug,
          name,
          memberIds: others
            .filter((member) => !left.includes(member.userId))
            .map((member) => member.userId),
          guests: pending ? [...guests, pending] : guests,
        }),
      onCreated,
    )
  }

  return (
    <NativeSheet
      title={words.newPot}
      onClose={onClose}
      footer={
        <PrimaryButton
          label={words.create}
          onPress={save}
          disabled={name.trim() === ''}
        />
      }
    >
      {failure}
      <Field
        label={words.potName}
        value={name}
        onChangeText={setName}
        placeholder={words.potNamePlaceholder}
        autoFocus
      />
      <Section title={words.who} />
      <Card>
        {me ? (
          <CheckRow
            label={`${me.name} (${words.you})`}
            checked
            onToggle={() => {}}
            toggleLabel={fmt(words.include, { name: me.name })}
          />
        ) : null}
        {others.map((member) => (
          <CheckRow
            key={member.userId}
            label={member.name}
            checked={!left.includes(member.userId)}
            onToggle={() =>
              setLeft((current) =>
                current.includes(member.userId)
                  ? current.filter((id) => id !== member.userId)
                  : [...current, member.userId],
              )
            }
            toggleLabel={fmt(words.include, { name: member.name })}
          />
        ))}
        {guests.map((name, index) => (
          <CheckRow
            key={name}
            label={name}
            sub={words.guest}
            checked
            onToggle={() =>
              setGuests((current) => current.filter((g) => g !== name))
            }
            toggleLabel={fmt(words.include, { name })}
            last={index === guests.length - 1}
          />
        ))}
      </Card>
      <View style={styles.guest}>
        <View style={styles.guestField}>
          <Field
            label={words.addGuest}
            value={guest}
            onChangeText={setGuest}
            placeholder={words.guestName}
          />
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={words.addGuest}
          onPress={addGuest}
          disabled={guest.trim() === ''}
          hitSlop={8}
        >
          <AddIcon />
        </Pressable>
      </View>
      <Notice>{words.guestHint}</Notice>
    </NativeSheet>
  )
}

function AddIcon() {
  const tokens = useMoneyTokens()
  const CirclePlus = UI_ICONS.CirclePlus
  return <CirclePlus size={26} color={tokens.accentText} />
}

const styles = StyleSheet.create({
  guest: { flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  guestField: { flex: 1 },
})
