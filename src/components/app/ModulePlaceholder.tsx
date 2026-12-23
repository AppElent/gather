import { type ModuleId, moduleById } from '@gather/core/modules'
import { fmt, useMessages } from '../../lib/i18n'
import { Icon } from './Icon'
import { SurfaceCard } from './ShellPrimitives'

export type StoreId = 'appStore' | 'googlePlay'

/**
 * The phone app's store listings. Empty until they exist (APP-10): the page
 * then says the Module is on the phone app without a link.
 */
export const STORE_LINKS: Partial<Record<StoreId, string>> = {}

/**
 * Which store listings to offer this visitor: their own platform's, or both
 * on a desktop. Only listings that exist.
 */
export function storesFor(
  userAgent: string,
  links: Partial<Record<StoreId, string>> = STORE_LINKS,
): { store: StoreId; href: string }[] {
  const wanted: StoreId[] = /iPhone|iPad|iPod/i.test(userAgent)
    ? ['appStore']
    : /Android/i.test(userAgent)
      ? ['googlePlay']
      : ['appStore', 'googlePlay']
  return wanted.flatMap((store) => {
    const href = links[store]
    return href ? [{ store, href }] : []
  })
}

/**
 * The web page of a Module that lives on the phone (APP-1262, `exclusive` in
 * the feature manifest). It names the Module and says where to find it.
 *
 * Takes the Module's id and looks the rest up, rather than being handed a
 * label, a description and an icon by each route that renders it, so no
 * caller can fill one from a different registry row or leave it in English.
 */
export function ModulePlaceholder({
  moduleId,
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
  links = STORE_LINKS,
}: {
  moduleId: ModuleId
  userAgent?: string
  links?: Partial<Record<StoreId, string>>
}) {
  const messages = useMessages()
  const { label, description } = messages.modules.byId[moduleId]
  const { placeholder } = messages.shell
  const icon = moduleById(moduleId)?.icon ?? 'Circle'
  const stores = storesFor(userAgent, links)

  return (
    <div className="mx-auto grid max-w-4xl gap-4">
      <SurfaceCard>
        <div className="flex items-start gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[var(--radius-control)] border border-[var(--hair)] bg-[var(--surface-2)] text-[var(--muted)]">
            <Icon name={icon} className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h1 className="m-0 mb-2 text-2xl font-bold">{label}</h1>
            <p className="m-0 max-w-2xl text-sm leading-6 text-[var(--muted)]">
              {description}
            </p>
          </div>
        </div>
      </SurfaceCard>

      <SurfaceCard>
        <p className="m-0 text-sm leading-6">
          {placeholder.onPhone}
          {stores.map(({ store, href }) => (
            <span key={store}>
              {' '}
              <a
                href={href}
                className="font-semibold text-[var(--accent-text)] underline"
              >
                {fmt(placeholder.getItOn, { store: placeholder[store] })}
              </a>
            </span>
          ))}
        </p>
      </SurfaceCard>
    </div>
  )
}
