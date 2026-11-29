/**
 * Settle up a pot (APP-325, designs/shared-costs A1–A3): the fewest transfers
 * that bring everyone to zero, "Mark paid" with undo, and each person's
 * payment-request link.
 *
 * The server works the transfers out from the live balances; this screen only
 * draws them. "Pay" opens the link the person being paid stored, in their
 * bank or Tikkie app: Gather never moves money itself.
 */

import { dayIn } from '@gather/core/civil-date'
import { paymentLinkOrNull } from '@gather/core/finance'
import { useMutation } from 'convex/react'
import { Stack } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Linking, StyleSheet, Switch, Text, View } from 'react-native'
import { LoadingSkeleton } from '../../components/LoadingSkeleton'
import { NativeSheet } from '../../components/NativeSheet'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { haptics } from '../../feedback/haptics'
import { useGroup } from '../../group/GroupProvider'
import { fmt, plural, useI18n } from '../../i18n'
import { showAlert } from '../../observability/native-presentation'
import { TYPE } from '../../theme/tokens'
import { useSheetResume } from '../../ui/sheet-drafts'
import { useUndoToast } from '../../ui/undo-toast'
import { TransferButton, TransferRow } from './potUi'
import { shortLink, transferOffer } from './potView'
import {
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

type Participant = {
  _id: Id<'potParticipants'>
  name: string
  userId: string | null
  guest: boolean
  paymentLink: string | null
  linkEverywhere: boolean
}

export function PotSettleScreen({ potId }: { potId: Id<'expensePots'> }) {
  const tokens = useMoneyTokens()
  const { locale } = useI18n()
  const { group } = useGroup()
  const { groupSlug, format, text } = useFinances()
  const words = text.pots
  const pot = useQuery(api.pots.get, { groupSlug, potId })
  const settle = useMutation(api.pots.settle)
  const undo = useMutation(api.pots.undoSettlement)
  const { attempt, failure } = useFinanceWrite()
  const { show, toast } = useUndoToast()
  const [editing, setEditing] = useState<Participant | null>(null)
  const dayOf = dayIn(group.timeZone)

  if (pot === undefined || pot === null) {
    return (
      <>
        <Stack.Screen options={{ headerShown: true, title: words.settleUp }} />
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

  const open = pot.status === 'open'
  const byId = new Map(pot.participants.map((p) => [p._id as string, p]))
  const nameOf = (id: string) => byId.get(id)?.name ?? ''
  const linkOf = (id: string) => byId.get(id)?.paymentLink ?? null
  const left = pot.transfers.reduce((sum, t) => sum + t.amountCents, 0)
  const when = (at: number) =>
    `${format.date(dayOf(at))} ${format.time(at)}`

  function markPaid(transfer: {
    from: string
    to: string
    amountCents: number
  }) {
    const from = nameOf(transfer.from)
    const to = nameOf(transfer.to)
    const amount = format.money(transfer.amountCents)
    attempt(
      () =>
        settle({
          groupSlug,
          potId,
          from: transfer.from as Id<'potParticipants'>,
          to: transfer.to as Id<'potParticipants'>,
          amountCents: transfer.amountCents,
        }),
      (settlementId) => {
        haptics.itemCompleted()
        show({
          message: fmt(words.settledToast, { from, to, amount }),
          undo: {
            label: words.undo,
            onPress: () =>
              attempt(() => undo({ groupSlug, settlementId }), () => {}),
          },
        })
      },
    )
  }

  function pay(link: string) {
    // Stored links are checked on save; checked again here before leaving.
    const safe = paymentLinkOrNull(link)
    if (!safe) {
      showAlert(words.openLinkFailed)
      return
    }
    Linking.openURL(safe).catch(() => showAlert(words.openLinkFailed))
  }

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: words.settleUp }} />
      <ScreenScroll bottomInset={96}>
        {failure}
        <Card padded>
          {pot.transfers.length > 0 ? (
            <Figure
              caption={words.leftToSettle}
              amount={format.money(left)}
              sub={plural(locale, pot.transfers.length, words.transfersSub)}
            />
          ) : (
            <Figure
              caption={words.allSquare}
              amount={format.money(0)}
              sub={words.nothingToSettle}
            />
          )}
        </Card>
        {open ? null : <Notice>{words.closedNotice}</Notice>}

        {pot.transfers.length > 0 ? (
          <>
            <Section title={words.howToZero} />
            <Card>
              {pot.transfers.map((transfer, index) => {
                const from = nameOf(transfer.from)
                const to = nameOf(transfer.to)
                const amount = format.money(transfer.amountCents)
                const offer = transferOffer(
                  transfer,
                  pot.myParticipantId,
                  linkOf,
                )
                const sub =
                  offer.note === 'hasLink'
                    ? fmt(words.hasLink, { name: to })
                    : offer.note === 'noLink'
                      ? fmt(words.noLinkYet, { name: to })
                      : undefined
                const label = `${from} → ${to}`
                return (
                  <TransferRow
                    key={`${transfer.from}-${transfer.to}`}
                    label={label}
                    amount={amount}
                    sub={sub}
                    spoken={[label, amount, sub].filter(Boolean).join(', ')}
                    last={index === pot.transfers.length - 1}
                    actions={
                      open ? (
                        <>
                          {offer.payLink ? (
                            <TransferButton
                              filled
                              label={words.pay}
                              spoken={fmt(words.paySpoken, {
                                name: to,
                                amount,
                              })}
                              onPress={() => offer.payLink && pay(offer.payLink)}
                            />
                          ) : null}
                          <TransferButton
                            label={words.markPaid}
                            spoken={fmt(words.markPaidSpoken, {
                              from,
                              to,
                              amount,
                            })}
                            onPress={() => markPaid(transfer)}
                          />
                        </>
                      ) : undefined
                    }
                  />
                )
              })}
            </Card>
            <Notice>{words.settleFoot}</Notice>
          </>
        ) : null}

        {pot.settlements.length > 0 ? (
          <>
            <Section title={words.settledHead} />
            <Card>
              {pot.settlements.map((settlement, index) => {
                const from = nameOf(settlement.from)
                const to = nameOf(settlement.to)
                const amount = format.money(settlement.amountCents)
                const sub = settlement.byMe
                  ? fmt(words.settledByYou, { when: when(settlement.createdAt) })
                  : fmt(words.settledBy, {
                      when: when(settlement.createdAt),
                      name: settlement.by || words.formerMember,
                    })
                const label = `${from} → ${to}`
                return (
                  <TransferRow
                    key={settlement._id}
                    muted
                    label={label}
                    amount={amount}
                    sub={sub}
                    spoken={`${label}, ${amount}, ${sub}`}
                    last={index === pot.settlements.length - 1}
                    actions={
                      open ? (
                        <TransferButton
                          label={words.undo}
                          spoken={fmt(words.undoSpoken, { from, to, amount })}
                          onPress={() =>
                            attempt(
                              () =>
                                undo({
                                  groupSlug,
                                  settlementId: settlement._id,
                                }),
                              () => {},
                            )
                          }
                        />
                      ) : undefined
                    }
                  />
                )
              })}
            </Card>
          </>
        ) : null}

        <Section title={words.paymentLinks} />
        <Card>
          {pot.participants.map((participant, index) => {
            // A Member sets only their own link; anyone may set a guest's.
            const editable =
              open &&
              (participant.guest || participant._id === pot.myParticipantId)
            return (
              <Row
                key={participant._id}
                label={participant.name}
                sub={
                  participant.paymentLink
                    ? shortLink(participant.paymentLink)
                    : words.noLink
                }
                value={
                  editable && !participant.paymentLink
                    ? words.addLink
                    : undefined
                }
                chevron={editable}
                onPress={editable ? () => setEditing(participant) : undefined}
                last={index === pot.participants.length - 1}
              />
            )
          })}
        </Card>
        <Notice>{words.linksFoot}</Notice>
      </ScreenScroll>

      {editing ? (
        <PaymentLinkSheet
          participant={editing}
          potName={pot.name}
          mine={editing._id === pot.myParticipantId}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {toast}
    </>
  )
}

function PaymentLinkSheet({
  participant,
  potName,
  mine,
  onClose,
}: {
  participant: Participant
  potName: string
  /** Only your own link can be your default for every pot. */
  mine: boolean
  onClose: () => void
}) {
  const tokens = useMoneyTokens()
  const { groupSlug, text } = useFinances()
  const words = text.pots
  const setPaymentLink = useMutation(api.pots.setPaymentLink)
  const { attempt, failure, writes } = useFinanceWrite()
  const [link, setLink] = useState(participant.paymentLink ?? '')
  const [everywhere, setEverywhere] = useState(participant.linkEverywhere)
  // A share closed the sheet: open on what was typed (APP-622).
  const resume = useSheetResume({
    place: 'finances:pots:link',
    open: participant._id,
    values: { link, everywhere },
    restore: (was) => {
      setLink(was.link)
      setEverywhere(was.everywhere)
    },
    writes,
  })
  const resumed = useRef(false)
  useEffect(() => {
    if (resumed.current) return
    resumed.current = true
    resume(participant._id)
  }, [resume, participant._id])

  const typed = link.trim()
  const valid = typed === '' || paymentLinkOrNull(typed) !== null
  const save = (next: string) =>
    attempt(
      () =>
        setPaymentLink({
          groupSlug,
          participantId: participant._id,
          link: next,
          everywhere: mine && everywhere,
        }),
      onClose,
    )

  return (
    <NativeSheet
      title={fmt(words.linkFor, { name: participant.name })}
      subtitle={fmt(words.linkSub, { name: participant.name })}
      onClose={onClose}
      confirm={{
        label: text.actions.save,
        onPress: () => save(typed),
        disabled: !valid,
        group: 'money',
      }}
    >
      {failure}
      <Field
        label={words.link}
        value={link}
        onChangeText={setLink}
        placeholder={words.linkPlaceholder}
        keyboardType="url"
        autoFocus={!participant.paymentLink}
      />
      {valid ? null : (
        <Text style={[styles.invalid, { color: tokens.danger }]}>
          {words.linkInvalid}
        </Text>
      )}
      {mine ? (
        <Card>
          <View style={styles.switchRow}>
            <Text style={[styles.switchLabel, { color: tokens.ink }]}>
              {words.linkEverywhere}
            </Text>
            <Switch
              value={everywhere}
              accessibilityLabel={words.linkEverywhere}
              onValueChange={(next) => {
                haptics.selectionChanged()
                setEverywhere(next)
              }}
              trackColor={{ false: tokens.surface2 }}
            />
          </View>
        </Card>
      ) : null}
      <Notice>
        {fmt(mine ? words.linkNote : words.linkNoteOther, { pot: potName })}
      </Notice>
      {participant.paymentLink ? (
        <View style={{ marginTop: 8 }}>
          <Card>
            <Row label={words.removeLink} onPress={() => save('')} last />
          </Card>
        </View>
      ) : null}
    </NativeSheet>
  )
}

const styles = StyleSheet.create({
  invalid: { ...TYPE.footnote, paddingHorizontal: 4 },
  switchRow: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 12,
  },
  switchLabel: { ...TYPE.body, flex: 1 },
})
