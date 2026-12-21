import { useMessages } from '../../lib/i18n'
import { linkTo } from '../../lib/links'
import { InsetList, InsetRow } from '../app/InsetList'

/** Settings' way to What's new (APP-1956). */
export function WhatsNewSettings() {
  const words = useMessages().whatsNew
  return (
    <section aria-label={words.title}>
      <InsetList>
        <InsetRow title={words.title} link={linkTo('whatsNew')} />
      </InsetList>
    </section>
  )
}
