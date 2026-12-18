import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { api } from '../../../convex/_generated/api'
import { Icon } from '../../components/app/Icon'
import { SurfaceCard } from '../../components/app/ShellPrimitives'
import { useCurrentGroup } from '../../components/app/useCurrentGroup'
import { useErrorMessage } from '../../lib/errorMessage'
import { useMessages } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { clearInvite, heldInvite } from '../../lib/pendingInvite'

export const Route = createFileRoute('/_app/groups')({ component: GroupsPage })

const BUTTON =
  'inline-flex min-h-9 items-center rounded-[var(--radius-control)] border border-[var(--hair)] px-3 text-sm font-semibold'

const INPUT =
  'min-h-9 w-full rounded-[var(--radius-control)] border border-[var(--hair)] bg-transparent px-3 text-sm'

/**
 * Every Group you are in, and the two ways to end up in another one.
 *
 * The invite code is not on the rows: it is a capability — whoever holds one
 * can join — so it lives on the Group's own settings page, next to a sentence
 * explaining what it does. Joining with somebody else's is here, because that
 * is not about a Group you are already in.
 */
export function GroupsPage() {
  const groups = useQuery(api.groups.myGroups)
  const createGroup = useMutation(api.groups.createGroup)
  const joinByInvite = useMutation(api.groups.joinByInvite)
  const navigate = useNavigate()
  const { setCurrentGroup } = useCurrentGroup()
  const [name, setName] = useState('')
  // An invite link's code fills the form in; joining is still a click.
  const [invited] = useState(heldInvite)
  const [code, setCode] = useState(invited ?? '')
  const codeField = useRef<HTMLInputElement>(null)
  const [error, setError] = useState<string | null>(null)
  const { groups: text } = useMessages().shell
  const errorText = useErrorMessage()

  useEffect(() => {
    if (!invited) return
    clearInvite()
    // Below the other forms on a narrow screen, so focus brings it into view.
    codeField.current?.focus()
  }, [invited])

  return (
    <div className="mx-auto grid max-w-2xl grid-cols-[minmax(0,1fr)] gap-4">
      <header>
        <h1 className="m-0 text-2xl font-bold">{text.title}</h1>
        <p className="mt-1 mb-0 text-sm leading-6 text-[var(--muted)]">
          {text.intro}
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="m-0 rounded-[var(--radius-control)] border border-[color-mix(in_oklch,var(--danger)_45%,var(--hair))] px-3 py-2 text-sm text-[var(--danger)]"
        >
          {error}
        </p>
      )}

      {groups === undefined ? (
        <div className="h-24 animate-pulse rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface-2)]" />
      ) : (
        <SurfaceCard ariaLabel={text.yours}>
          <ul className="m-0 grid list-none gap-1 p-0">
            {groups.map((g) => (
              <li key={g._id}>
                {/* The row is the way into the Group's own settings: its click
                    handler makes it the Current Group, and its link opens the
                    page. */}
                <Link
                  {...linkTo('groupSettings')}
                  onClick={() => setCurrentGroup(g._id)}
                  className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 rounded-[var(--radius-control)] px-2 py-2 text-sm font-semibold text-[var(--ink)] no-underline hover:bg-[var(--surface-2)]"
                >
                  {/* A Group's name is somebody else's input and can be one long
                      word; `minmax(0,1fr)` above is what lets it truncate
                      instead of widening the page. */}
                  <span className="flex min-w-0 items-center gap-2">
                    {g.imageUrl ? (
                      <img
                        src={g.imageUrl}
                        alt=""
                        className="h-7 w-7 shrink-0 rounded-[7px] object-cover"
                      />
                    ) : (
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[7px] bg-[var(--surface-2)]">
                        {g.icon ? (
                          <Icon name={g.icon} className="h-4 w-4" />
                        ) : (
                          g.name.slice(0, 1).toUpperCase()
                        )}
                      </span>
                    )}
                    <span className="truncate">{g.name}</span>
                  </span>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 text-[var(--muted)]"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        </SurfaceCard>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <SurfaceCard>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setError(null)
              if (name.trim())
                void createGroup({ name: name.trim() })
                  .then((groupId) => {
                    setCurrentGroup(groupId)
                    setName('')
                    return navigate(linkTo('home'))
                  })
                  .catch((err) =>
                    setError(errorText(err, text.createFailed)),
                  )
            }}
          >
            <h2 className="m-0 text-base font-semibold">{text.createTitle}</h2>
            <p className="m-0 text-sm text-[var(--muted)]">
              {text.createBody}
            </p>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={text.createPlaceholder}
              aria-label={text.createLabel}
              className={INPUT}
            />
            <div>
              <button type="submit" className={BUTTON}>
                {text.create}
              </button>
            </div>
          </form>
        </SurfaceCard>

        <SurfaceCard>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              setError(null)
              if (code.trim())
                void joinByInvite({ inviteCode: code.trim() })
                  .then((groupId) => {
                    setCurrentGroup(groupId)
                    setCode('')
                    return navigate(linkTo('home'))
                  })
                  .catch((err) => setError(errorText(err, text.joinFailed)))
            }}
          >
            <h2 className="m-0 text-base font-semibold">{text.joinTitle}</h2>
            <p className="m-0 text-sm text-[var(--muted)]">
              {text.joinBody}
            </p>
            <input
              ref={codeField}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder={text.joinPlaceholder}
              aria-label={text.joinLabel}
              className={INPUT}
            />
            <div>
              <button type="submit" className={BUTTON}>
                {text.join}
              </button>
            </div>
          </form>
        </SurfaceCard>
      </div>
    </div>
  )
}
