/**
 * One pot: what the Member is owed or owes, everyone's balance, where the
 * money went (APP-1254), and the expenses by date (APP-324).
 *
 * Balances are read live from the server, which works them out from the
 * frozen split of every expense and the settlements; the screen never sums
 * them itself. "Settle up" opens the transfers (APP-325); a pot where everyone
 * is at zero can be closed, and a closed pot reopened.
 */

import { dayIn } from '@gather/core/civil-date'
import {
  byDate,
  type PotCategory,
  spendMonthsShown,
  splitHow,
} from '@gather/core/finance'
import { useMutation } from 'convex/react'
import { Stack, useRouter } from 'expo-router'
import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { NativeSheet } from '../../components/NativeSheet'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { confirmDestructive } from '../../feedback/confirmDestructive'
import { useGroup } from '../../group/GroupProvider'
import { fmt, plural, useI18n } from '../../i18n'
import { UI_ICONS } from '../../theme/icons'
import { TABULAR, TYPE } from '../../theme/tokens'
import { moduleHref } from '../moduleDestination'
import { FINANCE_ICONS, POT_CATEGORY_ICONS } from './icons'
import { BalanceRow } from './potUi'
import {
  AddRow,
  Card,
  Field,
  Figure,
  Notice,
  PrimaryButton,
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
  const close = useMutation(api.pots.close)
  const reopen = useMutation(api.pots.reopen)
  const { attempt, failure } = useFinanceWrite()
  const { group } = useGroup()
  const dayOf = dayIn(group.timeZone)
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

  const settleUp = () =>
    router.push(moduleHref('/all/shared-costs/settle', { potId }))
  // Everyone at zero after something happened in the pot: it can be closed.
  const square =
    pot.transfers.length === 0 &&
    (pot.expenses.length > 0 || pot.settlements.length > 0)
  const lastSettled = pot.settlements[0]?.createdAt

  const heroCaption = square
    ? words.allSquare
    : !mine
      ? words.notInPot
      : myCents < 0
        ? words.youOwe
        : myCents > 0
          ? words.youAreOwed
          : words.square
  const heroSub =
    square && lastSettled !== undefined
      ? fmt(plural(locale, pot.settlements.length, words.settlementsSub), {
          when: `${format.date(dayOf(lastSettled))} ${format.time(lastSettled)}`,
        })
      : fmt(words.heroSub, {
          total: format.money(pot.totalCents),
          expenses: plural(locale, pot.expenses.length, words.expenses),
        })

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
        {failure}
        <Card padded>
          <Figure
            caption={heroCaption}
            amount={format.money(square ? 0 : Math.abs(myCents))}
            sub={heroSub}
          />
          {open && pot.transfers.length > 0 ? (
            <View style={styles.heroButton}>
              <PrimaryButton label={words.settleUp} onPress={settleUp} />
            </View>
          ) : null}
        </Card>
        {open ? null : (
          <>
            <Notice>{words.closedNotice}</Notice>
            <PrimaryButton
              label={words.reopenPot}
              onPress={() =>
                attempt(() => reopen({ groupSlug, potId }), () => {})
              }
            />
          </>
        )}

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
        {open && square ? (
          <>
            <PrimaryButton
              label={words.closePot}
              onPress={() =>
                attempt(() => close({ groupSlug, potId }), () => {})
              }
            />
            <Notice>{words.closeFoot}</Notice>
          </>
        ) : null}

        {pot.expenses.length > 0 ? <WhereItWent spend={pot.spend} /> : null}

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
                      label={
                        expense.recurringMonth
                          ? fmt(words.automaticTitle, {
                              name: expense.description,
                              month: new Date(
                                `${expense.recurringMonth}-01T00:00:00`,
                              ).toLocaleDateString(locale, { month: 'long' }),
                            })
                          : expense.description
                      }
                      badge={
                        expense.recurringMonth ? words.automatic : undefined
                      }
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
        {pot.expenses.some((expense) => expense.recurringMonth) ? (
          <Notice>{words.automaticFoot}</Notice>
        ) : null}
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
          onSettleUp={() => {
            setMore(false)
            settleUp()
          }}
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

/**
 * "Where it went": the pot's spend per category, largest first, and per
 * month, newest first, each a row with a bar scaled to the largest. Months
 * only when the expenses span more than one; the newest six, then "Show all".
 * The server counts expenses only, never settlements.
 */
function WhereItWent({
  spend,
}: {
  spend: {
    categories: { key: PotCategory; cents: number }[]
    months: { key: string; cents: number }[]
  }
}) {
  const tokens = useMoneyTokens()
  const { format, text } = useFinances()
  const words = text.pots.where
  const [allMonths, setAllMonths] = useState(false)
  const largestCategory = Math.max(0, ...spend.categories.map((c) => c.cents))
  const months = spendMonthsShown(spend.months, allMonths)

  return (
    <>
      <Section title={words.title} />
      <Card>
        <View style={styles.where}>
          <Text style={[styles.whereHead, { color: tokens.muted }]}>
            {words.byCategory}
          </Text>
          {spend.categories.map((category) => (
            <SpendRow
              key={category.key}
              icon={category.key}
              label={text.pots.categories[category.key]}
              amount={format.money(category.cents)}
              cents={category.cents}
              largestCents={largestCategory}
            />
          ))}
          {spend.months.length > 0 ? (
            <>
              <View
                style={[styles.rule, { backgroundColor: tokens.hair }]}
              />
              <Text style={[styles.whereHead, { color: tokens.muted }]}>
                {words.byMonth}
              </Text>
              {months.shown.map((month) => (
                <SpendRow
                  key={month.key}
                  label={format.month(`${month.key}-01`)}
                  amount={format.money(month.cents)}
                  cents={month.cents}
                  largestCents={months.largestCents}
                />
              ))}
              {months.total !== null ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ expanded: allMonths }}
                  onPress={() => setAllMonths((shown) => !shown)}
                  hitSlop={12}
                  testID="pot-where-months"
                  style={styles.moreMonths}
                >
                  <Text style={[styles.moreLabel, { color: tokens.accentText }]}>
                    {allMonths
                      ? words.fewerMonths
                      : fmt(words.allMonths, { count: months.total })}
                  </Text>
                </Pressable>
              ) : null}
            </>
          ) : null}
        </View>
      </Card>
      <Notice>{words.foot}</Notice>
    </>
  )
}

/** One bar of "Where it went", read as one element: "Groceries, € 126,40". */
function SpendRow({
  icon,
  label,
  amount,
  cents,
  largestCents,
}: {
  icon?: PotCategory
  label: string
  amount: string
  cents: number
  largestCents: number
}) {
  const tokens = useMoneyTokens()
  const Icon = icon ? POT_CATEGORY_ICONS[icon] : null
  const share = largestCents > 0 ? cents / largestCents : 0
  // Never thinner than a sliver, so a small amount still shows a bar.
  const width = `${Math.max(2, Math.round(share * 100))}%` as const
  return (
    <View accessible accessibilityLabel={`${label}, ${amount}`}>
      <View style={styles.spendLine}>
        {Icon ? (
          <Icon size={16} color={tokens.muted} accessibilityElementsHidden />
        ) : null}
        <Text style={[styles.spendLabel, { color: tokens.ink }]}>{label}</Text>
        <Text style={[styles.spendAmount, { color: tokens.ink }]}>
          {amount}
        </Text>
      </View>
      <View style={[styles.spendTrack, { backgroundColor: tokens.surface2 }]}>
        <View
          style={[
            styles.spendFill,
            { width, backgroundColor: tokens.accentText },
          ]}
        />
      </View>
    </View>
  )
}

function MoreSheet({
  potId,
  potName,
  inPot,
  onSettleUp,
  onClose,
  onDeleted,
}: {
  potId: Id<'expensePots'>
  potName: string
  inPot: { userId: string | null; name: string }[]
  onSettleUp: () => void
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
      <Card>
        <Row label={words.settleUp} chevron onPress={onSettleUp} last />
      </Card>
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
  heroButton: { marginTop: 12 },
  day: { gap: 6, marginBottom: 6 },
  date: { ...TYPE.footnoteStrong, paddingHorizontal: 4 },
  where: { paddingTop: 14, paddingBottom: 16, gap: 12 },
  whereHead: { ...TYPE.footnoteStrong },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 2 },
  spendLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  spendLabel: { ...TYPE.subhead, flex: 1 },
  spendAmount: { ...TYPE.subhead, ...TABULAR, fontWeight: '600' },
  spendTrack: { height: 8, borderRadius: 4, marginTop: 5, overflow: 'hidden' },
  spendFill: { height: '100%', borderRadius: 4 },
  moreMonths: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  moreLabel: { ...TYPE.subhead, fontWeight: '600' },
})
