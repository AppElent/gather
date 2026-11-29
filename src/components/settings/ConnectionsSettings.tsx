import {
  EXTERNAL_PROVIDER_IDS,
  type ExternalProviderId,
} from '@gather/core/domain'
import { useMutation, useQuery } from 'convex/react'
import { useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { useErrorMessage } from '../../lib/errorMessage'
import { fmt, useMessages } from '../../lib/i18n'
import { hrefTo } from '../../lib/links'
import { PROVIDER_LABELS, useConnectProvider } from '../../lib/oauth'
import { useConfirmAction } from '../app/ConfirmAction'
import { SurfaceCard } from '../app/ShellPrimitives'

const buttonClass =
  'inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--hair)] px-3 text-sm font-semibold'

export interface ConnectionsSettingsProps {
  /** The Group these connections belong to. */
  groupSlug: string
  /** Its name, so the page says whose Notion it is about to disconnect. */
  groupName: string
}

/**
 * One Group's connections to Notion and Todoist.
 *
 * A connection is Group-scoped content — the token belongs to the household
 * that authorised it, not to whoever clicked Connect — so this names the Group
 * it is acting on rather than saying "your group" and leaving it to be guessed.
 */
export function ConnectionsSettings({
  groupSlug,
  groupName,
}: ConnectionsSettingsProps) {
  const connections = useQuery(api.integrations.listConnections, { groupSlug })
  const { connections: connectionsText } = useMessages().settings
  const errorText = useErrorMessage()
  const disconnect = useMutation(api.integrations.disconnect)
  const connect = useConnectProvider(groupSlug, hrefTo('groupSettings'))
  const { confirm, dialog } = useConfirmAction()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<ExternalProviderId | null>(null)

  async function onConnect(provider: ExternalProviderId) {
    setError(null)
    setBusy(provider)
    try {
      await connect(provider)
    } catch (e) {
      setBusy(null)
      setError(errorText(e, connectionsText.startFailed))
    }
  }

  return (
    <SurfaceCard>
      <h2 className="m-0 mb-1 text-base font-semibold">
        {connectionsText.title}
      </h2>
      <p className="m-0 mb-3 text-sm text-[var(--muted)]">
        {fmt(connectionsText.intro, { group: groupName })}
      </p>
      {error && <p className="m-0 mb-2 text-sm text-[var(--danger)]">{error}</p>}
      <ul className="m-0 grid list-none gap-2 p-0">
        {EXTERNAL_PROVIDER_IDS.map((provider) => {
          const conn = connections?.find((c) => c.provider === provider)
          return (
            <li
              key={provider}
              className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-[var(--hair)] px-3 py-2"
            >
              <div>
                <span className="text-sm font-semibold">
                  {PROVIDER_LABELS[provider]}
                </span>
                <p className="m-0 text-xs text-[var(--muted)]">
                  {conn
                    ? fmt(connectionsText.connectedBy, {
                        account: conn.accountLabel,
                        name: conn.connectedByName,
                      })
                    : connectionsText.notConnected}
                </p>
                {conn?.reconnectToDelete ? (
                  <p className="m-0 mt-1 text-xs text-[var(--ink)]">
                    {fmt(connectionsText.reconnectToDelete, {
                      provider: PROVIDER_LABELS[provider],
                    })}
                  </p>
                ) : null}
              </div>
              {conn ? (
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                {conn.reconnectToDelete ? (
                  // Connecting again replaces the token on this connection.
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={busy === provider}
                    onClick={() => void onConnect(provider)}
                  >
                    {busy === provider
                      ? connectionsText.opening
                      : connectionsText.reconnect}
                  </button>
                ) : null}
                <button
                  type="button"
                  className={buttonClass}
                  onClick={() =>
                    confirm({
                      title: fmt(connectionsText.disconnectTitle, {
                        provider: PROVIDER_LABELS[provider],
                        group: groupName,
                      }),
                      body: connectionsText.disconnectBody,
                      confirmLabel: connectionsText.disconnect,
                      errorFallback: fmt(connectionsText.disconnectFailed, {
                        provider: PROVIDER_LABELS[provider],
                      }),
                      run: () =>
                        disconnect({ connectionId: conn._id, groupSlug }),
                    })
                  }
                >
                  {connectionsText.disconnect}
                </button>
                </div>
              ) : (
                <button
                  type="button"
                  className={buttonClass}
                  disabled={busy === provider}
                  onClick={() => void onConnect(provider)}
                >
                  {busy === provider
                    ? connectionsText.opening
                    : connectionsText.connect}
                </button>
              )}
            </li>
          )
        })}
      </ul>

      {dialog}
    </SurfaceCard>
  )
}
