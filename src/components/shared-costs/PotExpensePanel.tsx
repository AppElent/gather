import {
  applyReceipt,
  centsToInput,
  draftResult,
  POT_CATEGORIES,
  type PotCategory,
  type PotSplitMode,
  type ReceiptField,
  type ReceiptReading,
  receiptFields,
  receiptFieldsTicked,
  type SplitDraft,
} from '@gather/core/finance'
import { useAction, useMutation } from 'convex/react'
import { type FormEvent, useEffect, useId, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { useConfirmAction } from '../app/ConfirmAction'
import { Dialog } from '../app/Dialog'
import { Icon } from '../app/Icon'
import { DetailPanelHeader } from '../app/ListDetailLayout'
import { ImageUploadField } from '../photo/ImageUploadField'
import { inputClass } from '../recipes/fields'
import { POT_CATEGORY_ICON } from './money'
import type { Pot } from './PotSettleDialog'
import { useMoney } from './parts'

type Expense = Pot['expenses'][number]

const MODES: readonly PotSplitMode[] = ['equal', 'shares', 'exact']

/**
 * The expense editor (APP-1254), in the pot page's 380 px panel at `lg` and
 * up and in place of the list below it: amount, date, description, receipt,
 * category, who paid and how it is split, with the live "adds up" line the
 * phone shows. Closing with unsaved changes asks first.
 *
 * `registerClose` hands the page the guarded close, so Escape and the close
 * button go through the same question.
 */
export function PotExpensePanel({
  pot,
  expense,
  groupSlug,
  today,
  onDone,
  registerClose,
}: {
  pot: Pot
  /** Absent for a new expense. */
  expense?: Expense
  groupSlug: string
  today: string
  onDone: () => void
  registerClose: (close: (() => void) | null) => void
}) {
  const { locale, messages } = useI18n()
  const { finances, common } = messages
  const words = finances.pots
  const money = useMoney()
  const errorText = useErrorMessage()
  const { confirm, dialog } = useConfirmAction()
  const add = useMutation(api.pots.addExpense)
  const update = useMutation(api.pots.updateExpense)
  const remove = useMutation(api.pots.removeExpense)
  const generateUploadUrl = useMutation(api.pots.generateUploadUrl)
  const readReceipt = useAction(api.pots.readReceipt)
  const formId = useId()

  const ids = pot.participants.map((p) => p._id as string)
  const parts = expense?.split.parts ?? []
  const [amount, setAmount] = useState(() =>
    expense ? centsToInput(expense.amountCents, locale) : '',
  )
  const [description, setDescription] = useState(expense?.description ?? '')
  const [date, setDate] = useState(expense?.date ?? today)
  const [paidBy, setPaidBy] = useState<string>(
    expense?.paidBy ?? pot.myParticipantId ?? ids[0],
  )
  const [category, setCategory] = useState<PotCategory>(
    expense?.category ?? 'groceries',
  )
  const [mode, setMode] = useState<PotSplitMode>(expense?.split.mode ?? 'equal')
  const [included, setIncluded] = useState<Set<string>>(
    () =>
      new Set(expense ? parts.map((part) => part.participantId as string) : ids),
  )
  const [shares, setShares] = useState<Record<string, number>>(() =>
    Object.fromEntries(
      parts.map((part) => [part.participantId, part.shares ?? 1]),
    ),
  )
  const [exact, setExact] = useState<Record<string, string>>(() =>
    expense?.split.mode === 'exact'
      ? Object.fromEntries(
          parts.map((part) => [
            part.participantId,
            centsToInput(part.owedCents, locale),
          ]),
        )
      : {},
  )
  /** `undefined` leaves the saved receipt alone; `null` takes it off. */
  const [receiptId, setReceiptId] = useState<Id<'_storage'> | null | undefined>()
  const [uploading, setUploading] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reading, setReading] = useState<'idle' | 'busy'>('idle')
  const [readNote, setReadNote] = useState<string | null>(null)
  const [found, setFound] = useState<{
    reading: ReceiptReading
    left: number
  } | null>(null)

  /** Every setter the form uses marks it changed. */
  const touched =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      set(value)
      setDirty(true)
      setError(null)
    }

  const draft: SplitDraft = {
    amount,
    paidBy,
    mode,
    participantIds: ids,
    included,
    shares,
    exact,
  }
  const result = draftResult(draft)
  const names = new Map(
    pot.participants.map((p) => [
      p._id as string,
      p._id === pot.myParticipantId
        ? `${p.name} (${words.you})`
        : p.guest
          ? `${p.name} (${words.guest})`
          : p.name,
    ]),
  )
  const hasSavedReceipt = Boolean(expense?.receipt) && receiptId === undefined
  const closed = pot.status === 'closed'

  function close() {
    if (!dirty || busy) {
      if (!busy) onDone()
      return
    }
    confirm({
      title: words.web.discardTitle,
      body: words.web.discardBody,
      confirmLabel: words.web.discard,
      run: onDone,
    })
  }

  // The page's Escape and close button reach the same question.
  useEffect(() => {
    registerClose(close)
    return () => registerClose(null)
  })

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy || closed) return
    if (!description.trim()) {
      setError(finances.errors.name)
      return
    }
    if (!result.canSave || uploading) return
    setBusy(true)
    setError(null)
    const input = {
      groupSlug,
      description: description.trim(),
      amountCents: result.amountCents,
      date,
      paidBy: paidBy as Id<'potParticipants'>,
      category,
      split: {
        mode,
        parts: result.parts.map((part) => ({
          ...part,
          participantId: part.participantId as Id<'potParticipants'>,
        })),
      },
    }
    try {
      if (expense)
        await update({ ...input, expenseId: expense._id, receiptId })
      else
        await add({
          ...input,
          potId: pot._id,
          receiptId: receiptId ?? undefined,
        })
      onDone()
    } catch (caught) {
      setError(errorText(caught, words.web.saveError))
      setBusy(false)
    }
  }

  function askDelete() {
    if (!expense) return
    confirm({
      title: fmt(words.web.deleteExpenseTitle, { name: expense.description }),
      body: words.deleteExpenseBody,
      confirmLabel: finances.actions.delete,
      run: async () => {
        await remove({ groupSlug, expenseId: expense._id })
        onDone()
      },
    })
  }

  async function read() {
    const source = receiptId
      ? { storageId: receiptId }
      : hasSavedReceipt && expense
        ? { expenseId: expense._id }
        : null
    if (!source || reading === 'busy') return
    setReading('busy')
    setReadNote(null)
    try {
      const answer = await readReceipt({ groupSlug, ...source })
      if (answer.status === 'limit')
        setReadNote(fmt(words.receipt.limit, { limit: answer.limit }))
      else if (answer.status === 'unreadable')
        setReadNote(words.receipt.unreadable)
      else {
        const { status: _s, used, limit, ...rest } = answer
        setFound({ reading: rest, left: Math.max(0, limit - used) })
      }
    } catch (caught) {
      setReadNote(errorText(caught, words.receipt.unreadable))
    } finally {
      setReading('idle')
    }
  }

  const statusLine = (() => {
    const status = result.status
    switch (status.kind) {
      case 'addsUp':
        return {
          text: fmt(words.addsUp, {
            amount: money(status.amountCents),
            count: status.count,
          }),
          bad: false,
        }
      case 'addsUpExact':
        return {
          text: fmt(words.addsUpExact, { amount: money(status.amountCents) }),
          bad: false,
        }
      case 'notYet':
        return {
          text: fmt(words.notYet, { amount: money(status.leftCents) }),
          bad: true,
        }
      case 'tooMuch':
        return {
          text: fmt(words.tooMuch, { amount: money(status.overCents) }),
          bad: true,
        }
      case 'chooseSomeone':
        return { text: words.chooseSomeone, bad: true }
      default:
        return null
    }
  })()

  const label = 'grid gap-1 text-footnote font-semibold text-[var(--muted)]'
  const field = `${inputClass} min-h-11 text-body font-normal text-[var(--ink)]`
  const heading = 'm-0 mb-2 text-footnote font-semibold text-[var(--muted)]'

  return (
    <div className="grid gap-4 p-4">
      <DetailPanelHeader
        title={expense ? words.expense : words.newExpense}
        onClose={close}
      />
      <form
        id={formId}
        noValidate
        onSubmit={save}
        className="grid gap-4"
        aria-label={expense ? words.expense : words.newExpense}
      >
        <fieldset disabled={closed || busy} className="m-0 grid gap-4 border-0 p-0">
          <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3">
            <div className={label}>
              <label htmlFor={`${formId}-amount`}>{words.amount}</label>
              <span className="relative block">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-body text-[var(--muted)]"
                >
                  €
                </span>
                <input
                  id={`${formId}-amount`}
                  value={amount}
                  onChange={(e) => touched(setAmount)(e.target.value)}
                  inputMode="decimal"
                  autoComplete="off"
                  // biome-ignore lint/a11y/noAutofocus: a new expense starts at its amount, as on the phone
                  autoFocus={!expense}
                  className={`${field} w-full pl-8 tabular-nums`}
                />
              </span>
            </div>
            <label className={label}>
              {words.date}
              <input
                type="date"
                value={date}
                required
                onChange={(e) => {
                  if (e.target.value) touched(setDate)(e.target.value)
                }}
                className={`${field} w-full`}
              />
            </label>
          </div>

          <label className={label}>
            {words.description}
            <input
              value={description}
              onChange={(e) => touched(setDescription)(e.target.value)}
              placeholder={words.descriptionPlaceholder}
              autoComplete="off"
              aria-invalid={error === finances.errors.name}
              aria-describedby={
                error === finances.errors.name ? `${formId}-error` : undefined
              }
              className={field}
            />
          </label>

          <section className="grid gap-2">
            {hasSavedReceipt ? (
              <div className="grid gap-2">
                <h3 className={heading}>{words.receipt.heading}</h3>
                <SavedReceipt url={expense?.receipt?.signedUrl ?? null} />
                <div className="flex flex-wrap gap-2">
                  <ReadButton busy={reading === 'busy'} onRead={read} />
                  <button
                    type="button"
                    onClick={() => touched(setReceiptId)(null)}
                    className={`${buttonClass.small} bg-[var(--surface-2)]`}
                  >
                    {words.receipt.remove}
                  </button>
                </div>
              </div>
            ) : (
              <>
                <ImageUploadField
                  imageUrl={null}
                  label={words.receipt.heading}
                  fieldId={`${formId}-receipt`}
                  preset="receiptPhoto"
                  framed={false}
                  generateUploadUrl={() => generateUploadUrl({})}
                  onUploadingChange={setUploading}
                  onChange={(id) =>
                    touched(setReceiptId)(
                      id ?? (expense?.receipt ? null : undefined),
                    )
                  }
                />
                {receiptId ? (
                  <div>
                    <ReadButton busy={reading === 'busy'} onRead={read} />
                  </div>
                ) : null}
              </>
            )}
            {readNote ? (
              <p
                role="status"
                className="m-0 text-footnote text-[var(--muted)]"
              >
                {readNote}
              </p>
            ) : null}
          </section>

          <fieldset className="m-0 border-0 p-0">
            <legend className={`${heading} p-0`}>{words.category}</legend>
            <div className="flex flex-wrap gap-2">
              {POT_CATEGORIES.map((option) => {
                const on = category === option
                return (
                  <label
                    key={option}
                    className={`inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-[var(--radius-pill)] px-3.5 text-subhead font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--ink)] ${
                      on
                        ? 'bg-[var(--ink)] text-[var(--ground)]'
                        : 'bg-[var(--surface-2)] text-[var(--ink)]'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`${formId}-category`}
                      value={option}
                      checked={on}
                      onChange={() => touched(setCategory)(option)}
                      className="sr-only"
                    />
                    <Icon name={POT_CATEGORY_ICON[option]} className="size-4" />
                    {words.categories[option]}
                  </label>
                )
              })}
            </div>
          </fieldset>

          <label className={label}>
            {words.paidBy}
            <select
              value={paidBy}
              onChange={(e) => touched(setPaidBy)(e.target.value)}
              className={field}
            >
              {pot.participants.map((p) => (
                <option key={p._id} value={p._id}>
                  {names.get(p._id)}
                </option>
              ))}
            </select>
          </label>

          <fieldset className="m-0 grid gap-2 border-0 p-0">
            <legend className={`${heading} p-0`}>{words.split}</legend>
            <div
              role="radiogroup"
              aria-label={words.split}
              className="grid grid-cols-3 gap-1 rounded-[var(--radius-pill)] bg-[var(--surface-2)] p-1"
            >
              {MODES.map((option) => (
                <label
                  key={option}
                  className={`grid min-h-9 cursor-pointer place-items-center rounded-[var(--radius-pill)] text-subhead font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ink)] ${
                    mode === option
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  <input
                    type="radio"
                    name={`${formId}-mode`}
                    value={option}
                    checked={mode === option}
                    onChange={() => touched(setMode)(option)}
                    className="sr-only"
                  />
                  {words.modes[option]}
                </label>
              ))}
            </div>
            <ul className="m-0 list-none rounded-[var(--radius-control)] bg-[var(--ground)] px-3 py-0">
              {pot.participants.map((p) => {
                const id = p._id as string
                const name = names.get(id) ?? ''
                const isIn = included.has(id)
                const owed = result.owed.get(id)
                const count = shares[id] ?? 1
                return (
                  <li
                    key={id}
                    className="flex min-h-[var(--size-row-min)] items-center gap-3 py-2 [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)]"
                  >
                    <input
                      type="checkbox"
                      checked={isIn}
                      aria-label={fmt(words.include, { name: p.name })}
                      onChange={() => {
                        const next = new Set(included)
                        if (isIn) next.delete(id)
                        else next.add(id)
                        touched(setIncluded)(next)
                      }}
                      className="size-5 shrink-0 accent-[var(--money-text)]"
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-body ${isIn ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}`}
                      >
                        {name}
                      </span>
                      {isIn && owed !== undefined && mode !== 'exact' ? (
                        <span className="block text-footnote text-[var(--muted)] tabular-nums">
                          {money(owed)}
                        </span>
                      ) : null}
                    </span>
                    {isIn && mode === 'shares' ? (
                      <span className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          disabled={count <= 1}
                          aria-label={fmt(words.fewerShares, { name: p.name })}
                          onClick={() =>
                            touched(setShares)({ ...shares, [id]: count - 1 })
                          }
                          className={buttonClass.smallRound}
                        >
                          −
                        </button>
                        <span className="w-6 text-center text-body font-semibold tabular-nums">
                          {count}
                        </span>
                        <button
                          type="button"
                          disabled={count >= 100}
                          aria-label={fmt(words.moreShares, { name: p.name })}
                          onClick={() =>
                            touched(setShares)({ ...shares, [id]: count + 1 })
                          }
                          className={buttonClass.smallRound}
                        >
                          +
                        </button>
                      </span>
                    ) : null}
                    {isIn && mode === 'exact' ? (
                      <input
                        value={exact[id] ?? ''}
                        inputMode="decimal"
                        autoComplete="off"
                        aria-label={fmt(words.amountFor, { name: p.name })}
                        onChange={(e) =>
                          touched(setExact)({ ...exact, [id]: e.target.value })
                        }
                        className={`${inputClass} min-h-9 w-28 text-right text-body tabular-nums text-[var(--ink)]`}
                      />
                    ) : null}
                  </li>
                )
              })}
            </ul>
            {statusLine ? (
              <p
                aria-live="polite"
                className={`m-0 text-footnote ${statusLine.bad ? 'font-semibold text-[var(--danger)]' : 'text-[var(--muted)]'}`}
              >
                {statusLine.text}
              </p>
            ) : null}
          </fieldset>
        </fieldset>

        {error ? (
          <p
            id={`${formId}-error`}
            role="alert"
            className="m-0 text-footnote font-semibold text-[var(--danger)]"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap items-center gap-2">
          {expense && !closed ? (
            <button
              type="button"
              onClick={askDelete}
              disabled={busy}
              className={`${buttonClass.danger} mr-auto`}
            >
              {finances.actions.delete}
            </button>
          ) : (
            <span className="mr-auto" />
          )}
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className={buttonClass.secondary}
          >
            {finances.actions.cancel}
          </button>
          {closed ? null : (
            <button
              type="submit"
              disabled={busy || uploading || !result.canSave}
              className={buttonClass.primary}
            >
              {busy ? common.actions.working : finances.actions.save}
            </button>
          )}
        </div>
      </form>

      {found ? (
        <ReceiptFoundDialog
          reading={found.reading}
          left={found.left}
          onClose={() => setFound(null)}
          onUse={(chosen, ticked) => {
            const filled = applyReceipt(chosen, ticked, locale)
            if (filled.amount !== undefined) touched(setAmount)(filled.amount)
            if (filled.date !== undefined) touched(setDate)(filled.date)
            if (filled.description !== undefined)
              touched(setDescription)(filled.description)
            if (filled.category !== undefined)
              touched(setCategory)(filled.category)
            setFound(null)
          }}
        />
      ) : null}
      {dialog}
    </div>
  )
}

function ReadButton({ busy, onRead }: { busy: boolean; onRead: () => void }) {
  const words = useI18n().messages.finances.pots.receipt
  return (
    <button
      type="button"
      onClick={onRead}
      disabled={busy}
      className={`${buttonClass.small} bg-[var(--money-wash)] text-[var(--money-text)]`}
    >
      <Icon name="Sparkles" className="size-4" />
      {busy ? words.reading : words.read}
    </button>
  )
}

/**
 * "This is on the receipt": each field it read, ticked, with the suggested
 * category changeable before it is used. Nothing is filled in until "Use
 * these"; the Member confirms every field.
 */
function ReceiptFoundDialog({
  reading,
  left,
  onClose,
  onUse,
}: {
  reading: ReceiptReading
  left: number
  onClose: () => void
  onUse: (reading: ReceiptReading, ticked: Set<ReceiptField>) => void
}) {
  const { locale, messages } = useI18n()
  const words = messages.finances.pots
  const money = useMoney()
  const fields = receiptFields(reading)
  const [ticked, setTicked] = useState<Set<ReceiptField>>(
    () => new Set(receiptFieldsTicked(reading)),
  )
  const [category, setCategory] = useState<PotCategory>(
    reading.category ?? 'other',
  )

  const value = (field: ReceiptField) => {
    if (field === 'amount') return money(reading.amountCents ?? 0)
    if (field === 'date')
      return new Date(`${reading.date}T12:00:00`).toLocaleDateString(locale, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    if (field === 'shop') return reading.shop ?? ''
    return words.categories[category]
  }
  const labelOf = (field: ReceiptField) =>
    field === 'shop' ? words.receipt.shop : words.receipt[field]

  return (
    <Dialog
      title={words.receipt.sheetTitle}
      onClose={onClose}
      actions={
        <>
          <button
            type="button"
            onClick={onClose}
            className={buttonClass.secondary}
          >
            {words.receipt.fillMyself}
          </button>
          <button
            type="button"
            disabled={ticked.size === 0}
            onClick={() => onUse({ ...reading, category }, ticked)}
            className={buttonClass.primary}
          >
            {words.receipt.useThese}
          </button>
        </>
      }
    >
      <div className="grid gap-3">
        <p className="m-0 text-subhead text-[var(--muted)]">
          {words.receipt.sheetSub}
        </p>
        <ul className="m-0 list-none rounded-[var(--radius-control)] bg-[var(--ground)] px-3 py-0">
          {fields.map((field) => (
            <li
              key={field}
              className="flex min-h-[var(--size-row-min)] flex-wrap items-center gap-3 py-2 [&+&]:border-t-[0.5px] [&+&]:border-[var(--hair)]"
            >
              <input
                type="checkbox"
                checked={ticked.has(field)}
                aria-label={fmt(words.receipt.use, { what: labelOf(field) })}
                onChange={() =>
                  setTicked((current) => {
                    const next = new Set(current)
                    if (next.has(field)) next.delete(field)
                    else next.add(field)
                    return next
                  })
                }
                className="size-5 shrink-0 accent-[var(--money-text)]"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-footnote text-[var(--muted)]">
                  {labelOf(field)}
                </span>
                <span className="block text-body font-semibold">
                  {value(field)}
                </span>
              </span>
              {field === 'category' ? (
                <select
                  value={category}
                  aria-label={words.receipt.changeCategory}
                  onChange={(e) => {
                    setCategory(e.target.value as PotCategory)
                    setTicked((current) => new Set(current).add('category'))
                  }}
                  className={`${inputClass} min-h-9 text-subhead text-[var(--ink)]`}
                >
                  {POT_CATEGORIES.map((option) => (
                    <option key={option} value={option}>
                      {words.categories[option]}
                    </option>
                  ))}
                </select>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="m-0 text-footnote text-[var(--muted)]">
          {fmt(words.receipt.note, { left })}
        </p>
      </div>
    </Dialog>
  )
}

/**
 * A saved receipt (APP-1828): the photo, from the short-lived address `get`
 * signed, opening full size in a new tab. Without an address, or when the
 * photo does not load, it says so instead.
 */
function SavedReceipt({ url }: { url: string | null }) {
  const words = useI18n().messages.finances.pots
  const [failed, setFailed] = useState<string | null>(null)
  if (!url || failed === url)
    return (
      <p className="m-0 text-footnote text-[var(--muted)]">
        {words.web.receiptUnavailable}
      </p>
    )
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="block w-fit max-w-full overflow-hidden rounded-[var(--radius-control)] bg-[var(--surface-2)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ink)]"
    >
      <img
        src={url}
        alt={words.receipt.alt}
        loading="lazy"
        onError={() => setFailed(url)}
        className="block max-h-72 max-w-full object-contain"
      />
      <span className="sr-only">{` (${words.web.receiptOpen})`}</span>
    </a>
  )
}
