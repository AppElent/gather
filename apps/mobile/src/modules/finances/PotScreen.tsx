/**
 * One pot: what the Member is owed or owes, everyone's balance, and the
 * expenses by date (APP-324).
 *
 * Balances are read live from the server, which works them out from the
 * frozen split of every expense; the screen never sums them itself.
 * Settling up and closing a pot arrive with APP-325.
 */

import { useMutation } from 'convex/react'
import { Stack, useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { NativeSheet } from '../../components/NativeSheet'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { fmt, plural, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { TYPE } from '../../theme/tokens'
import { moduleHref } from '../moduleDestination'
import { FINANCE_ICONS, POT_CATEGORY_ICONS } from './icons'
import { BalanceRow } from './potUi'
import { byDate, splitHow } from './potView'
import {
  AddRow,
  Card,
  Field,
  Figure,
  Notice,
  Row,
  ScreenScroll,
  Section,
  useMoneyTokens,
} from './ui'
import { useFinances } from './useFinances'
import { useFinanceWrite } from './useFinanceWrite'

export function PotScreen({ potId }: { potId: Id<'expensePots'> }) {
  const tokens = useMoneyTokens()
  const router = useRouter()
  const { locale } = useI18n()
  const { groupSlug, format, text } = useFinances()
  const words = text.pots
  const pot = useQuery(api.pots.get, { groupSlug, potId })
  const [more, setMore] = useState(false)

  const HistoryIcon = FINANCE_ICONS.History
  const Ellipsis = UI_ICONS.Ellipsis
  const Plus = UI_ICONS.Plus

  if (pot === undefined || pot === null) {
    return (
      <>
        <Stack.Screen options={{ headerShown: true, title: words.title }} />
        {pot === undefined ? (
          <View style={{ flex: 1, backgroundColor: tokens.ground }}>
            <LoadingSkeleton rows={5} label={words.loading} />
          </View>
        ) : (
          <ScreenScroll>
            <Notice>{words.missing}</Notice>
          </ScreenScroll>
        )}
      </>
    )
  }

  const names = new Map(pot.participants.map((p) => [p._id, p.name]))
  const mine = pot.participants.find((p) => p._id === pot.myParticipantId)
  const myCents = mine?.balanceCents ?? 0
  const largest = Math.max(
    0,
    ...pot.participants.map((p) => Math.abs(p.balanceCents)),
  )
  const open = pot.status === 'open'
  const editExpense = (expenseId?: string) =>
    router.push(
      moduleHref(
        '/all/shared-costs/expense',
        expenseId ? { potId, expenseId } : { potId },
      ),
    )

  const heroCaption = !mine
    ? words.notInPot
    : myCents < 0
      ? words.youOwe
      : myCents > 0
        ? words.youAreOwed
        : words.square

  return (
    <>
      <Stack.Screen
        options={{
          headerShown: true,
          title: pot.name,
          headerRight: () => (
            <View style={styles.headerButtons}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={words.history}
                onPress={() =>
                  router.push(
                    moduleHref('/all/shared-costs/history', { potId }),
                  )
                }
                hitSlop={10}
              >
                <HistoryIcon size={22} color={tokens.accentText} />
              </Pressable>
              {open ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={words.addExpense}
                  onPress={() => editExpense()}
                  hitSlop={10}
                >
                  <Plus size={24} color={tokens.accentText} strokeWidth={2} />
                </Pressable>
              ) : null}
              {open ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={words.more}
                  onPress={() => setMore(true)}
                  hitSlop={10}
                >
                  <Ellipsis size={22} color={tokens.accentText} />
                </Pressable>
              ) : null}
            </View>
          ),
        }}
      />
      <ScreenScroll>
        <Card padded>
          <Figure
            caption={heroCaption}
            amount={format.money(Math.abs(myCents))}
            sub={fmt(words.heroSub, {
              total: format.money(pot.totalCents),
              expenses: plural(locale, pot.expenses.length, words.expenses),
            })}
          />
        </Card>

        <Section title={words.balances} />
        <Card>
          {pot.participants.map((participant, index) => {
            const name = participant.guest
              ? `${participant.name} (${words.guest})`
              : participant._id === pot.myParticipantId
                ? `${participant.name} (${words.you})`
                : participant.name
            const amount = format.signedMoney(participant.balanceCents)
            return (
              <BalanceRow
                key={participant._id}
                name={participant.name}
                amount={amount}
                cents={participant.balanceCents}
                largestCents={largest}
                spoken={`${name}, ${amount}`}
                last={index === pot.participants.length - 1}
              />
            )
          })}
        </Card>
        <Notice>{words.balanceFoot}</Notice>

        <Section title={words.expensesHead} />
        {pot.expenses.length === 0 ? (
          <Notice>{words.noExpenses}</Notice>
        ) : (
          byDate(pot.expenses).map((day) => (
            <View key={day.date} style={styles.day}>
              <Text style={[styles.date, { color: tokens.muted }]}>
                {format.date(day.date)}
              </Text>
              <Card>
                {day.expenses.map((expense, index) => {
                  const Icon = POT_CATEGORY_ICONS[expense.category]
                  return (
                    <Row
                      key={expense._id}
                      leading={
                        <Icon
                          size={20}
                          color={tokens.muted}
                          accessibilityElementsHidden
                        />
                      }
                      label={expense.description}
                      sub={fmt(words.paidBySub, {
                        name: names.get(expense.paidBy) ?? '',
                        how: splitHow(expense.split, words),
                      })}
                      value={format.money(expense.amountCents)}
                      emphasis
                      chevron={open}
                      last={index === day.expenses.length - 1}
                      onPress={open ? () => editExpense(expense._id) : undefined}
                    />
                  )
                })}
              </Card>
            </View>
          ))
        )}
        {open ? (
          <Card>
            <AddRow
              label={words.addExpense}
              onPress={() => editExpense()}
              last
            />
          </Card>
        ) : null}
      </ScreenScroll>


      {more ? (
        <MoreSheet
          potId={potId}
          potName={pot.name}
          inPot={pot.participants}
          onClose={() => setMore(false)}
          onDeleted={() => {
            setMore(false)
            router.back()
          }}
        />
      ) : null}
    </>
  )
}

function MoreSheet({
  potId,
  potName,
  inPot,
  onClose,
  onDeleted,
}: {
  potId: Id<'expensePots'>
  potName: string
  inPot: { userId: string | null; name: string }[]
  onClose: () => void
  onDeleted: () => void
}) {
  const { groupSlug, text } = useFinances()
  const words = text.pots
  const members = useQuery(api.groups.members, { slug: groupSlug })
  const addParticipant = useMutation(api.pots.addParticipant)
  const remove = useMutation(api.pots.remove)
  const { attempt, failure } = useFinanceWrite()
  const [guest, setGuest] = useState('')

  const missing = (members ?? []).filter(
    (member) => !inPot.some((p) => p.userId === member.userId),
  )

  function confirmDelete() {
    confirmDestructive({
      title: fmt(text.errors.confirmDelete, { name: potName }),
      message: words.deletePotBody,
      confirm: text.actions.delete,
      cancel: text.actions.cancel,
      onConfirm: () =>
        attempt(() => remove({ groupSlug, potId }), onDeleted),
    })
  }

  return (
    <NativeSheet title={words.more} onClose={onClose}>
      {failure}
      <Section title={words.addPerson} />
      <Card>
        {missing.map((member, index) => (
          <AddRow
            key={member.userId}
            label={fmt(words.addMember, { name: member.name })}
            onPress={() =>
              attempt(
                () =>
                  addParticipant({ groupSlug, potId, userId: member.userId }),
                () => {},
              )
            }
            last={index === missing.length - 1}
          />
        ))}
      </Card>
      <Field
        label={words.addGuest}
        value={guest}
        onChangeText={setGuest}
        placeholder={words.guestName}
      />
      <Card>
        <AddRow
          label={words.addGuest}
          onPress={() => {
            const name = guest.trim()
            if (!name) return
            attempt(
              () => addParticipant({ groupSlug, potId, guest: name }),
              () => setGuest(''),
            )
          }}
          last
        />
      </Card>
      <Notice>{words.guestHint}</Notice>
      <View style={{ marginTop: 16 }}>
        <Card>
          <Row label={words.deletePot} onPress={confirmDelete} last />
        </Card>
      </View>
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  headerButtons: { flexDirection: 'row', gap: 18, alignItems: 'center' },
  day: { gap: 6, marginBottom: 6 },
  date: { ...TYPE.footnoteStrong, paddingHorizontal: 4 },
})
