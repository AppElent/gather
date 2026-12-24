import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useCallback } from 'react'
import { useRequiredCurrentGroup } from '#/components/app/useCurrentGroup'
import { ConnectionsSettings } from '../../components/settings/ConnectionsSettings'
import { GroupIdentitySettings } from '../../components/settings/GroupIdentitySettings'
import { GroupMembersSettings } from '../../components/settings/GroupMembersSettings'
import { useLinkedGroup } from '../../components/settings/useLinkedGroup'
import { fmt, useMessages } from '../../lib/i18n'

/**
 * The Current Group's own settings, as against `/settings`, which are yours.
 *
 * Connections live here rather than on the flat page because a connection
 * belongs to a Group (ADR-0003): the Notion token a household authorised is the
 * household's, and the page names which household is being changed.
 *
 * A Group row on `/groups` lands here, so it carries the Group's own identity
 * above that — its name, its invite code, and the way out of it.
 */
export const Route = createFileRoute('/_app/group-settings')({
  // `?group=<id>` asks for a Group on arrival (APP-2119); see `useLinkedGroup`.
  validateSearch: (search: Record<string, unknown>): { group?: string } => ({
    group:
      typeof search.group === 'string' && search.group ? search.group : undefined,
  }),
  component: GroupSettingsRoute,
})

function GroupSettingsRoute() {
  const { group } = Route.useSearch()
  const navigate = useNavigate()
  const clear = useCallback(
    () => void navigate({ to: '/group-settings', search: {}, replace: true }),
    [navigate],
  )
  if (useLinkedGroup(group, clear)) return null
  return <GroupSettings />
}

function GroupSettings() {
  const group = useRequiredCurrentGroup()
  const { groupPage } = useMessages().settings

  return (
    // See `GroupHome` for why the track is `minmax(0,1fr)` and the heading is
    // `wrap-anywhere`: a Group's name is somebody else's input and can be one
    // long word, which an `auto` track would widen the whole page to fit.
    <div className="mx-auto grid max-w-2xl grid-cols-[minmax(0,1fr)] gap-4">
      <header>
        <h1 className="m-0 text-xl font-bold wrap-anywhere">
          {fmt(groupPage.title, { group: group.name })}
        </h1>
        <p className="mt-1 mb-0 text-sm leading-6 text-[var(--muted)]">
          {groupPage.intro}
        </p>
      </header>
      <GroupIdentitySettings group={group} />
      <GroupMembersSettings group={group} />
      <ConnectionsSettings groupSlug={group.slug} groupName={group.name} />
    </div>
  )
}
