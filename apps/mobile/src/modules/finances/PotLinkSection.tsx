/**
 * "In a pot" on a recurring cost (APP-327): the pot it is booked into and who
 * pays it there, and unlinking.
 *
 * Linking picks an open pot, then its payer. The cost's split has to name only
 * people who are in that pot, so the payer sheet says who is missing and adds
 * them in one tap, rather than letting the server refuse. The posting itself
 * is the monthly job's; the footer says when the next one lands.
 */

import {
  type CostFrequency,
  nextPostMonth,
  postedCents,
  postMonthOf,
} from '@gather/core/finance'
import { useMutation } from 'convex/react'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { NativeSheet } from '../../components/NativeSheet'
import { api, type Id } from '../../convex/api'
import { useQuery } from '../../convex/queries'
import { fmt } from '../../i18n'
import { AddRow, Card, Chip, Notice, Row, Section } from './ui'
import { useFinances } from './useFinances'
import { useFinanceWrite } from './useFinanceWrite'

export interface LinkableCost {
  _id: Id<'recurringCosts'>
  amountCents: number
  frequency: CostFrequency
  split?: { userId: Id<'users'>; percent: number }[]
  potLink?: {
    potId: Id<'expensePots'>
    payerParticipantId: Id<'potParticipants'>
  }
}

export function PotLinkSection({ cost }: { cost: LinkableCost }) {
  const { groupSlug, format, text } = useFinances()
  const words = text.recurringCosts.cost
  const pots = useQuery(api.pots.list, { groupSlug })
  const link = useMutation(api.recurringCosts.linkToPot)
  const unlink = useMutation(api.recurringCosts.unlinkFromPot)
  const { attempt, failure } = useFinanceWrite()

  const [sheet, setSheet] = useState<'pot' | 'payer' | null>(null)
  // The pot the payer sheet is for: the one just chosen, else the linked one.
  const [chosen, setChosen] = useState<Id<'expensePots'> | null>(null)
  const linkedPot = useQuery(
    api.pots.get,
    cost.potLink ? { groupSlug, potId: cost.potLink.potId } : 'skip',
  )
  const sheetPotId = chosen ?? cost.potLink?.potId ?? null
  const sheetPot = useQuery(
    api.pots.get,
    sheetPotId ? { groupSlug, potId: sheetPotId } : 'skip',
  )
  const members = useQuery(api.groups.members, { slug: groupSlug })
  const addParticipant = useMutation(api.pots.addParticipant)

  const open = (pots ?? []).filter((pot) => pot.status === 'open')
  const payer = linkedPot?.participants.find(
    (p) => p._id === cost.potLink?.payerParticipantId,
  )
  const shares = (cost.split ?? []).filter((share) => share.percent > 0)
  const missing = sheetPot
    ? shares
        .filter(
          (share) => !sheetPot.participants.some((p) => p.userId === share.userId),
        )
        .map((share) => ({
          userId: share.userId,
          name:
            members?.find((member) => member.userId === share.userId)?.name ??
            '',
        }))
    : []

  const close = () => {
    setSheet(null)
    setChosen(null)
  }

  const next = nextPostMonth(cost.frequency, postMonthOf(Date.now()))

  return (
    <>
      <Section title={words.inAPot} />
      {sheet === null ? failure : null}
      <Card>
        <Row
          label={words.pot}
          value={linkedPot?.name ?? words.noPot}
          chevron
          last={!cost.potLink}
          onPress={() => setSheet('pot')}
        />
        {cost.potLink ? (
          <Row
            label={words.paidBy}
            value={payer?.name ?? ''}
            chevron
            last
            onPress={() => setSheet('payer')}
          />
        ) : null}
      </Card>
      <Notice>
        {cost.potLink && linkedPot
          ? fmt(words.potFoot, {
              amount: format.money(postedCents(cost)),
              pot: linkedPot.name,
              next: format.date(`${next}-01`),
            })
          : words.potFootUnlinked}
      </Notice>
      {cost.potLink && linkedPot ? (
        <Card>
          <Row
            label={fmt(words.unlink, { pot: linkedPot.name })}
            last
            onPress={() =>
              attempt(() => unlink({ id: cost._id, groupSlug }), () => {})
            }
          />
        </Card>
      ) : null}

      {sheet === 'pot' ? (
        <NativeSheet title={words.choosePot} onClose={close}>
          {failure}
          {open.length === 0 ? (
            <Notice>{words.noPots}</Notice>
          ) : (
            <View style={styles.chips}>
              {open.map((pot) => (
                <Chip
                  key={pot._id}
                  label={pot.name}
                  selected={cost.potLink?.potId === pot._id}
                  onPress={() => {
                    setChosen(pot._id)
                    setSheet('payer')
                  }}
                />
              ))}
            </View>
          )}
        </NativeSheet>
      ) : null}

      {sheet === 'payer' && sheetPotId ? (
        <NativeSheet
          title={words.choosePayer}
          subtitle={sheetPot?.name}
          onClose={close}
        >
          {failure}
          {shares.length === 0 ? (
            <Notice>{words.needsSplit}</Notice>
          ) : missing.length > 0 ? (
            <>
              <Notice>
                {fmt(words.notInPot, {
                  names: missing.map((m) => m.name).join(', '),
                  pot: sheetPot?.name ?? '',
                })}
              </Notice>
              <Card>
                {missing.map((member, index) => (
                  <AddRow
                    key={member.userId}
                    label={fmt(text.pots.addMember, { name: member.name })}
                    onPress={() =>
                      attempt(
                        () =>
                          addParticipant({
                            groupSlug,
                            potId: sheetPotId,
                            userId: member.userId,
                          }),
                        () => {},
                      )
                    }
                    last={index === missing.length - 1}
                  />
                ))}
              </Card>
            </>
          ) : (
            <View style={styles.chips}>
              {(sheetPot?.participants ?? []).map((participant) => (
                <Chip
                  key={participant._id}
                  label={participant.name}
                  selected={
                    cost.potLink?.potId === sheetPotId &&
                    cost.potLink.payerParticipantId === participant._id
                  }
                  onPress={() =>
                    attempt(
                      () =>
                        link({
                          id: cost._id,
                          groupSlug,
                          potId: sheetPotId,
                          payerParticipantId: participant._id,
                        }),
                      close,
                    )
                  }
                />
              ))}
            </View>
          )}
        </NativeSheet>
      ) : null}
    </>
  )
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
