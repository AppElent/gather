import { byDate, splitHow } from '@gather/core/finance'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import { History } from 'lucide-react'
import { useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { fmt, plural, useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { dateInWords } from '../../lib/rowDate'
import { useDayIn } from '../../lib/useDayIn'
import { Breadcrumbs } from '../app/Breadcrumbs'
import { buttonClass } from '../app/buttons'
import { useConfirmAction } from '../app/ConfirmAction'
import { Dialog } from '../app/Dialog'
import { EmptyState } from '../app/EmptyState'
import { Icon } from '../app/Icon'
import {
  InsetList,
  InsetRow,
  SectionFooter,
  SectionLabel,
} from '../app/InsetList'
import {
  ListDetailLayout,
  ListLoadingState,
} from '../app/ListDetailLayout'
import { RowMenu } from '../app/RowMenu'
import { useCurrentGroup, useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { useIsDesktop } from '../app/useMediaQuery'
import { WashHeader } from '../app/WashHeader'
import { useCloseOnEscape } from '../tasks/useCloseOnEscape'
import { POT_CATEGORY_ICON, signedMoney } from './money'
import { PotExpensePanel } from './PotExpensePanel'
import { type Pot, PotSettleDialog } from './PotSettleDialog'
import { useMoney } from './parts'
import { WhereItWent } from './WhereItWent'

/**
 * One pot on the web (APP-1254): its expenses by day on the left; on the
 * right what the reader owes or is owed, "Settle up", everyone's balance and
 * "Where it went". The open expense (`?expense=id|new`) takes the right column
 * at `lg` and up, and the whole page below it.
 */
export function PotPage({
  potId,
  expenseId,
}: {
  potId: string
  expenseId?: string
}) {
  const group = useRequiredCurrentGroup()
  const { messages } = useI18n()
  const words = messages.finances.pots
  const moduleLabel = messages.modules.byId['shared-costs'].label
  const pot = useQuery(api.pots.get, {
    groupSlug: group.slug,
    potId: potId as Id<'expensePots'>,
  })

  const trail = [
    { label: moduleLabel, link: linkTo('shared-costs') },
    ...(pot ? [{ label: pot.name }] : []),
  ]

  if (pot === undefined)
    return (
      <div className="mx-auto grid max-w-6xl gap-4">
        <Breadcrumbs trail={trail} className="" />
        <ListLoadingState label={words.loading} />
      </div>
    )
  if (pot === null)
    return (
      <div className="mx-auto grid max-w-6xl gap-4">
        <Breadcrumbs trail={trail} className="" />
        <EmptyState
          kind="nothing-found"
          title={words.web.missingTitle}
          body={words.missing}
          action={{ label: words.web.backToPots, link: linkTo('shared-costs') }}
        />
      </div>
    )
  return (
    <LoadedPot
      key={pot._id}
      pot={pot}
      expenseId={expenseId}
      trail={trail}
      moduleLabel={moduleLabel}
    />
  )
}

function LoadedPot({
  pot,
  expenseId,
  trail,
  moduleLabel,
}: {
  pot: Pot
  expenseId?: string
  trail: { label: string; link?: ReturnType<typeof linkTo> }[]
  moduleLabel: string
}) {
  const group = useRequiredCurrentGroup()
  const { current } = useCurrentGroup()
  const { locale, messages } = useI18n()
  const { finances } = messages
  const words = finances.pots
  const money = useMoney()
  const navigate = useNavigate()
  const isDesktop = useIsDesktop()
  const today = useDayIn(current?.timeZone)
  const { confirm, dialog } = useConfirmAction()
  const close = useMutation(api.pots.close)
  const reopen = useMutation(api.pots.reopen)
  const remove = useMutation(api.pots.remove)
  const [sheet, setSheet] = useState<
    'settle' | 'settle-first' | 'history' | null
  >(null)
  const guardedClose = useRef<(() => void) | null>(null)

  const closed = pot.status === 'closed'
  const open = expenseId === 'new' ? 'new' : expenseId
  const expense =
    open && open !== 'new'
      ? pot.expenses.find((item) => item._id === open)
      : undefined
  const missingExpense = open !== undefined && open !== 'new' && !expense

  const potLink = linkTo('pot', { potId: pot._id })
  const openExpense = (id: string) =>
    navigate({ ...potLink, search: { expense: id } })
  const closeExpense = () => navigate({ ...potLink, search: {} })
  const requestClose = () =>
    guardedClose.current ? guardedClose.current() : closeExpense()
  useCloseOnEscape(open !== undefined, requestClose)

  const nameOf = new Map(
    pot.participants.map((p) => [
      p._id as string,
      p._id === pot.myParticipantId
        ? `${p.name} (${words.you})`
        : p.guest
          ? `${p.name} (${words.guest})`
          : p.name,
    ]),
  )
  const mine = pot.participants.find((p) => p._id === pot.myParticipantId)
  const allZero = pot.participants.every((p) => p.balanceCents === 0)
  const largestBalance = Math.max(
    1,
    ...pot.participants.map((p) => Math.abs(p.balanceCents)),
  )

  // Closing is undone by Reopen, so it asks nothing. A pot that is not
  // square opens Settle up instead, with the reason on top.
  function askClose() {
    if (!allZero) {
      setSheet('settle-first')
      return
    }
    void close({ groupSlug: group.slug, potId: pot._id })
  }

  function askDelete() {
    confirm({
      title: fmt(words.web.deletePotTitle, { name: pot.name }),
      body: words.deletePotBody,
      confirmLabel: finances.actions.delete,
      run: async () => {
        await remove({ groupSlug: group.slug, potId: pot._id })
        navigate(linkTo('shared-costs'))
      },
    })
  }

  const hero = (
    <section className="grid gap-3 rounded-[var(--radius-card)] bg-[var(--surface)] p-4">
      <div>
        <p className="m-0 text-footnote text-[var(--muted)]">
          {!mine
            ? words.notInPot
            : mine.balanceCents < 0
              ? words.youOwe
              : mine.balanceCents > 0
                ? words.youAreOwed
                : words.square}
        </p>
        {mine ? (
          <p
            className={`m-0 font-rounded text-large-title font-bold tabular-nums ${
              mine.balanceCents < 0 ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
            }`}
          >
            {money(Math.abs(mine.balanceCents))}
          </p>
        ) : null}
        <p className="m-0 text-footnote text-[var(--muted)]">
          {fmt(words.heroSub, {
            total: money(pot.totalCents),
            expenses: plural(locale, pot.expenses.length, words.expenses),
          })}
        </p>
      </div>
      {closed ? null : (
        <button
          type="button"
          onClick={() => setSheet('settle')}
          className={`${buttonClass.primary} w-full`}
        >
          {words.settleUp}
        </button>
      )}
    </section>
  )

  const balances = (
    <section aria-labelledby="pot-balances">
      <SectionLabel id="pot-balances">{words.balances}</SectionLabel>
      <ul className="m-0 list-none rounded-[var(--radius-card)] bg-[var(--surface)] px-4 py-0">
        {pot.participants.map((p) => {
          const share = Math.abs(p.balanceCents) / largestBalance
          return (
            <li
              key={p._id}
              className="grid min-h-[var(--size-row-min)] grid-cols-[minmax(0,1fr)_80px_auto] items-center gap-3 py-2 [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)]"
            >
              <span className="truncate text-body">{nameOf.get(p._id)}</span>
              <span
                aria-hidden="true"
                className="relative block h-1.5 border-l border-[var(--hair)]"
                style={{ marginLeft: '50%' }}
              >
                {p.balanceCents !== 0 ? (
                  <span
                    className={`absolute top-0 block h-full rounded-[var(--radius-pill)] ${
                      p.balanceCents > 0
                        ? 'left-0 bg-[var(--money-text)]'
                        : 'right-full bg-[var(--danger)]'
                    }`}
                    style={{ width: `${Math.max(share * 40, 2)}px` }}
                  />
                ) : null}
              </span>
              <span
                className={`text-right text-body font-semibold tabular-nums ${
                  p.balanceCents < 0 ? 'text-[var(--danger)]' : 'text-[var(--ink)]'
                }`}
              >
                {signedMoney(p.balanceCents, locale)}
              </span>
            </li>
          )
        })}
      </ul>
      <SectionFooter>{words.balanceFoot}</SectionFooter>
    </section>
  )

  const summary = (
    <div className="grid gap-5">
      {hero}
      {balances}
      <WhereItWent spend={pot.spend} />
    </div>
  )

  const expenses =
    pot.expenses.length === 0 ? (
      <EmptyState
        kind={closed ? 'nothing-for-you' : 'nothing-yet'}
        title={words.noExpenses}
        tile={{ group: 'money', icon: 'PiggyBank' }}
        action={
          closed
            ? undefined
            : { label: words.addExpense, onClick: () => openExpense('new') }
        }
      />
    ) : (
      <>
        {byDate(pot.expenses).map((day) => (
          <section key={day.date}>
            <SectionLabel>{dateInWords(day.date, locale)}</SectionLabel>
            <InsetList label={dateInWords(day.date, locale)}>
              {day.expenses.map((item) => (
                <InsetRow
                  key={item._id}
                  title={
                    <span className="inline-flex flex-wrap items-center gap-1.5">
                      {item.recurringMonth
                        ? fmt(words.automaticTitle, {
                            name: item.description,
                            month: item.recurringMonth,
                          })
                        : item.description}
                      {item.receipt ? (
                        <span className="rounded-[var(--radius-pill)] bg-[var(--surface-2)] px-1.5 text-caption font-semibold text-[var(--muted)]">
                          {words.receipt.heading}
                        </span>
                      ) : null}
                    </span>
                  }
                  footnote={`${fmt(words.paidBySub, {
                    name: nameOf.get(item.paidBy) ?? '',
                    how: splitHow(item.split, words),
                  })}${item.recurringMonth ? ` · ${words.automatic}` : ''}`}
                  leading={
                    <Icon
                      name={POT_CATEGORY_ICON[item.category]}
                      className="size-5 text-[var(--muted)]"
                    />
                  }
                  trailing={
                    <span className="text-body font-semibold tabular-nums">
                      {money(item.amountCents)}
                    </span>
                  }
                  selected={open === item._id}
                  link={{ ...potLink, search: { expense: item._id } }}
                />
              ))}
            </InsetList>
          </section>
        ))}
        {pot.expenses.some((item) => item.recurringMonth) ? (
          <SectionFooter>{words.automaticFoot}</SectionFooter>
        ) : null}
      </>
    )

  const list = (
    <>
      {closed ? (
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-card)] bg-[var(--surface)] p-4">
          <p className="m-0 text-body text-[var(--ink)]">{words.closedNotice}</p>
          <button
            type="button"
            onClick={() => reopen({ groupSlug: group.slug, potId: pot._id })}
            className={buttonClass.secondary}
          >
            {words.reopenPot}
          </button>
        </section>
      ) : null}
      {isDesktop ? null : summary}
      {isDesktop ? null : (
        <SectionLabel>{words.expensesHead}</SectionLabel>
      )}
      {expenses}
    </>
  )

  const panel =
    open === undefined ? (
      isDesktop ? (
        summary
      ) : undefined
    ) : missingExpense ? (
      <div className="grid gap-3 p-4">
        <EmptyState
          kind="nothing-found"
          title={words.web.missingTitle}
          body={words.web.expenseMissing}
          action={{ label: words.web.closeEditor, onClick: closeExpense }}
        />
      </div>
    ) : (
      <PotExpensePanel
        key={open}
        pot={pot}
        expense={expense}
        groupSlug={group.slug}
        today={today}
        onDone={closeExpense}
        registerClose={(fn) => {
          guardedClose.current = fn
        }}
      />
    )

  const people = pot.participants
    .map((p) => nameOf.get(p._id) ?? p.name)
    .join(', ')

  return (
    <>
      <Breadcrumbs trail={trail} backInHeader className="mx-auto mb-4 max-w-6xl" />
      <ListDetailLayout
        header={
          <WashHeader
            group="money"
            icon="PiggyBank"
            title={pot.name}
            moduleName={moduleLabel}
            back={{ label: moduleLabel, link: linkTo('shared-costs') }}
            summary={{
              count: plural(locale, pot.expenses.length, words.expenses),
              scope: closed ? `${words.web.closed} · ${people}` : people,
            }}
            primary={
              closed
                ? undefined
                : {
                    label: words.addExpense,
                    onClick: () => openExpense('new'),
                  }
            }
            extra={
              <>
                <button
                  type="button"
                  onClick={() => setSheet('history')}
                  aria-label={words.history}
                  title={words.history}
                  className={buttonClass.round}
                >
                  <History className="size-5" aria-hidden="true" />
                </button>
                <span className="inline-grid size-[var(--size-control-min)] place-items-center rounded-[var(--radius-pill)] bg-[var(--surface)]">
                  <RowMenu
                    item={pot.name}
                    alwaysVisible
                    actions={[
                      closed
                        ? {
                            id: 'reopen',
                            label: words.reopenPot,
                            onSelect: () =>
                              void reopen({
                                groupSlug: group.slug,
                                potId: pot._id,
                              }),
                          }
                        : {
                            id: 'close',
                            label: words.closePot,
                            onSelect: askClose,
                          },
                      {
                        id: 'delete',
                        label: words.deletePot,
                        danger: true,
                        onSelect: askDelete,
                      },
                    ]}
                  />
                </span>
              </>
            }
          />
        }
        list={list}
        panel={panel}
        panelLabel={
          open === undefined
            ? words.balances
            : expense
              ? words.expense
              : words.newExpense
        }
        recordKey={open}
        onCloseRecord={requestClose}
        bare={open === undefined}
      />
      {sheet === 'settle' || sheet === 'settle-first' ? (
        <PotSettleDialog
          pot={pot}
          groupSlug={group.slug}
          note={sheet === 'settle-first' ? words.web.closeBlocked : undefined}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {sheet === 'history' ? (
        <PotHistoryDialog
          potId={pot._id}
          groupSlug={group.slug}
          onClose={() => setSheet(null)}
        />
      ) : null}
      {dialog}
    </>
  )
}

/** Who changed what, newest first (APP-324). */
function PotHistoryDialog({
  potId,
  groupSlug,
  onClose,
}: {
  potId: Id<'expensePots'>
  groupSlug: string
  onClose: () => void
}) {
  const { locale, messages } = useI18n()
  const words = messages.finances.pots
  const lines = useQuery(api.pots.history, { groupSlug, potId })
  return (
    <Dialog title={words.history} onClose={onClose}>
      <div className="grid gap-3">
        {lines === undefined ? (
          <ListLoadingState label={words.loading} sections={1} />
        ) : !lines || lines.length === 0 ? (
          <p className="m-0 text-body text-[var(--muted)]">
            {lines === null ? words.missing : words.historyEmpty}
          </p>
        ) : (
          <ul className="m-0 list-none rounded-[var(--radius-control)] bg-[var(--ground)] px-3 py-0">
            {lines.map((line) => (
              <li
                key={line._id}
                className="grid min-h-[var(--size-row-min)] content-center py-2 [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)]"
              >
                <span className="text-body">
                  {/* A kind newer than this build reads as its summary alone. */}
                  {fmt(words.lines[line.kind] ?? '{what}', {
                    by: line.by,
                    what: line.summary,
                  })}
                </span>
                <span className="text-footnote text-[var(--muted)]">
                  {new Date(line.at).toLocaleString(locale, {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="m-0 text-footnote text-[var(--muted)]">
          {words.historyFoot}
        </p>
      </div>
    </Dialog>
  )
}
