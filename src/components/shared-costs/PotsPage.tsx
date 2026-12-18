import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import { type FormEvent, useId, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { useErrorMessage } from '../../lib/errorMessage'
import { plural, useI18n } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { buttonClass } from '../app/buttons'
import { Dialog } from '../app/Dialog'
import { EmptyState } from '../app/EmptyState'
import {
  InsetList,
  InsetRow,
  SectionFooter,
  SectionLabel,
} from '../app/InsetList'
import { ListLoadingState } from '../app/ListDetailLayout'
import { ModuleTile } from '../app/ModuleTile'
import { useRequiredCurrentGroup } from '../app/useCurrentGroup'
import { WashHeader } from '../app/WashHeader'
import { inputClass } from '../recipes/fields'
import { signedMoney } from './money'

/**
 * Shared costs on the web (APP-1254): the Group's pots, open first, then
 * closed, each with what the reader is owed (+) or owes (−) in it, the same
 * figures the phone shows. "Split once" is the calculator at
 * `/shared-costs/split`.
 */
export function PotsPage() {
  const group = useRequiredCurrentGroup()
  const { locale, messages } = useI18n()
  const words = messages.finances.pots
  const moduleLabel = messages.modules.byId['shared-costs'].label
  const navigate = useNavigate()
  const pots = useQuery(api.pots.list, { groupSlug: group.slug })
  const [creating, setCreating] = useState(false)

  const open = (pots ?? []).filter((pot) => pot.status === 'open')
  const closed = (pots ?? []).filter((pot) => pot.status === 'closed')

  const row = (pot: NonNullable<typeof pots>[number]) => (
    <InsetRow
      key={pot._id}
      title={pot.name}
      leading={<ModuleTile group="money" icon="PiggyBank" />}
      footnote={`${plural(locale, pot.participantCount, words.people)} · ${plural(locale, pot.expenseCount, words.expenses)}`}
      trailing={
        <span
          className={`text-body font-semibold tabular-nums ${pot.myBalanceCents === null ? 'text-footnote font-normal text-[var(--muted)]' : 'text-[var(--ink)]'}`}
        >
          {pot.myBalanceCents === null
            ? words.notIn
            : signedMoney(pot.myBalanceCents, locale)}
        </span>
      }
      link={linkTo('pot', { potId: pot._id })}
    />
  )

  return (
    <div className="grid gap-6">
      <WashHeader
        group="money"
        icon="Users"
        title={moduleLabel}
        summary={
          pots
            ? {
                count:
                  open.length === 0
                    ? words.web.noOpenPots
                    : plural(locale, open.length, words.web.openPots),
                scope: group.name,
              }
            : undefined
        }
        primary={{ label: words.newPot, onClick: () => setCreating(true) }}
      />

      {pots === undefined ? (
        <ListLoadingState label={words.loading} />
      ) : pots.length === 0 ? (
        <EmptyState
          kind="nothing-yet"
          title={words.emptyTitle}
          body={words.emptyBody}
          tile={{ group: 'money', icon: 'PiggyBank' }}
          action={{ label: words.newPot, onClick: () => setCreating(true) }}
        />
      ) : (
        <>
          {open.length > 0 ? (
            <section>
              <SectionLabel>{words.open}</SectionLabel>
              <InsetList label={words.open}>{open.map(row)}</InsetList>
              <SectionFooter>{words.listFoot}</SectionFooter>
            </section>
          ) : null}
          {closed.length > 0 ? (
            <section>
              <SectionLabel>{words.closed}</SectionLabel>
              <InsetList label={words.closed}>{closed.map(row)}</InsetList>
            </section>
          ) : null}
        </>
      )}

      <section>
        <SectionLabel>{words.quickMaths}</SectionLabel>
        <InsetList label={words.quickMaths}>
          <InsetRow
            title={words.splitOnce}
            footnote={words.splitOnceSub}
            leading={<ModuleTile icon="Calculator" />}
            link={linkTo('splitOnce')}
          />
        </InsetList>
      </section>

      {creating ? (
        <NewPotDialog
          groupSlug={group.slug}
          onClose={() => setCreating(false)}
          onCreated={(potId) => navigate(linkTo('pot', { potId }))}
        />
      ) : null}
    </div>
  )
}

/** A name, who is in it (every Member ticked), and any guests. */
function NewPotDialog({
  groupSlug,
  onClose,
  onCreated,
}: {
  groupSlug: string
  onClose: () => void
  onCreated: (potId: Id<'expensePots'>) => void
}) {
  const { messages } = useI18n()
  const { finances, common } = messages
  const words = finances.pots
  const errorText = useErrorMessage()
  const members = useQuery(api.groups.members, { slug: groupSlug })
  const me = useQuery(api.users.me, {})
  const create = useMutation(api.pots.create)
  const formId = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [left, setLeft] = useState<string[]>([])
  const [guests, setGuests] = useState<string[]>([])
  const [guest, setGuest] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const others = (members ?? []).filter((member) => member.userId !== me?._id)

  function addGuest() {
    const next = guest.trim()
    if (next && !guests.includes(next)) setGuests([...guests, next])
    setGuest('')
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!name.trim()) {
      setError(finances.errors.name)
      nameRef.current?.focus()
      return
    }
    const pending = guest.trim()
    setBusy(true)
    setError(null)
    try {
      const potId = await create({
        groupSlug,
        name: name.trim(),
        memberIds: others
          .filter((member) => !left.includes(member.userId))
          .map((member) => member.userId),
        guests: pending && !guests.includes(pending) ? [...guests, pending] : guests,
      })
      onClose()
      onCreated(potId)
    } catch (e) {
      setError(errorText(e, words.web.newPotError))
      setBusy(false)
    }
  }

  const close = () => {
    if (!busy) onClose()
  }

  const checkbox =
    'size-5 shrink-0 accent-[var(--money-text)] disabled:opacity-60'

  return (
    <Dialog
      title={words.newPot}
      onClose={close}
      initialFocus={nameRef}
      actions={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={close}
            className={buttonClass.secondary}
          >
            {finances.actions.cancel}
          </button>
          <button
            type="submit"
            form={formId}
            disabled={busy}
            className={buttonClass.primary}
          >
            {busy ? common.actions.working : words.create}
          </button>
        </>
      }
    >
      <form id={formId} noValidate onSubmit={submit} className="grid gap-4">
        <label className="grid gap-1 text-footnote text-[var(--muted)]">
          {words.potName}
          <input
            ref={nameRef}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setError(null)
            }}
            placeholder={words.potNamePlaceholder}
            autoComplete="off"
            aria-invalid={error !== null}
            aria-describedby={error ? `${formId}-error` : undefined}
            className={`${inputClass} min-h-11 text-[var(--ink)]`}
          />
        </label>

        <fieldset className="m-0 grid gap-1 border-0 p-0">
          <legend className="mb-1 p-0 text-footnote font-semibold text-[var(--muted)]">
            {words.who}
          </legend>
          {me ? (
            <label className="flex min-h-11 items-center gap-3 text-body">
              <input type="checkbox" checked disabled className={checkbox} />
              {me.name} ({words.you})
            </label>
          ) : null}
          {others.map((member) => (
            <label
              key={member.userId}
              className="flex min-h-11 items-center gap-3 text-body"
            >
              <input
                type="checkbox"
                checked={!left.includes(member.userId)}
                onChange={() =>
                  setLeft((current) =>
                    current.includes(member.userId)
                      ? current.filter((id) => id !== member.userId)
                      : [...current, member.userId],
                  )
                }
                className={checkbox}
              />
              {member.name}
            </label>
          ))}
          {guests.map((guestName) => (
            <label
              key={guestName}
              className="flex min-h-11 items-center gap-3 text-body"
            >
              <input
                type="checkbox"
                checked
                onChange={() =>
                  setGuests((current) => current.filter((g) => g !== guestName))
                }
                className={checkbox}
              />
              {guestName}
              <span className="text-footnote text-[var(--muted)]">
                {words.guest}
              </span>
            </label>
          ))}
        </fieldset>

        <div className="grid gap-1">
          <label className="grid gap-1 text-footnote text-[var(--muted)]">
            {words.addGuest}
            <span className="flex gap-2">
              <input
                value={guest}
                onChange={(event) => setGuest(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    addGuest()
                  }
                }}
                placeholder={words.guestName}
                autoComplete="off"
                className={`${inputClass} min-h-11 flex-1 text-[var(--ink)]`}
              />
              <button
                type="button"
                onClick={addGuest}
                disabled={guest.trim() === ''}
                className={buttonClass.secondary}
              >
                {finances.actions.add}
              </button>
            </span>
          </label>
          <p className="m-0 text-footnote text-[var(--muted)]">
            {words.guestHint}
          </p>
        </div>

        {error ? (
          <p
            id={`${formId}-error`}
            role="alert"
            className="m-0 text-footnote font-semibold text-[var(--danger)]"
          >
            {error}
          </p>
        ) : null}
      </form>
    </Dialog>
  )
}
