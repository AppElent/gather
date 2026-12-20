import { transferOffer } from '@gather/core/finance'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, plural, useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { Dialog } from '../app/Dialog'
import { PotPaymentLinks } from './PotPaymentLinks'
import { useMoney } from './parts'

export type Pot = NonNullable<FunctionReturnType<typeof api.pots.get>>

/**
 * "Settle up" (APP-325 on the web, APP-1254): the fewest transfers that bring
 * everyone to zero, each with "Mark paid", and what was settled with "Undo".
 * "Pay" only on the reader's own transfer to someone with a payment link, and
 * it opens that link; Gather pays nothing itself. Below them, each
 * participant's payment link, which an open pot lets the reader set where the
 * phone does (APP-1828, `PotPaymentLinks`).
 */
export function PotSettleDialog({
  pot,
  groupSlug,
  note,
  onClose,
}: {
  pot: Pot
  groupSlug: string
  /** Why Settle up opened, when Close pot sent the Member here. */
  note?: string
  onClose: () => void
}) {
  const { locale, messages } = useI18n()
  const { finances } = messages
  const words = finances.pots
  const money = useMoney()
  const errorText = useErrorMessage()
  const settle = useMutation(api.pots.settle)
  const undo = useMutation(api.pots.undoSettlement)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const names = new Map(
    pot.participants.map((p) => [
      p._id as string,
      p._id === pot.myParticipantId ? `${p.name} (${words.you})` : p.name,
    ]),
  )
  const nameOf = (id: string) => names.get(id) ?? ''
  const plain = new Map(pot.participants.map((p) => [p._id as string, p.name]))
  const links = new Map(
    pot.participants.map((p) => [p._id as string, p.paymentLink]),
  )

  async function run(key: string, work: () => Promise<unknown>) {
    if (busy) return
    setBusy(key)
    setError(null)
    try {
      await work()
    } catch (caught) {
      setError(errorText(caught, words.web.saveError))
    } finally {
      setBusy(null)
    }
  }

  const when = (at: number) =>
    new Date(at).toLocaleString(locale, {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    })

  const rowClass =
    'flex min-h-[var(--size-row-min)] flex-wrap items-center gap-x-3 gap-y-2 py-2.5 [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)]'

  return (
    <Dialog
      title={words.settleUp}
      onClose={onClose}
      actions={
        <button
          type="button"
          onClick={onClose}
          className={buttonClass.secondary}
        >
          {messages.common.actions.close}
        </button>
      }
    >
      <div className="grid gap-4">
        {note ? <p className="m-0 text-body font-semibold">{note}</p> : null}
        <p className="m-0 text-body text-[var(--muted)]">
          {pot.transfers.length === 0
            ? words.nothingToSettle
            : plural(locale, pot.transfers.length, words.transfersSub)}
        </p>

        {pot.transfers.length > 0 ? (
          <ul
            aria-label={words.howToZero}
            className="m-0 list-none rounded-[var(--radius-control)] bg-[var(--ground)] px-4 py-0"
          >
            {pot.transfers.map((transfer) => {
              const key = `${transfer.from}-${transfer.to}`
              const offer = transferOffer(
                transfer,
                pot.myParticipantId,
                (id) => links.get(id) ?? null,
              )
              const amount = money(transfer.amountCents)
              const to = plain.get(transfer.to) ?? ''
              return (
                <li key={key} className={rowClass}>
                  <span className="min-w-0 flex-1">
                    <span className="block text-body font-semibold">
                      {nameOf(transfer.from)} → {nameOf(transfer.to)}
                    </span>
                    {offer.note ? (
                      <span className="block text-footnote text-[var(--muted)]">
                        {fmt(
                          offer.note === 'hasLink'
                            ? words.hasLink
                            : words.noLinkYet,
                          { name: to },
                        )}
                      </span>
                    ) : null}
                  </span>
                  <span className="shrink-0 text-body font-semibold tabular-nums">
                    {amount}
                  </span>
                  <span className="flex shrink-0 gap-2">
                    {offer.payLink ? (
                      <a
                        href={offer.payLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={fmt(words.paySpoken, { name: to, amount })}
                        className={`${buttonClass.primary} min-h-9 px-4 text-subhead`}
                      >
                        {words.pay}
                      </a>
                    ) : null}
                    <button
                      type="button"
                      disabled={busy !== null || pot.status === 'closed'}
                      aria-label={fmt(words.markPaidSpoken, {
                        from: plain.get(transfer.from) ?? '',
                        to,
                        amount,
                      })}
                      onClick={() =>
                        run(key, () =>
                          settle({
                            groupSlug,
                            potId: pot._id,
                            from: transfer.from as Id<'potParticipants'>,
                            to: transfer.to as Id<'potParticipants'>,
                            amountCents: transfer.amountCents,
                          }),
                        )
                      }
                      className={`${buttonClass.onWash} min-h-9 px-4 text-subhead`}
                    >
                      {busy === key
                        ? messages.common.actions.working
                        : words.markPaid}
                    </button>
                  </span>
                </li>
              )
            })}
          </ul>
        ) : null}

        {pot.settlements.length > 0 ? (
          <section className="grid gap-2">
            <h3 className="m-0 text-footnote font-semibold text-[var(--muted)]">
              {words.settledHead}
            </h3>
            <ul className="m-0 list-none rounded-[var(--radius-control)] bg-[var(--ground)] px-4 py-0">
              {pot.settlements.map((settlement) => {
                const amount = money(settlement.amountCents)
                const from = plain.get(settlement.from) ?? ''
                const to = plain.get(settlement.to) ?? ''
                return (
                  <li key={settlement._id} className={rowClass}>
                    <span className="min-w-0 flex-1">
                      <span className="block text-body text-[var(--muted)]">
                        {nameOf(settlement.from)} → {nameOf(settlement.to)}
                      </span>
                      <span className="block text-footnote text-[var(--muted)]">
                        {settlement.byMe
                          ? fmt(words.settledByYou, {
                              when: when(settlement.createdAt),
                            })
                          : fmt(words.settledBy, {
                              when: when(settlement.createdAt),
                              name: settlement.by || words.formerMember,
                            })}
                      </span>
                    </span>
                    <span className="shrink-0 text-body font-semibold tabular-nums">
                      {amount}
                    </span>
                    <button
                      type="button"
                      disabled={busy !== null || pot.status === 'closed'}
                      aria-label={fmt(words.undoSpoken, { from, to, amount })}
                      onClick={() =>
                        run(settlement._id, () =>
                          undo({ groupSlug, settlementId: settlement._id }),
                        )
                      }
                      className={`${buttonClass.onWash} min-h-9 px-4 text-subhead`}
                    >
                      {busy === settlement._id
                        ? messages.common.actions.working
                        : words.undo}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        ) : null}

        {error ? (
          <p
            role="alert"
            className="m-0 text-footnote font-semibold text-[var(--danger)]"
          >
            {error}
          </p>
        ) : null}

        <PotPaymentLinks pot={pot} groupSlug={groupSlug} />

        <p className="m-0 text-footnote text-[var(--muted)]">
          {words.settleFoot} {words.linksFoot}
        </p>
      </div>
    </Dialog>
  )
}
