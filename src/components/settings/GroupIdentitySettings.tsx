import { inviteUrl } from '@gather/core/groups'
import { groupTimeZoneRefusalSentence } from '@gather/core/refusals'
import {
  currentZoneName,
  deviceTimeZone,
  listTimeZones,
  sameTimeZone,
  sortTimeZones,
  timeZoneLabel,
  timeZonePlace,
} from '@gather/core/time-zones'
import { useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import { useMemo, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import type { Id } from '../../../convex/_generated/dataModel'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, useI18n, useMessages } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { useConfirmAction } from '../app/ConfirmAction'
import { Pill, SurfaceCard } from '../app/ShellPrimitives'
import type { ShellGroup } from '../app/useCurrentGroup'
import { ImageUploadField } from '../photo/ImageUploadField'

const GROUP_ICONS = ['Users', 'House', 'Heart', 'Utensils', 'Wine'] as const

const buttonClass =
  'inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--hair)] px-3 text-sm font-semibold'

const dangerButtonClass =
  'inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[color-mix(in_oklch,var(--danger)_45%,var(--hair))] px-3 text-sm font-semibold text-[var(--danger)] disabled:opacity-60'

const inputClass =
  'min-h-9 w-full rounded-[var(--radius-control)] border border-[var(--hair)] bg-transparent px-3 text-sm'

export interface GroupIdentitySettingsProps {
  group: ShellGroup
}

/**
 * What a Group is, who can get in, and how to get out.
 *
 * Renaming and deleting are an admin's to do, so only an admin is offered
 * them. The mutations refuse them again on the server — this only avoids
 * showing a reader a button whose whole purpose is to tell them no.
 *
 * Deleting is allowed only to the last Member, and here the button says so
 * before it is pressed rather than letting the server refuse it, unlike Leave:
 * Leave's refusal names a fix on this page (make somebody else an admin), but
 * nothing on the web removes another Member, so a refusal to delete would only
 * explain a dead end after asking about it.
 *
 * The last Member is not offered Leave at all: walking out would leave a Group
 * with no Members, so they are offered Delete in its place, whatever their
 * role. Which of these applies is the server's answer (`groups.leaveStatus`),
 * the same rule `leaveGroup` and `deleteGroup` hold to.
 */
export function GroupIdentitySettings({ group }: GroupIdentitySettingsProps) {
  const navigate = useNavigate()
  const rename = useMutation(api.groups.renameGroup)
  const leave = useMutation(api.groups.leaveGroup)
  const deleteGroup = useMutation(api.groups.deleteGroup)
  const updateAppearance = useMutation(api.groups.updateAppearance)
  const generateImageUploadUrl = useMutation(api.groups.generateImageUploadUrl)
  const { confirm, dialog } = useConfirmAction()
  const messages = useMessages()
  const errorText = useErrorMessage()
  const group_ = messages.settings.group
  const actions = messages.common.actions
  const [name, setName] = useState(group.name)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [icon, setIcon] = useState(group.icon ?? 'Users')
  const [imageId, setImageId] = useState<Id<'_storage'> | undefined>(
    group.imageId,
  )

  const isAdmin = group.role === 'admin'
  const exits = useQuery(api.groups.leaveStatus, { slug: group.slug })
  const lastMember = exits?.leave === 'last-member'
  const othersRemain = exits !== undefined && !exits.canDelete

  async function submitRename(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || trimmed === group.name) return
    setSaving(true)
    setError(null)
    try {
      await rename({ groupId: group._id, name: trimmed })
    } catch (err) {
      setError(errorText(err, group_.renameFailed))
    } finally {
      setSaving(false)
    }
  }

  async function saveAppearance() {
    setSaving(true)
    setError(null)
    try {
      await updateAppearance({
        groupId: group._id,
        icon,
        imageId: imageId ?? null,
      })
    } catch (err) {
      setError(errorText(err, group_.appearanceFailed))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SurfaceCard>
      <h2 className="m-0 mb-1 text-base font-semibold">{group_.title}</h2>
      <p className="m-0 mb-3 text-sm text-[var(--muted)]">
        {group_.sharedNote}
      </p>

      {error && (
        <p role="alert" className="m-0 mb-3 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}

      <div className="grid gap-4">
        {isAdmin ? (
          <form onSubmit={(e) => void submitRename(e)} className="grid gap-2">
            <label htmlFor="group-name" className="text-sm font-semibold">
              {group_.name}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                id="group-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className={`${inputClass} sm:max-w-xs`}
              />
              <button
                type="submit"
                disabled={saving || !name.trim() || name.trim() === group.name}
                className={`${buttonClass} disabled:opacity-60`}
              >
                {saving ? actions.saving : group_.rename}
              </button>
            </div>
          </form>
        ) : null}

        {isAdmin ? (
          <div className="grid gap-2">
            <label htmlFor="group-icon" className="text-sm font-semibold">
              {group_.icon}
            </label>
            <select
              id="group-icon"
              value={icon}
              onChange={(event) => setIcon(event.target.value)}
              className={inputClass}
            >
              {GROUP_ICONS.map((value) => (
                <option key={value} value={value}>
                  {group_.iconOptions[value]}
                </option>
              ))}
            </select>
            <ImageUploadField
              imageUrl={group.imageUrl ?? null}
              onChange={setImageId}
              generateUploadUrl={generateImageUploadUrl}
              preset="groupPhoto"
              label={group_.picture}
              fieldId="group-image"
            />
            <div>
              <button
                type="button"
                disabled={saving}
                onClick={() => void saveAppearance()}
                className={buttonClass}
              >
                {saving ? actions.saving : group_.saveAppearance}
              </button>
            </div>
          </div>
        ) : null}

        <TimeZone key={group._id} group={group} />

        <InviteCode slug={group.slug} />

        {lastMember ? null : (
          <div className="grid gap-2">
            <span className="text-sm font-semibold">{group_.leave}</span>
            <div>
              <button
                type="button"
                className={buttonClass}
                onClick={() =>
                  confirm({
                    title: fmt(group_.leaveTitle, { group: group.name }),
                    body: group_.leaveBody,
                    confirmLabel: group_.leaveConfirm,
                    // The one refusal a reader can act on is the last admin's,
                    // and the server's message names the fix; Members below is
                    // where it happens.
                    errorFallback: group_.leaveFailed,
                    run: async () => {
                      await leave({ groupId: group._id })
                      await navigate(linkTo('groups'))
                    },
                  })
                }
              >
                {group_.leaveButton}
              </button>
            </div>
          </div>
        )}

        {isAdmin || lastMember ? (
          <div className="grid gap-2">
            <span className="text-sm font-semibold">{group_.delete}</span>
            <div>
              <button
                type="button"
                className={dangerButtonClass}
                disabled={exits === undefined || othersRemain}
                aria-describedby={
                  othersRemain || lastMember ? 'group-delete-note' : undefined
                }
                onClick={() =>
                  confirm({
                    title: fmt(group_.deleteTitle, { group: group.name }),
                    body: group_.deleteBody,
                    confirmLabel: group_.deleteConfirm,
                    errorFallback: group_.deleteFailed,
                    // Where leaving goes: the Current Group is gone either way.
                    run: async () => {
                      await deleteGroup({ groupId: group._id })
                      await navigate(linkTo('groups'))
                    },
                  })
                }
              >
                {group_.deleteButton}
              </button>
            </div>
            {othersRemain || lastMember ? (
              <p
                id="group-delete-note"
                className="m-0 text-xs text-[var(--muted)]"
              >
                {lastMember ? group_.lastMember : group_.deleteOthersFirst}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      {dialog}
    </SurfaceCard>
  )
}

/**
 * The zone of the Group's "today" (APP-475). An admin's to set, as the name
 * is; everyone else reads it.
 */
function TimeZone({ group }: { group: ShellGroup }) {
  const setTimeZone = useMutation(api.groups.setTimeZone)
  const errorText = useErrorMessage()
  const { locale, messages } = useI18n()
  const group_ = messages.settings.group
  const places = group_.timeZonePlaces
  const saved = group.timeZone ? currentZoneName(group.timeZone) : ''
  // Picked but not saved: a closed select moves on every arrow key, so it
  // must not save, and disable itself, on each one.
  const [picked, setPicked] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const isAdmin = group.role === 'admin'
  const device = deviceTimeZone()
  const value = picked ?? saved
  const zones = useMemo(
    () =>
      sortTimeZones(listTimeZones(device, group.timeZone), locale, places).map(
        (zone) => ({ zone, label: timeZoneLabel(zone, locale, places) }),
      ),
    [device, group.timeZone, locale, places],
  )

  async function save(timeZone: string) {
    if (saving) return
    setSaving(true)
    setError(null)
    try {
      await setTimeZone({ groupId: group._id, timeZone: timeZone || null })
      setPicked(null)
    } catch (err) {
      const refused = groupTimeZoneRefusalSentence(err, group_.timeZoneRefusals)
      setError(
        (refused &&
          fmt(refused, { zone: timeZonePlace(timeZone || device, places) })) ??
          errorText(err, group_.timeZoneFailed),
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        void save(value)
      }}
    >
      <label htmlFor="group-time-zone" className="text-sm font-semibold">
        {group_.timeZone}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <select
          id="group-time-zone"
          value={value}
          disabled={!isAdmin}
          aria-describedby="group-time-zone-note"
          onChange={(event) => setPicked(event.target.value)}
          className={`${inputClass} sm:max-w-xs`}
        >
          <option value="">{group_.timeZoneEachDevice}</option>
          {zones.map(({ zone, label }) => (
            <option key={zone} value={zone}>
              {label}
            </option>
          ))}
        </select>
        {isAdmin ? (
          <button
            type="submit"
            disabled={saving || value === saved}
            className={`${buttonClass} disabled:opacity-60`}
          >
            {saving ? messages.common.actions.saving : group_.timeZoneSave}
          </button>
        ) : null}
        {isAdmin && !sameTimeZone(group.timeZone, device) ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => void save(device)}
            className={`${buttonClass} disabled:opacity-60`}
          >
            {group_.timeZoneUseDevice}
          </button>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="m-0 text-sm text-[var(--danger)]">
          {error}
        </p>
      ) : null}
      <p id="group-time-zone-note" className="m-0 text-xs text-[var(--muted)]">
        {group_.timeZoneNote} {fmt(group_.timeZoneDevice, { zone: timeZoneLabel(currentZoneName(device), locale, places) })}
        {isAdmin ? null : ` ${group_.timeZoneAdminOnly}`}
      </p>
    </form>
  )
}

/**
 * The invite code, asked for by name.
 *
 * Its own query rather than a field on the Current Group, because the code is a
 * capability and reading one should be a request somebody made — see
 * `groups.inviteCode`.
 */
function InviteCode({ slug }: { slug: string }) {
  const code = useQuery(api.groups.inviteCode, { slug })
  const messages = useMessages()
  const group_ = messages.settings.group
  const [attempt, setAttempt] = useState<{
    link: string
    copied: boolean
  } | null>(null)
  const link =
    code === undefined ? null : inviteUrl(window.location.origin, code)
  // What was said about an earlier link says nothing about this one.
  const copied = attempt?.link === link ? attempt?.copied : undefined

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setAttempt({ link: url, copied: true })
    } catch {
      setAttempt({ link: url, copied: false })
    }
  }

  return (
    <div className="grid gap-2">
      <span className="text-sm font-semibold">{group_.inviteCode}</span>
      <div className="flex flex-wrap items-center gap-2">
        {code === undefined ? (
          <span className="text-sm text-[var(--muted)]">
            {messages.common.errors.loading}
          </span>
        ) : (
          <Pill>{code}</Pill>
        )}
        {link ? (
          <button
            type="button"
            className={buttonClass}
            onClick={() => void copyLink(link)}
          >
            {group_.inviteCopyLink}
          </button>
        ) : null}
        <span role="status" className="text-sm text-[var(--muted)]">
          {copied ? group_.inviteLinkCopied : null}
        </span>
      </div>
      {copied === false && link ? (
        // Still the link, to select by hand.
        <p role="alert" className="m-0 text-sm break-all">
          {fmt(group_.inviteLinkCopyFailed, { link })}
        </p>
      ) : null}
      <p className="m-0 text-xs text-[var(--muted)]">
        {group_.inviteCodeNote}
      </p>
    </div>
  )
}
