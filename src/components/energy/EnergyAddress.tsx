import { checkEnergySiteName, ENERGY_LIMITS } from '@gather/core/energy'
import { energyRemovalLines } from '@gather/core/energy-present'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { ChevronRight } from 'lucide-react'
import { type FormEvent, useId, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { fmt, useI18n } from '../../lib/i18n'
import { buttonClass } from '../app/buttons'
import { useConfirmAction } from '../app/ConfirmAction'
import { Dialog } from '../app/Dialog'
import { FIELD, RowList, useEnergyRefusal } from './energyShared'

type Address = NonNullable<FunctionReturnType<typeof api.energy.address>>

/**
 * The address on Sources (APP-579, designs/energy/followups_final.md): its
 * name, and a dialog that renames it, changes its House link, and, for an
 * admin, removes it with everything it measured.
 */
export function EnergyAddressSection({
  groupSlug,
  groupName,
}: {
  groupSlug: string
  groupName: string
}) {
  const { messages } = useI18n()
  const copy = messages.energy.address
  const address = useQuery(api.energy.address, { groupSlug })
  const [open, setOpen] = useState(false)
  if (!address) return null

  return (
    <section className="grid gap-2">
      <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
        {copy.title}
      </h3>
      <RowList>
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex min-h-14 items-center gap-3 border-0 bg-transparent px-4 py-2 text-left text-[var(--ink)] hover:bg-[var(--surface-2)]"
        >
          <span className="grid min-w-0 flex-1">
            <span className="text-base">{address.name}</span>
            <span className="text-sm text-[var(--muted)]">{copy.rowSub}</span>
          </span>
          <ChevronRight
            className="h-4 w-4 shrink-0 text-[var(--muted)]"
            aria-hidden="true"
          />
        </button>
      </RowList>
      {open ? (
        <AddressDialog
          key={address._id}
          groupSlug={groupSlug}
          groupName={groupName}
          address={address}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </section>
  )
}

function AddressDialog({
  groupSlug,
  groupName,
  address,
  onClose,
}: {
  groupSlug: string
  groupName: string
  address: Address
  onClose: () => void
}) {
  const { messages, locale } = useI18n()
  const words = messages.energy
  const copy = words.address
  const refusal = useEnergyRefusal()
  const houses = useQuery(api.houses.list, { groupSlug })
  const removal = useQuery(
    api.energy.removal,
    address.canRemove ? { groupSlug, siteId: address._id } : 'skip',
  )
  const updateSite = useMutation(api.energy.updateSite)
  const removeSite = useMutation(api.energy.removeSite)
  const { confirm, dialog } = useConfirmAction()
  const ids = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState(address.name)
  const [houseId, setHouseId] = useState<string>(address.houseId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const close = () => {
    if (!busy) onClose()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const checked = checkEnergySiteName(name)
    if ('problem' in checked) {
      setError(words.refusals[checked.problem])
      nameRef.current?.focus()
      return
    }
    setBusy(true)
    setError(null)
    try {
      await updateSite({
        groupSlug,
        siteId: address._id,
        name: checked.name,
        houseId: houseId ? (houseId as Id<'houses'>) : null,
      })
      onClose()
    } catch (caught) {
      setError(refusal(caught))
      setBusy(false)
    }
  }

  const askRemove = () => {
    if (!removal) return
    const lines = energyRemovalLines(removal, words, locale)
    confirm({
      title: fmt(copy.removeTitle, { name: removal.name }),
      body: (
        <div className="grid gap-2">
          <p className="m-0">{fmt(copy.removeBody, { group: groupName })}</p>
          {lines.length > 0 ? (
            <ul className="m-0 grid gap-1 pl-5">
              {lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ),
      confirmLabel: fmt(copy.removeConfirm, { name: removal.name }),
      run: async () => {
        await removeSite({ groupSlug, siteId: address._id })
        onClose()
      },
    })
  }

  return (
    <>
      <Dialog
        title={copy.title}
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
              {messages.common.actions.cancel}
            </button>
            <button
              type="submit"
              form={ids}
              disabled={busy}
              className={buttonClass.primary}
            >
              {busy ? copy.saving : copy.save}
            </button>
          </>
        }
      >
        <form id={ids} noValidate onSubmit={submit} className="grid gap-3.5">
          <label className="grid gap-1 text-sm font-medium" htmlFor={`${ids}-name`}>
            {words.form.name}
            <input
              id={`${ids}-name`}
              ref={nameRef}
              className={FIELD}
              value={name}
              maxLength={ENERGY_LIMITS.siteName}
              autoComplete="off"
              aria-describedby={`${ids}-name-hint`}
              aria-invalid={error !== null}
              onChange={(event) => {
                setName(event.target.value)
                setError(null)
              }}
            />
          </label>
          <p id={`${ids}-name-hint`} className="m-0 text-xs text-[var(--muted)]">
            {copy.nameHint}
          </p>
          <label className="grid gap-1 text-sm font-medium" htmlFor={`${ids}-house`}>
            {words.form.house}
            <select
              id={`${ids}-house`}
              className={FIELD}
              value={houseId}
              aria-describedby={`${ids}-house-hint`}
              onChange={(event) => setHouseId(event.target.value)}
            >
              <option value="">{words.form.houseNone}</option>
              {(houses ?? []).map((house) => (
                <option key={house._id} value={house._id}>
                  {house.name}
                </option>
              ))}
            </select>
          </label>
          <p id={`${ids}-house-hint`} className="m-0 text-xs text-[var(--muted)]">
            {copy.houseHint}
          </p>
          {error ? (
            <p role="alert" className="m-0 text-sm font-semibold text-[var(--danger)]">
              {error}
            </p>
          ) : null}
          <div className="grid justify-items-start gap-1 border-t border-[var(--hair)] pt-3">
            {address.canRemove ? (
              <button
                type="button"
                disabled={busy || !removal}
                onClick={askRemove}
                className={buttonClass.danger}
              >
                {copy.remove}
              </button>
            ) : null}
            <p className="m-0 text-xs text-[var(--muted)]">
              {address.canRemove ? copy.oneAddress : copy.adminsRemove}
            </p>
          </div>
        </form>
      </Dialog>
      {dialog}
    </>
  )
}
